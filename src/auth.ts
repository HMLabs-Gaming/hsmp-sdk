import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { createRemoteJWKSet, customFetch, errors, jwtVerify } from "jose"
import { HugoError, AbortError, TimeoutError } from "./errors.js"

const issuer = "https://www.hugosmp.net/oauth"
const api = "https://api.hugosmp.net/oauth"
const random = () => randomBytes(32).toString("base64url")

export interface HugoClaims {
  afk?: boolean
  sub: string
  name: string
  uuid: string
  edition: "java" | "bedrock"
  preferred_username: string
  mode: "test" | "live"
  exp: number
}

export interface AuthTransaction {
  state: string
  nonce: string
  verifier: string
  expiresAt: number
}

export interface AuthStore {
  save(session: string, transaction: AuthTransaction): Promise<void>
  /** Atomically remove and return the transaction for this session. */
  consume(session: string): Promise<AuthTransaction | undefined>
}

export interface HugoAuthOptions {
  clientId: string
  clientSecret: string
  redirectUri: string
  mode: HugoClaims["mode"]
  store: AuthStore
  fetch?: typeof fetch
}

export class AuthError extends HugoError {
  constructor(readonly code: "configuration" | "session" | "state" | "provider" | "exchange" | "identity",
    readonly detail?: string) {
    super("HugoAuth " + code + " error")
  }
}

function oauthError(value: unknown) {
  const allowed = ["access_denied", "invalid_request", "invalid_client", "invalid_grant",
    "unauthorized_client", "unsupported_grant_type", "invalid_scope", "server_error",
    "temporarily_unavailable", "login_required", "consent_required", "interaction_required"]
  return allowed.find(code => code === value) ?? "unknown"
}

function identityError(error: unknown) {
  if (error instanceof errors.JWTExpired) return error.claim === "iat" ? "iat_too_old" : "JWTExpired"
  if (error instanceof errors.JWTClaimValidationFailed) {
    if (error.claim === "iat") {
      if (error.reason === "missing") return "iat_missing"
      if (error.reason === "invalid") return "iat_invalid"
      return "iat_future"
    }
    const claims = ["iss", "aud", "exp", "iat", "nbf", "sub", "nonce", "mode"]
    return claims.find(name => name === error.claim) ?? "JWTClaimValidationFailed"
  }
  if (error instanceof errors.JWKSNoMatchingKey) return "JWKSNoMatchingKey"
  if (error instanceof errors.JWKSMultipleMatchingKeys) return "JWKSMultipleMatchingKeys"
  if (error instanceof errors.JWKSTimeout) return "JWKSTimeout"
  if (error instanceof errors.JWKSInvalid) return "JWKSInvalid"
  if (error instanceof errors.JWSSignatureVerificationFailed) return "JWSSignatureVerificationFailed"
  if (error instanceof errors.JOSEAlgNotAllowed) return "JOSEAlgNotAllowed"
  if (error instanceof errors.JWTInvalid) return "JWTInvalid"
  return error instanceof errors.JOSEError ? "JOSEError" : "verification_failed"
}

export class HugoAuth {
  #options: HugoAuthOptions

  constructor(options: HugoAuthOptions) {
    let uri: URL
    try {
      uri = new URL(options.redirectUri)
    } catch {
      throw new AuthError("configuration")
    }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname)
    if (!options.clientId || !options.clientSecret || !/^[!-~]+$/.test(options.clientId) ||
        options.clientId.includes(":") || !/^[!-~]+$/.test(options.clientSecret) ||
        !["test", "live"].includes(options.mode) ||
        uri.username || uri.password || uri.hash || uri.search || uri.href !== options.redirectUri ||
        (uri.protocol !== "https:" && !(local && uri.protocol === "http:" && options.mode === "test")))
      throw new AuthError("configuration")
    this.#options = { ...options }
  }

  async authorize(session: string, options: { afk?: boolean } = {}): Promise<URL> {
    if (!session) throw new AuthError("session")
    const state = random()
    const nonce = random()
    const verifier = random()
    const url = new URL(issuer + "/authorize")
    url.search = new URLSearchParams({
      response_type: "code", scope: options.afk ? "openid afk" : "openid", client_id: this.#options.clientId,
      redirect_uri: this.#options.redirectUri, state, nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url")
    }).toString()
    try {
      await this.#options.store.save(session, { state, nonce, verifier, expiresAt: Date.now() + 300_000 })
    } catch {
      throw new AuthError("session", "store_failed")
    }
    return url
  }

  async callback(session: string, callbackUrl: string, signal?: AbortSignal): Promise<HugoClaims> {
    const { store, clientId, clientSecret, redirectUri, mode, fetch = globalThis.fetch } = this.#options
    let transaction: AuthTransaction | undefined
    try {
      transaction = session ? await store.consume(session) : undefined
    } catch {
      throw new AuthError("session", "store_failed")
    }
    if (!transaction) throw new AuthError("session", "missing_transaction")
    if (transaction.expiresAt <= Date.now()) throw new AuthError("session", "expired_transaction")
    let url: URL
    try {
      url = new URL(callbackUrl)
    } catch {
      throw new AuthError("state", "invalid_url")
    }
    const params = url.searchParams
    const state = Buffer.from(params.get("state") ?? "")
    const expected = Buffer.from(transaction.state)
    if (callbackUrl.split("?")[0] !== redirectUri || url.hash) throw new AuthError("state", "redirect_uri")
    if (params.getAll("state").length !== 1 || state.length !== expected.length || !timingSafeEqual(state, expected))
      throw new AuthError("state", "mismatch")
    if (params.getAll("iss").length > 1 || params.getAll("iss").some(value => value !== issuer))
      throw new AuthError("state", "iss")
    const code = params.get("code")
    if (params.has("error")) throw new AuthError("provider", oauthError(params.get("error")))
    if (!code || params.getAll("code").length !== 1) throw new AuthError("provider", "invalid_code")

    const timeout = AbortSignal.timeout(10_000)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    let stage: "exchange" | "identity" = "exchange"
    let status: number | undefined
    let loadingKeys = false
    try {
      combined.throwIfAborted()
      const response = await fetch(api + "/token", {
        method: "POST", redirect: "error", signal: combined, cache: "no-store",
        headers: {
          Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          grant_type: "authorization_code", code, code_verifier: transaction.verifier, redirect_uri: redirectUri
        })
      })
      status = response.status
      const tokens = await response.json()
      if (status !== 200 || tokens?.error)
        throw new AuthError("exchange", "http_" + status + "." + oauthError(tokens?.error))
      if (typeof tokens?.id_token !== "string") throw new AuthError("exchange", "http_200.missing_id_token")
      stage = "identity"
      const keys = createRemoteJWKSet(new URL(api + "/keys"), {
        [customFetch]: async (url, init) => {
          loadingKeys = true
          const response = await fetch(url, {
            ...init, signal: AbortSignal.any([combined, init.signal]), redirect: "error"
          })
          loadingKeys = false
          return response
        }
      })
      const { payload } = await jwtVerify(tokens.id_token, keys, {
        issuer, audience: clientId, algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "sub", "nonce", "mode"], maxTokenAge: "10m",
        clockTolerance: 5
      })
      combined.throwIfAborted()
      // JOSE applies its tolerance to all time claims. Only allow skew for a fresh iat.
      const now = Math.floor(Date.now() / 1000)
      if (typeof payload.exp !== "number" || payload.exp <= now) throw new AuthError("identity", "JWTExpired")
      if (payload.nbf !== undefined && payload.nbf > now) throw new AuthError("identity", "nbf")
      if (typeof payload.iat !== "number" || now - payload.iat > 600) throw new AuthError("identity", "iat_too_old")
      const { sub, name, uuid, edition, preferred_username, exp } = payload
      if (payload.nonce !== transaction.nonce) throw new AuthError("identity", "nonce")
      if (payload.mode !== mode) throw new AuthError("identity", "mode")
      if (payload.aud !== clientId) throw new AuthError("identity", Array.isArray(payload.aud) ? "aud_array" : "aud")
      if (typeof sub !== "string" || !/^[\w-]{43}$/.test(sub)) throw new AuthError("identity", "sub")
      if (typeof name !== "string") throw new AuthError("identity", "name")
      if (typeof uuid !== "string") throw new AuthError("identity", "uuid")
      if (typeof preferred_username !== "string") throw new AuthError("identity", "preferred_username")
      if (edition !== "java" && edition !== "bedrock") throw new AuthError("identity", "edition")
      if (typeof exp !== "number") throw new AuthError("identity", "exp")
      if (payload.afk !== undefined && typeof payload.afk !== "boolean") throw new AuthError("identity", "afk")
      return { sub, name, uuid, edition, preferred_username, mode, exp,
        ...(typeof payload.afk === "boolean" ? { afk: payload.afk } : {}) }
    } catch (error) {
      if (signal?.aborted) throw new AbortError(stage + ".abort")
      if (timeout.aborted) throw new TimeoutError(stage + ".timeout")
      if (error instanceof AuthError) throw error
      if (stage === "exchange")
        throw new AuthError(stage, status === undefined ? "request_failed" : "http_" + status + ".invalid_response")
      throw new AuthError(stage, loadingKeys ? "jwks_request_failed" : identityError(error))
    }
  }
}
