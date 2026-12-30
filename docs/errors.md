---
title: "Errors and rate limits"
description: "Handle failures, pagination, cancellation and safe retries."
sidebar:
  order: 11
---

# Errors and rate limits

All SDK errors extend `HugoError`. Catch both synchronous validation errors and asynchronous failures around the call.

| Class            | Meaning                                                                |
| ---------------- | ---------------------------------------------------------------------- |
| `HugoError`      | Invalid local configuration or input                                   |
| `HttpError`      | HTTP status, optional provider code and rate metadata                  |
| `RateLimitError` | HTTP 429, a subclass of HttpError                                      |
| `NetworkError`   | Transport failure                                                      |
| `ResponseError`  | Invalid JSON, unexpected shape, mismatched response or unsupported 304 |
| `AbortError`     | Caller cancelled the operation                                         |
| `TimeoutError`   | Deadline reached                                                       |
| `AuthError`      | Login stage in `code` and sanitized reason in `detail`                 |

`HttpError.code` is an allowlisted `ApiErrorCode`. For an `amounts` conflict, `toShare` can contain the remaining amount. Avoid logging raw bodies and provider messages.

## Limits

Market, server and news share 120 requests per minute and 50,000 per day per key. Connections, events, payments and AFK share 300 requests per minute per key and a concurrency limit of 20. AFK has additional per-player limits.

Read `client.rateLimit` for the latest response or `error.rateLimit` for a failed HTTP request. Fields are optional. `limit` and `remaining` are request counts. `resetSeconds` is in seconds and `retryAfterMs` is in milliseconds. Concurrent calls may update the client snapshot out of order.

## Retries and cancellation

Data GETs retry a 503 once after 250 ms or a supplied Retry-After delay up to one second. The timeout covers both attempts and the wait. The SDK sends unconditional requests and rejects an unexpected 304. A 429 returns immediately. Respect Retry-After before scheduling another call. For paginated reads, resume from the last successfully processed cursor.

```ts
import { RateLimitError, type HugoSMP } from "@hmlabs-gaming/hsmp-sdk";

export async function status(sdk: HugoSMP, signal: AbortSignal) {
  try {
    return await sdk.server.getStatus({ signal });
  } catch (error) {
    if (error instanceof RateLimitError)
      return { retryAfterMs: error.rateLimit.retryAfterMs };
    throw error;
  }
}
```

Other service methods and login exchanges make a single attempt. A timeout or cancellation can leave a write's outcome uncertain. Follow [payment recovery](./pay.md) instead of blindly resending.
