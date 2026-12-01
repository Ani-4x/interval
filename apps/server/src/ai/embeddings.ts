import crypto from "node:crypto";
import { EMBEDDING_DIMENSIONS, env } from "../config/env";
import { logger } from "../lib/logger";
import { tokenize } from "../processing/text";

export interface EmbeddingProvider {
  name: string;
  /** Default similarity threshold above which two items are considered the same event. */
  clusterThreshold: number;
  embed(texts: string[]): Promise<number[][]>;
}

function normalize(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function bucket(token: string): { index: number; sign: number } {
  const h = crypto.createHash("md5").update(token).digest();
  return { index: h.readUInt32LE(0) % EMBEDDING_DIMENSIONS, sign: h[4]! & 1 ? 1 : -1 };
}

/**
 * Local feature-hashing embedder (unigrams + bigrams, TF weighted, signed hashing).
 * No network, deterministic, good enough to group headlines about the same event —
 * swap in a semantic model via EMBEDDING_PROVIDER=openai for better recall.
 */
export class HashEmbeddingProvider implements EmbeddingProvider {
  name = "hash";
  clusterThreshold = 0.5;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      const tokens = tokenize(text);
      const add = (feature: string, weight: number) => {
        const { index, sign } = bucket(feature);
        v[index]! += sign * weight;
      };
      tokens.forEach((t, i) => {
        // Earlier tokens (usually the headline) carry more weight.
        const w = i < 16 ? 1.6 : 1;
        add(t, w);
        const next = tokens[i + 1];
        if (next) add(`${t}_${next}`, w * 0.8);
      });
      return normalize(v);
    });
  }
}

/** Any OpenAI-compatible /embeddings endpoint (OpenAI, Azure OpenAI proxies, Ollama, LM Studio, …). */
export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  name: string;
  clusterThreshold = 0.8;
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    private readonly model: string,
  ) {
    this.name = `openai-compatible:${model}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: this.model, input: texts, dimensions: EMBEDDING_DIMENSIONS }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Embedding request failed: ${res.status} ${await res.text().catch(() => "")}`);
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    const out = json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (out.some((e) => e.length !== EMBEDDING_DIMENSIONS)) {
      throw new Error(
        `Embedding model returned ${out[0]?.length} dimensions; expected ${EMBEDDING_DIMENSIONS}. Use a model that supports the 'dimensions' parameter.`,
      );
    }
    return out.map(normalize);
  }
}

/**
 * Wraps a remote provider with a circuit breaker. On failure callers store no embedding for the
 * affected items (clustering then relies on URL/title/entity matching) — vectors from different
 * models are never mixed in the same space.
 */
class FallbackEmbeddingProvider implements EmbeddingProvider {
  private disabledUntil = 0;
  constructor(private readonly primary: EmbeddingProvider) {}
  get name() {
    return this.primary.name;
  }
  get clusterThreshold() {
    return this.primary.clusterThreshold;
  }
  async embed(texts: string[]): Promise<number[][]> {
    if (Date.now() < this.disabledUntil) throw new Error("Remote embeddings temporarily disabled");
    try {
      return await this.primary.embed(texts);
    } catch (err) {
      this.disabledUntil = Date.now() + 10 * 60_000;
      logger.warn("Remote embeddings failed; pausing them for 10 minutes", err);
      throw err;
    }
  }
}

let provider: EmbeddingProvider | null = null;

export function getEmbeddingProvider(): EmbeddingProvider {
  if (provider) return provider;
  const wantRemote =
    env.EMBEDDING_PROVIDER === "openai" || (env.EMBEDDING_PROVIDER === "auto" && Boolean(env.OPENAI_API_KEY));
  provider = wantRemote
    ? new FallbackEmbeddingProvider(
        new OpenAICompatibleEmbeddingProvider(env.OPENAI_BASE_URL, env.OPENAI_API_KEY, env.EMBEDDING_MODEL),
      )
    : new HashEmbeddingProvider();
  return provider;
}

export function clusterThreshold(): number {
  return env.CLUSTER_SIMILARITY_THRESHOLD ?? getEmbeddingProvider().clusterThreshold;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * (b[i] ?? 0);
  return dot;
}

export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]`;
}
