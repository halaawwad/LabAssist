import { HttpException, HttpStatus, Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AiSuggestionError, createAiClient, generateStructured } from "../suggest/aiEngine";
import { Database } from "../database/database.service";

/** Sprint 8 AI settings. Independent of Sprint 6 component generation; keys are shared, nothing else. */
export type LearningAiConfig = {
  provider: "gemini" | "openai" | "disabled";
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  monthlyBudgetUsd: number;
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  paidRequestsEnabled: boolean;
  workspaceDailyLimit: number;
  /** Per-workspace daily limits; may be switched off for development/testing. The global budget always applies. */
  dailyLimitEnabled: boolean;
};
const num = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return value?.trim() && Number.isFinite(parsed) ? parsed : fallback;
};
export function learningAiConfig(env: NodeJS.ProcessEnv = process.env): LearningAiConfig {
  const provider = (env.LEARNING_AI_PROVIDER?.trim().toLowerCase() ||
    "disabled") as LearningAiConfig["provider"];
  const known = ["gemini", "openai", "disabled"].includes(provider) ? provider : "disabled";
  return {
    provider: known,
    model:
      env.LEARNING_AI_MODEL?.trim() ||
      (known === "openai" ? "gpt-6.2-sol" : env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite"),
    timeoutMs: Math.min(Math.max(num(env.LEARNING_AI_TIMEOUT_MS, 90000), 5000), 180000),
    maxOutputTokens: Math.min(Math.max(num(env.LEARNING_AI_MAX_OUTPUT_TOKENS, 12000), 1000), 32000),
    monthlyBudgetUsd: Math.max(num(env.LEARNING_AI_MONTHLY_BUDGET_USD, 0), 0),
    inputUsdPerMTok: Math.max(num(env.LEARNING_AI_INPUT_USD_PER_MTOK, 0), 0),
    outputUsdPerMTok: Math.max(num(env.LEARNING_AI_OUTPUT_USD_PER_MTOK, 0), 0),
    paidRequestsEnabled: env.LEARNING_AI_PAID_REQUESTS_ENABLED === "true",
    workspaceDailyLimit: Math.max(Math.floor(num(env.LEARNING_AI_WORKSPACE_DAILY_LIMIT, 20)), 0),
    dailyLimitEnabled: env.LEARNING_AI_DAILY_LIMIT_ENABLED?.trim().toLowerCase() !== "false",
  };
}
/** Why AI is unavailable, or null. Without prices and a budget, spending cannot be bounded, so AI stays off. */
export function learningAiBlocker(config: LearningAiConfig, provider: LearningAiProvider | null) {
  if (config.provider === "disabled" || !provider) return "disabled";
  if (!config.paidRequestsEnabled) return "paid-requests-disabled";
  if (config.monthlyBudgetUsd <= 0) return "budget-not-configured";
  if (config.inputUsdPerMTok <= 0 || config.outputUsdPerMTok <= 0) return "pricing-not-configured";
  return null;
}

export type LearningAiUsage = { inputTokens: number; outputTokens: number };
export type LearningAiRequest<T> = {
  system: string;
  input: string;
  schemaName: string;
  /** Strict JSON schema: every object lists all properties as required, no additional properties. */
  schema: object;
  maxOutputTokens: number;
  timeoutMs: number;
  validate: (raw: unknown) => T | null;
  /** Optional photos (e.g. wiring) for vision-capable models; base64 without a data: prefix. */
  images?: { mimeType: string; data: string }[];
};
export interface LearningAiProvider {
  readonly name: string;
  readonly model: string;
  generate<T>(request: LearningAiRequest<T>): Promise<{ value: T; usage: LearningAiUsage | null }>;
}
export const LEARNING_AI_PROVIDER = Symbol("LEARNING_AI_PROVIDER");

/** `charged`: the provider may have processed (and billed) the request. */
export class LearningAiError extends Error {
  constructor(
    readonly code: string,
    readonly charged: boolean,
    readonly usage: LearningAiUsage | null = null,
  ) {
    super(code);
  }
}
const uncharged = new Set([
  "invalid-key",
  "permission",
  "rate-limit",
  "bad-request",
  "model-not-found",
  "network",
]);

/** Gemini through the existing structured-call helper (timeout, no retries, key redaction, call log). */
export class GeminiLearningProvider implements LearningAiProvider {
  readonly name = "gemini";
  constructor(
    private readonly apiKey: string,
    readonly model: string,
  ) {}
  async generate<T>(request: LearningAiRequest<T>) {
    let usage: LearningAiUsage | null = null;
    try {
      const value = await generateStructured<T>(
        {
          client: createAiClient(this.apiKey),
          model: this.model,
          timeoutMs: request.timeoutMs,
          apiKey: this.apiKey,
        },
        {
          feature: "learning-" + request.schemaName,
          system: request.system,
          contents: request.images?.length
            ? [
                {
                  role: "user",
                  parts: [
                    { text: request.input },
                    ...request.images.map((i) => ({
                      inlineData: { mimeType: i.mimeType, data: i.data },
                    })),
                  ],
                },
              ]
            : request.input,
          schema: request.schema,
          maxOutputTokens: request.maxOutputTokens,
          validateResponse: (response) => {
            const meta = response.usageMetadata;
            usage = {
              inputTokens: meta?.promptTokenCount ?? 0,
              outputTokens: (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0),
            };
            return true;
          },
          validate: request.validate,
        },
      );
      return { value, usage };
    } catch (error) {
      const code = error instanceof AiSuggestionError ? error.reason : "bad-response";
      throw new LearningAiError(code, !uncharged.has(code), usage);
    }
  }
}

/** OpenAI Responses API with strict structured output; plain fetch, no new dependency. */
export class OpenAiLearningProvider implements LearningAiProvider {
  readonly name = "openai";
  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  async generate<T>(request: LearningAiRequest<T>) {
    let response: Response;
    try {
      response = await this.fetcher("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          instructions: request.system,
          input: request.images?.length
            ? [
                {
                  role: "user",
                  content: [
                    { type: "input_text", text: request.input },
                    ...request.images.map((i) => ({
                      type: "input_image",
                      image_url: `data:${i.mimeType};base64,${i.data}`,
                    })),
                  ],
                },
              ]
            : request.input,
          max_output_tokens: request.maxOutputTokens,
          store: false,
          text: {
            format: {
              type: "json_schema",
              name: request.schemaName,
              schema: request.schema,
              strict: true,
            },
          },
        }),
        signal: AbortSignal.timeout(request.timeoutMs),
      });
    } catch (error) {
      const timeout = (error as { name?: string })?.name === "TimeoutError";
      throw new LearningAiError(timeout ? "timeout" : "network", timeout);
    }
    if (!response.ok) {
      const s = response.status;
      const code =
        s === 401
          ? "invalid-key"
          : s === 403
            ? "permission"
            : s === 429
              ? "rate-limit"
              : s === 404
                ? "model-not-found"
                : s >= 500
                  ? "server-error"
                  : "bad-request";
      throw new LearningAiError(code, s >= 500);
    }
    const data = (await response.json().catch(() => null)) as {
      status?: string;
      output?: { type?: string; content?: { type?: string; text?: string }[] }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    } | null;
    const usage = data?.usage
      ? { inputTokens: data.usage.input_tokens ?? 0, outputTokens: data.usage.output_tokens ?? 0 }
      : null;
    const parts =
      data?.output?.flatMap((item) => (item.type === "message" ? (item.content ?? []) : [])) ?? [];
    if (parts.some((part) => part.type === "refusal"))
      throw new LearningAiError("blocked", true, usage);
    const text = parts.find((part) => part.type === "output_text")?.text;
    if (data?.status !== "completed" || !text)
      throw new LearningAiError("bad-response", true, usage);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new LearningAiError("bad-response", true, usage);
    }
    const value = request.validate(parsed);
    if (value === null) throw new LearningAiError("bad-response", true, usage);
    return { value, usage };
  }
}

export function createLearningAiProvider(
  config = learningAiConfig(),
  env: NodeJS.ProcessEnv = process.env,
): LearningAiProvider | null {
  if (config.provider === "gemini" && env.GEMINI_API_KEY?.trim())
    return new GeminiLearningProvider(env.GEMINI_API_KEY.trim(), config.model);
  if (config.provider === "openai" && env.OPENAI_API_KEY?.trim())
    return new OpenAiLearningProvider(env.OPENAI_API_KEY.trim(), config.model);
  return null;
}

export type LearningAiPurpose =
  | "PLAN_GENERATE"
  | "PLAN_DISCUSS"
  | "PLAN_RESCHEDULE"
  | "LESSON_GENERATE"
  | "MENTOR_CHAT"
  | "MENTOR_TROUBLESHOOT"
  | "REPORT_REVIEW"
  | "PRESENTATION_REVIEW";
const AI_MESSAGES: Record<string, string> = {
  disabled: "AI planning is not configured.",
  "paid-requests-disabled": "AI planning is turned off until paid requests are approved.",
  "budget-not-configured": "AI planning has no budget configured.",
  "pricing-not-configured": "AI planning has no model pricing configured.",
  "budget-exhausted": "The monthly AI budget is used up.",
  "daily-limit": "This workspace reached today's AI request limit.",
};
const aiError = (status: HttpStatus, code: string) =>
  new HttpException(
    {
      statusCode: status,
      code,
      message:
        AI_MESSAGES[code] ??
        "The AI planner could not complete the request. Nothing was changed; try again.",
    },
    status,
  );

/** Conservative per-image input estimate used only for budget reservations. */
const IMAGE_TOKENS = 2000;

/** Budget-reserving gateway: reserve before the call, settle actual usage after, fail closed. */
@Injectable()
export class LearningAiGateway {
  constructor(
    private readonly db: Database,
    @Optional() @Inject(LEARNING_AI_PROVIDER) private readonly provider: LearningAiProvider | null,
  ) {}

  status() {
    const config = learningAiConfig();
    const blocker = learningAiBlocker(config, this.provider);
    return {
      available: !blocker,
      reason: blocker,
      provider: this.provider?.name ?? config.provider,
      model: this.provider?.model ?? config.model,
    };
  }

  /** Throws the same error `run` would when AI is unavailable, without reserving anything. */
  assertAvailable() {
    const blocker = learningAiBlocker(learningAiConfig(), this.provider);
    if (blocker) throw aiError(HttpStatus.SERVICE_UNAVAILABLE, blocker);
  }

  private cost(config: LearningAiConfig, usage: LearningAiUsage) {
    return (
      (usage.inputTokens * config.inputUsdPerMTok + usage.outputTokens * config.outputUsdPerMTok) /
      1_000_000
    );
  }

  /** `projectId` scopes the daily limit to the official project (used when no Learning Hub workspace is required). */
  async run<T>(
    context: {
      workspaceId: string | null;
      projectId?: string;
      accountId: string;
      purpose: LearningAiPurpose;
    },
    request: Omit<LearningAiRequest<T>, "maxOutputTokens" | "timeoutMs">,
  ): Promise<T> {
    const config = learningAiConfig();
    const blocker = learningAiBlocker(config, this.provider);
    if (blocker || !this.provider)
      throw aiError(HttpStatus.SERVICE_UNAVAILABLE, blocker ?? "disabled");
    const provider = this.provider;
    const requestedInput =
      Math.ceil((request.system.length + request.input.length) / 3) +
      (request.images?.length ?? 0) * IMAGE_TOKENS;
    const inputLimit = process.env.LEARNING_AI_MAX_INPUT_TOKENS;
    if (
      inputLimit !== undefined &&
      (!Number.isSafeInteger(Number(inputLimit)) ||
        Number(inputLimit) < 1 ||
        requestedInput > Number(inputLimit))
    )
      throw aiError(HttpStatus.TOO_MANY_REQUESTS, "input-limit");
    const requestLimit = process.env.LEARNING_AI_MONTHLY_REQUEST_LIMIT;
    if (
      requestLimit !== undefined &&
      (!Number.isSafeInteger(Number(requestLimit)) || Number(requestLimit) < 0)
    )
      throw aiError(HttpStatus.SERVICE_UNAVAILABLE, "invalid-request-limit");
    const reserve = this.cost(config, {
      inputTokens:
        Math.ceil((request.system.length + request.input.length) / 3) +
        (request.images?.length ?? 0) * IMAGE_TOKENS,
      outputTokens: config.maxOutputTokens,
    });
    const usageId = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('learning-ai-budget'))`;
      const [state] = await tx.$queryRaw<
        { spent: Prisma.Decimal | null; today: number; monthly: number }[]
      >`
        SELECT (SELECT SUM(CASE WHEN status='RESERVED' THEN reserved_usd ELSE cost_usd END) FROM labassist_student.learning_ai_usage WHERE created_at>=date_trunc('month',now())) AS spent,
               (SELECT count(*)::int FROM labassist_student.learning_ai_usage WHERE created_at>=date_trunc('month',now())) AS monthly,
               (SELECT count(*)::int FROM labassist_student.learning_ai_usage WHERE created_at>now()-interval '1 day'
                 AND CASE WHEN ${context.projectId ?? null}::uuid IS NOT NULL THEN project_id=${context.projectId ?? null}::uuid ELSE workspace_id=${context.workspaceId}::uuid END) AS today`;
      if (requestLimit !== undefined && state.monthly >= Number(requestLimit))
        throw aiError(HttpStatus.TOO_MANY_REQUESTS, "request-limit");
      if (config.dailyLimitEnabled && state.today >= config.workspaceDailyLimit)
        throw aiError(HttpStatus.TOO_MANY_REQUESTS, "daily-limit");
      if (Number(state.spent ?? 0) + reserve > config.monthlyBudgetUsd)
        throw aiError(HttpStatus.TOO_MANY_REQUESTS, "budget-exhausted");
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`INSERT INTO labassist_student.learning_ai_usage(workspace_id,project_id,account_id,purpose,provider,model,reserved_usd)
        VALUES(${context.workspaceId}::uuid,${context.projectId ?? null}::uuid,${context.accountId}::uuid,${context.purpose},${provider.name},${provider.model},${reserve}) RETURNING id`;
      return row.id;
    });
    const settle = (
      status: "SUCCEEDED" | "FAILED",
      cost: number,
      usage: LearningAiUsage | null,
      code: string | null,
    ) =>
      this.db
        .$executeRaw`UPDATE labassist_student.learning_ai_usage SET status=${status},cost_usd=${cost},input_tokens=${usage?.inputTokens ?? null},output_tokens=${usage?.outputTokens ?? null},error_code=${code},settled_at=now() WHERE id=${usageId}::uuid`;
    try {
      const result = await provider.generate({
        ...request,
        maxOutputTokens: config.maxOutputTokens,
        timeoutMs: config.timeoutMs,
      });
      await settle(
        "SUCCEEDED",
        result.usage ? this.cost(config, result.usage) : reserve,
        result.usage,
        null,
      );
      return result.value;
    } catch (error) {
      const failure =
        error instanceof LearningAiError ? error : new LearningAiError("bad-response", true);
      const cost = failure.usage ? this.cost(config, failure.usage) : failure.charged ? reserve : 0;
      await settle("FAILED", cost, failure.usage, failure.code);
      throw aiError(HttpStatus.SERVICE_UNAVAILABLE, "ai-" + failure.code);
    }
  }
}
