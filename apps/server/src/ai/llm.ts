import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { env } from "../config/env";
import { logger } from "../lib/logger";

export interface GenerateRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
}

export interface LLMProvider {
  name: string;
  model: string;
  generate<T>(req: GenerateRequest<T>): Promise<T>;
}

export class LLMError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "LLMError";
  }
}

const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";

/** Models that accept `output_config.effort`. */
const EFFORT_MODELS = /^claude-(opus-(4-[5-9]|5)|sonnet-(4-6|5)|fable|mythos|haiku-5)/;
/** Models that accept the server-side refusal `fallbacks: "default"` parameter. */
const FALLBACK_MODELS = /^claude-(opus-5|fable-5|sonnet-5-5)/;

export class AnthropicProvider implements LLMProvider {
  name = "anthropic";
  private readonly client: Anthropic;
  constructor(
    apiKey: string | undefined,
    readonly model: string,
  ) {
    // With no explicit key the SDK resolves credentials itself (env, `ant auth login` profile, WIF).
    this.client = new Anthropic(apiKey ? { apiKey, maxRetries: 3 } : { maxRetries: 3 });
  }

  async generate<T>(req: GenerateRequest<T>): Promise<T> {
    const useFallbacks = FALLBACK_MODELS.test(this.model);
    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: req.maxTokens ?? 8000,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        output_config: {
          ...(EFFORT_MODELS.test(this.model) ? { effort: env.LLM_EFFORT } : {}),
          format: betaZodOutputFormat(req.schema as z.ZodType),
        },
        // Server-side fallback: if the primary model declines, the API re-runs the request on a fallback model.
        ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
      if (response.stop_reason === "refusal") throw new LLMError("Model declined the request", false);
      if (response.stop_reason === "max_tokens") throw new LLMError("Response truncated (max_tokens)", true);
      if (response.parsed_output == null) throw new LLMError("Model returned no parseable output", true);
      return response.parsed_output as T;
    } catch (err) {
      if (err instanceof LLMError) throw err;
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
        throw new LLMError(`Anthropic authentication failed: ${err.message}`, false);
      if (err instanceof Anthropic.BadRequestError) throw new LLMError(`Anthropic bad request: ${err.message}`, false);
      if (err instanceof Anthropic.RateLimitError) throw new LLMError("Anthropic rate limited", true);
      if (err instanceof Anthropic.APIError) throw new LLMError(`Anthropic API error ${err.status}: ${err.message}`, true);
      throw new LLMError(`Anthropic request failed: ${(err as Error).message}`, true);
    }
  }
}

/** Any OpenAI-compatible chat completions endpoint (OpenAI, OpenRouter, Groq, Together, Ollama, LM Studio, …). */
export class OpenAICompatibleProvider implements LLMProvider {
  name = "openai-compatible";
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    readonly model: string,
  ) {}

  async generate<T>(req: GenerateRequest<T>): Promise<T> {
    const jsonSchema = JSON.stringify(z.toJSONSchema(req.schema as z.ZodType));
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 8000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${req.system}\n\nRespond ONLY with a JSON object matching this JSON Schema:\n${jsonSchema}` },
          { role: "user", content: req.prompt },
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new LLMError(`LLM request failed: ${res.status} ${body.slice(0, 300)}`, res.status === 429 || res.status >= 500);
    }
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new LLMError("LLM returned empty content", true);
    let data: unknown;
    try {
      data = JSON.parse(content.replace(/^```(json)?\s*|\s*```$/g, ""));
    } catch {
      throw new LLMError("LLM returned invalid JSON", true);
    }
    const parsed = req.schema.safeParse(data);
    if (!parsed.success) throw new LLMError(`LLM output failed validation: ${parsed.error.message.slice(0, 300)}`, true);
    return parsed.data;
  }
}

/** In-process AI provider health, exposed on /api/status and used for alerts. */
export interface AIHealth {
  calls: number;
  failures: number;
  consecutiveFailures: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
}

const health: AIHealth = { calls: 0, failures: 0, consecutiveFailures: 0, lastSuccessAt: null, lastFailureAt: null, lastError: null };

export function aiHealth(): AIHealth {
  return { ...health };
}

/** Wraps a provider so every call is counted and failures are logged as structured events. */
function instrument(provider: LLMProvider): LLMProvider {
  return {
    name: provider.name,
    model: provider.model,
    async generate<T>(req: GenerateRequest<T>): Promise<T> {
      health.calls++;
      try {
        const out = await provider.generate(req);
        health.consecutiveFailures = 0;
        health.lastSuccessAt = new Date().toISOString();
        return out;
      } catch (err) {
        health.failures++;
        health.consecutiveFailures++;
        health.lastFailureAt = new Date().toISOString();
        health.lastError = (err as Error).message.slice(0, 300);
        logger.event("warn", "ai.failure", `AI provider call failed: ${health.lastError}`, {
          provider: provider.name,
          model: provider.model,
          retryable: err instanceof LLMError ? err.retryable : true,
          consecutiveFailures: health.consecutiveFailures,
        });
        throw err;
      }
    },
  };
}

let cached: LLMProvider | null | undefined;

/** Replaces the configured provider (tests use a local fake so no external API is ever called). */
export function setLLMProviderForTesting(provider: LLMProvider | null): void {
  cached = provider ? instrument(provider) : null;
  Object.assign(health, { calls: 0, failures: 0, consecutiveFailures: 0, lastSuccessAt: null, lastFailureAt: null, lastError: null });
}

/** Returns the configured provider, or null when AI processing is disabled/unconfigured. */
export function getLLM(): LLMProvider | null {
  if (cached !== undefined) return cached;
  const choice =
    env.LLM_PROVIDER === "auto"
      ? env.ANTHROPIC_API_KEY
        ? "anthropic"
        : env.OPENAI_API_KEY
          ? "openai"
          : "none"
      : env.LLM_PROVIDER;
  if (choice === "anthropic") cached = instrument(new AnthropicProvider(env.ANTHROPIC_API_KEY, env.LLM_MODEL ?? DEFAULT_ANTHROPIC_MODEL));
  else if (choice === "openai")
    cached = instrument(new OpenAICompatibleProvider(env.OPENAI_BASE_URL, env.OPENAI_API_KEY, env.LLM_MODEL ?? DEFAULT_OPENAI_MODEL));
  else cached = null;
  logger.info(cached ? `AI processing: ${cached.name} (${cached.model})` : "AI processing disabled — using heuristic summaries");
  return cached;
}
