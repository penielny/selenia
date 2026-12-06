import { readFile } from "node:fs/promises";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as Ort from "onnxruntime-node";
import { ensureModel } from "./model-store.js";
import { elementToText, type Candidate } from "./features.js";

const DEFAULT_MAX_LENGTH = 128;
const DEFAULT_BATCH_SIZE = 64;

export interface Scorer {
  scores(query: string, texts: string[]): number[] | Promise<number[]>;
}

export interface LocalRankerOptions {
  minScore?: number;
  minMargin?: number;
  modelDir?: string;
  maxLength?: number;
  batchSize?: number;
  scorer?: Scorer;
}

interface PairEncoding {
  ids: number[];
  token_type_ids?: number[];
}

interface TruncatedEncoding {
  ids: number[];
  tokenTypes: number[];
}

function truncatePair(encoding: PairEncoding, tokenizer: Tokenizer, maxLength: number): TruncatedEncoding {
  const { ids, token_type_ids: tokenTypes = [] } = encoding;
  if (ids.length <= maxLength) {
    return { ids, tokenTypes: tokenTypes.length ? tokenTypes : ids.map(() => 0) };
  }

  const clsId = tokenizer.token_to_id("[CLS]");
  const sepId = tokenizer.token_to_id("[SEP]");
  const clsIndex = ids[0] === clsId ? 0 : -1;
  const firstSep = ids.indexOf(sepId, clsIndex + 1);
  const lastSep = ids.lastIndexOf(sepId);
  if (clsIndex < 0 || firstSep < 0 || lastSep <= firstSep) {
    return {
      ids: ids.slice(0, maxLength),
      tokenTypes: (tokenTypes.length ? tokenTypes : ids.map(() => 0)).slice(0, maxLength)
    };
  }

  const first = ids.slice(clsIndex + 1, firstSep);
  const second = ids.slice(firstSep + 1, lastSep);
  while (first.length + second.length + 3 > maxLength) {
    if (first.length > second.length) first.pop();
    else second.pop();
  }
  return {
    ids: [clsId, ...first, sepId, ...second, sepId],
    tokenTypes: [0, ...first.map(() => 0), 0, ...second.map(() => 1), 1]
  };
}

export class LocalRanker {
  readonly minScore: number;
  readonly minMargin: number;
  private readonly modelDir: string | undefined;
  private readonly maxLength: number;
  private readonly batchSize: number;
  private readonly scorer: Scorer | undefined;
  private ready: Promise<void> | null;
  private tokenizer!: Tokenizer;
  private session!: Ort.InferenceSession;
  private ort!: typeof Ort;

  constructor({
    minScore = 0.5,
    minMargin = 0.05,
    modelDir,
    maxLength = DEFAULT_MAX_LENGTH,
    batchSize = DEFAULT_BATCH_SIZE,
    scorer
  }: LocalRankerOptions = {}) {
    this.minScore = minScore;
    this.minMargin = minMargin;
    this.modelDir = modelDir || process.env.SELENIA_MODEL_DIR;
    this.maxLength = maxLength;
    this.batchSize = batchSize;
    this.scorer = scorer;
    this.ready = scorer ? Promise.resolve() : null;
  }

  private async initialize(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        const [{ onnxFile, tokenizerFile }, ort] = await Promise.all([
          ensureModel(this.modelDir),
          import("onnxruntime-node")
        ]);
        const tokenizerJson = JSON.parse(await readFile(tokenizerFile, "utf8"));
        this.tokenizer = new Tokenizer(tokenizerJson, {});
        this.session = await ort.InferenceSession.create(onnxFile, {
          executionProviders: ["cpu"]
        });
        this.ort = ort;
      })();
    }
    await this.ready;
  }

  private async scoreBatch(query: string, texts: string[]): Promise<number[]> {
    const encoded = texts.map(text => {
      const pair = this.tokenizer.encode(query, {
        text_pair: text,
        return_token_type_ids: true
      });
      return truncatePair(pair, this.tokenizer, this.maxLength);
    });
    const sequenceLength = Math.max(...encoded.map(item => item.ids.length));
    const padId = this.tokenizer.token_to_id("[PAD]");
    if (padId === undefined) throw new Error("Selenia tokenizer has no [PAD] token");

    const ids = [];
    const masks = [];
    const types = [];
    for (const item of encoded) {
      ids.push(...item.ids.map(BigInt), ...Array(sequenceLength - item.ids.length).fill(BigInt(padId)));
      masks.push(...item.ids.map(() => 1n), ...Array(sequenceLength - item.ids.length).fill(0n));
      types.push(...item.tokenTypes.map(BigInt), ...Array(sequenceLength - item.ids.length).fill(0n));
    }
    const dims = [encoded.length, sequenceLength];
    const feeds: Record<string, Ort.Tensor> = {
      input_ids: new this.ort.Tensor("int64", BigInt64Array.from(ids), dims),
      attention_mask: new this.ort.Tensor("int64", BigInt64Array.from(masks), dims),
      token_type_ids: new this.ort.Tensor("int64", BigInt64Array.from(types), dims)
    };
    const inputs: Record<string, Ort.Tensor> = {};
    for (const [name, tensor] of Object.entries(feeds)) {
      if (this.session.inputNames.includes(name)) inputs[name] = tensor;
    }
    const output = await this.session.run(inputs);
    const outputName = this.session.outputNames[0];
    if (!outputName || !output[outputName]) throw new Error("Selenia model returned no output tensor");
    const logits = output[outputName].data;
    if (!(logits instanceof Float32Array)) throw new Error("Selenia model output was not float32");
    return Array.from(logits, value => {
      const score = Number(value);
      return score >= 0
        ? 1 / (1 + Math.exp(-score))
        : Math.exp(score) / (1 + Math.exp(score));
    });
  }

  async scores(query: string, texts: string[]): Promise<number[]> {
    if (!texts.length) return [];
    if (this.scorer) return this.scorer.scores(query, texts);
    await this.initialize();
    const scores = [];
    for (let index = 0; index < texts.length; index += this.batchSize) {
      scores.push(...await this.scoreBatch(query, texts.slice(index, index + this.batchSize)));
    }
    return scores;
  }

  async rankCandidates(description: string, candidates: Candidate[]): Promise<Array<[number, Candidate]>> {
    const scores = await this.scores(description, candidates.map(elementToText));
    const ranked: Array<[number, Candidate]> = candidates.map((candidate, index) => [
      scores[index],
      candidate
    ]);
    return ranked.sort((left, right) => right[0] - left[0]);
  }
}

export { elementToText };
