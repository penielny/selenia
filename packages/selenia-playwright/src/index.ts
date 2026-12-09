import { randomUUID } from "node:crypto";
import type { Frame, Locator, Page } from "playwright";
import type { Candidate } from "./features.js";
import { collectCandidates } from "./candidates.js";
import { LocalRanker } from "./local-ranker.js";

export interface RankedCandidate {
  minScore: number;
  minMargin: number;
  rankCandidates(description: string, candidates: Candidate[]): Promise<Array<[number, Candidate]>>;
}

export interface SeleniaOptions {
  minScore?: number;
  minMargin?: number;
  modelDir?: string;
  modelClient?: RankedCandidate;
}

export class SeleniaLookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeleniaLookupError";
  }
}

export class Selenia {
  private readonly page: Page | Frame;
  private readonly modelClient: RankedCandidate;

  constructor(page: Page | Frame, options: SeleniaOptions = {}) {
    this.page = page;
    this.modelClient = options.modelClient ?? new LocalRanker(options);
  }

  private async candidates(): Promise<Candidate[]> {
    return this.page.evaluate(collectCandidates, randomUUID());
  }

  private locator(candidate: Candidate): Locator {
    return this.page.locator(`[data-selenia-playwright-id="${candidate.id}"]`);
  }

  private async rank(description: string): Promise<Array<[number, Candidate]>> {
    return this.modelClient.rankCandidates(description, await this.candidates());
  }

  async find(description: string): Promise<Locator> {
    const ranked = await this.rank(description);
    if (!ranked.length || ranked[0][0] < this.modelClient.minScore) {
      const best = ranked.length
        ? ` Best guess (${ranked[0][0].toFixed(2)}): ${ranked[0][1].text || ""}`
        : "";
      throw new SeleniaLookupError(`no confident match for ${JSON.stringify(description)}.${best}`);
    }
    if (ranked.length > 1 && ranked[0][0] - ranked[1][0] < this.modelClient.minMargin) {
      throw new SeleniaLookupError(
        `ambiguous: two elements match ${JSON.stringify(description)} ` +
        `(${ranked[0][0].toFixed(2)}: ${ranked[0][1].text || ""}  |  ` +
        `${ranked[1][0].toFixed(2)}: ${ranked[1][1].text || ""}). Add detail to the description.`
      );
    }
    return this.locator(ranked[0][1]);
  }

  async findAll(description: string): Promise<Locator[]> {
    const ranked = await this.rank(description);
    return ranked
      .filter(([score]) => score >= this.modelClient.minScore)
      .map(([, candidate]) => this.locator(candidate));
  }
}

export { LocalRanker };
export type { Candidate } from "./features.js";
export type { LocalRankerOptions, Scorer } from "./local-ranker.js";
