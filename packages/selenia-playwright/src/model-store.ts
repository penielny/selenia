import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const MODEL_TAG = "model-v1";
const BASE_URL = `https://github.com/penielny/selenia/releases/download/${MODEL_TAG}`;
const CHECKSUMS: Record<string, string> = {
  "tokenizer.json": "2fc687b11de0bc1b3d8348f92e3b49ef1089a621506c7661fbf3248fcd54947e",
  "model_qint8_arm64.onnx": "9c0341f7ad0cbf51948aa382a17ff5ab90aacdc474bf412702dbd66b394cedce",
  "model_quint8_avx2.onnx": "d68e324a5bac5ae68e53b303d0b9ac7089ef12cf2d05319d2d918c46cef96500"
};

function modelName() {
  return process.arch === "arm64" ? "model_qint8_arm64.onnx" : "model_quint8_avx2.onnx";
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

async function* responseChunks(body: NonNullable<Response["body"]>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

async function downloadFile(name: string, destination: string, baseUrl: string, verify: boolean): Promise<void> {
  const response = await fetch(`${baseUrl}/${name}`);
  if (!response.ok || !response.body) {
    throw new Error(`Could not download the Selenia model from ${baseUrl}/${name}: HTTP ${response.status}`);
  }

  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.part`;
  try {
    await pipeline(responseChunks(response.body), createWriteStream(temporary, { flags: "wx" }));
    if (verify) {
      const digest = createHash("sha256").update(await readFile(temporary)).digest("hex");
      if (digest !== CHECKSUMS[name]) {
        throw new Error(`Downloaded ${name} does not match its expected SHA-256 checksum`);
      }
    }
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export interface ModelFiles {
  onnxFile: string;
  tokenizerFile: string;
}

export async function ensureModel(modelDir?: string): Promise<ModelFiles> {
  const name = modelName();
  const root = modelDir || path.join(
    process.env.SELENIA_CACHE_DIR || path.join(os.homedir(), ".cache", "selenia-playwright"),
    MODEL_TAG
  );
  const onnxFile = path.join(root, "onnx", name);
  const tokenizerFile = path.join(root, "tokenizer.json");
  if (modelDir) {
    const fallback = path.join(root, "onnx", "model.onnx");
    const resolvedOnnx = await exists(onnxFile) ? onnxFile : fallback;
    if (!(await exists(resolvedOnnx)) || !(await exists(tokenizerFile))) {
      throw new Error(`modelDir must contain tokenizer.json and onnx/${name} (or onnx/model.onnx): ${root}`);
    }
    return { onnxFile: resolvedOnnx, tokenizerFile };
  }

  const customBase = process.env.SELENIA_MODEL_URL;
  const baseUrl = (customBase || BASE_URL).replace(/\/+$/, "");
  const verify = !customBase;
  for (const [file, destination] of [
    ["tokenizer.json", tokenizerFile],
    [name, onnxFile]
  ]) {
    if (!(await exists(destination))) {
      await downloadFile(file, destination, baseUrl, verify);
    }
  }
  return { onnxFile, tokenizerFile };
}
