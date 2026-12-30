import { codes } from "./codes.js"

export type ApiErrorCode = typeof codes[number]

export class HugoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

export interface RateLimit {
  limit?: number
  remaining?: number
  resetSeconds?: number
  retryAfterMs?: number
}

export class HttpError extends HugoError {
  constructor(readonly status: number, readonly rateLimit: RateLimit, readonly code?: ApiErrorCode,
    readonly toShare?: number) {
    super(`HugoSMP HTTP ${status}`)
  }
}

export async function httpError(response: Response, rate: RateLimit) {
  const body = await response.json().catch(() => undefined)
  const code = codes.find(value => value === body?.error?.code)
  const share = body?.error?.to_share
  const toShare = code === "amounts" && Number.isSafeInteger(share) && share >= 0 ? share : undefined
  const ErrorType = response.status === 429 ? RateLimitError : HttpError
  return new ErrorType(response.status, rate, code, toShare)
}

export class RateLimitError extends HttpError {}
export class TimeoutError extends HugoError {}
export class AbortError extends HugoError {}
export class NetworkError extends HugoError {}
export class ResponseError extends HugoError {}
