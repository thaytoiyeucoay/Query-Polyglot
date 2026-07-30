import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { translationRequestSchema } from "@/shared/api-schema";
import { translate, TranslationError } from "@/server/orchestration/translate";
import { getRateLimiter, getClientIp } from "@/server/config/rate-limiter";
import { logger } from "@/server/observability/logger";

export async function POST(request: NextRequest) {
  const requestId = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const clientIp = getClientIp(request);

  const rateLimit = getRateLimiter().check(clientIp);
  if (!rateLimit.allowed) {
    const retryAfter = Math.ceil((rateLimit.resetAt - Date.now()) / 1000);
    logger.warn("Rate limit exceeded", { requestId, clientIp });
    return NextResponse.json(
      {
        requestId,
        error: {
          code: "RATE_LIMITED",
          message: "Quá nhiều yêu cầu. Vui lòng giảm tần suất.",
          retryable: true,
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfter),
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(rateLimit.resetAt),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        requestId,
        error: {
          code: "INVALID_REQUEST",
          message: "Body yêu cầu phải là JSON hợp lệ",
          retryable: false,
        },
      },
      { status: 400 }
    );
  }

  const parsed = translationRequestSchema.safeParse(body);
  if (!parsed.success) {
    const messages = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    return NextResponse.json(
      {
        requestId,
        error: {
          code: "INVALID_REQUEST",
          message: messages.join("; "),
          retryable: false,
        },
      },
      { status: 400 }
    );
  }

  const { prompt, dialects, context } = parsed.data;

  logger.info("Translation request received", {
    requestId,
    clientIp,
    dialectCount: dialects.length,
    promptLength: prompt.length,
  });

  try {
    const result = await translate({
      prompt,
      dialects: dialects as Array<
        "javascript-regex" | "postgresql" | "mysql" | "ripgrep" | "elasticsearch" | "mongodb" | "jq" | "cypher"
      >,
      context,
      signal: request.signal,
      requestId,
    });

    return NextResponse.json(result, {
      headers: {
        "X-RateLimit-Remaining": String(rateLimit.remaining),
      },
    });
  } catch (err) {
    if (err instanceof TranslationError) {
      logger.warn("Translation failed", {
        requestId,
        code: err.code,
        retryable: err.retryable,
      });

      return NextResponse.json(
        {
          requestId,
          error: {
            code: err.code,
            message: err.message,
            retryable: err.retryable,
          },
        },
        { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500 }
      );
    }

    logger.error("Unexpected error in translation route", {
      requestId,
      error: String(err),
    });

    return NextResponse.json(
      {
        requestId,
        error: {
          code: "INTERNAL_ERROR",
          message: "Đã xảy ra lỗi không mong muốn",
          retryable: false,
        },
      },
      { status: 500 }
    );
  }
}
