import { createHash } from "node:crypto"
import { exportJWK, generateKeyPair, SignJWT } from "jose"
import { expect, it, vi } from "vitest"
import { AbortError, AuthError, HugoAuth, type AuthTransaction } from "../src/index.js"

const issuer = "https://www.hugosmp.net/oauth"
const redirectUri = "https://hsmp-sdk.hmlabs.eu/auth/callback"
const clientId = "fixture-client"
const clientSecret = "fixture-secret"
const keys = await generateKeyPair("RS256", { extractable: true })
const other = await generateKeyPair("RS256")
const jwk = await exportJWK(keys.publicKey)

async function setup(change: Record<string, unknown> = {}, badKey = false) {
  const sessions = new Map<string, AuthTransaction>()
  const fetch = vi.fn<typeof globalThis.fetch>(async url => {
    if (String(url).endsWith("/keys")) return Response.json({ keys: [jwk] })
    const now = Math.floor(Date.now() / 1000)
    const token = await new SignJWT({
      iss: issuer, aud: clientId, exp: now + 600, iat: now, sub: "a".repeat(43),
      name: "Player", preferred_username: "Player", edition: "java", mode: "test",
      uuid: "0f6a1c52-7b3e-4d18-9c40-5e2b7a91d3f6", nonce: login.searchParams.get("nonce"), ...change
    }).setProtectedHeader({ alg: "RS256" }).sign(badKey ? other.privateKey : keys.privateKey)
    return Response.json({ id_token: token, access_token: "unused" })
  })
  const auth = new HugoAuth({
    clientId, clientSecret, redirectUri, mode: "test", fetch,
    store: {
      async save(id, transaction) { sessions.set(id, transaction) },
      async consume(id) {
        const transaction = sessions.get(id)
        sessions.delete(id)
        return transaction
      }
    }
  })
  const login: URL = await auth.authorize("session")
  const callback = redirectUri + "?code=fixture&state=" + login.searchParams.get("state")
  return { auth, login, callback, sessions, fetch }
}

it("binds S256, state and nonce to a single server-side code exchange", async () => {
  const { auth, login, callback, sessions, fetch } = await setup()
  const transaction = sessions.get("session")!
  expect(login.origin + login.pathname).toBe(issuer + "/authorize")
  expect(Object.fromEntries(login.searchParams)).toMatchObject({
    client_id: clientId, response_type: "code", scope: "openid", redirect_uri: redirectUri,
    code_challenge_method: "S256", nonce: transaction.nonce,
    code_challenge: createHash("sha256").update(transaction.verifier).digest("base64url")
  })
  expect(login.href).not.toContain(transaction.verifier)
  const results = await Promise.allSettled([auth.callback("session", callback), auth.callback("session", callback)])
  expect(results[0]).toMatchObject({ status: "fulfilled", value: { mode: "test", name: "Player" } })
  expect(JSON.stringify(results)).not.toContain("unused")
  expect(results[1]).toMatchObject({ status: "rejected", reason: { code: "session" } })
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "https://api.hugosmp.net/oauth/token", "https://api.hugosmp.net/oauth/keys"
  ])
  const init = fetch.mock.calls[0][1]!
  expect(init.headers).toMatchObject({ Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64") })
  expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
    grant_type: "authorization_code", code: "fixture", code_verifier: transaction.verifier, redirect_uri: redirectUri
  })
})

it("requests AFK consent only on explicit opt-in", async () => {
  const { auth, login } = await setup()
  expect(login.searchParams.get("scope")).toBe("openid")
  expect((await auth.authorize("afk", { afk: true })).searchParams.get("scope")).toBe("openid afk")
})

it("allows a small future issue time without extending expiry or the ten-minute lifetime", async () => {
  const now = Math.floor(Date.now() / 1000)
  const fresh = await setup({ iat: now + 2 })
  await expect(fresh.auth.callback("session", fresh.callback)).resolves.toMatchObject({ mode: "test" })
  for (const [claims, detail] of [
    [{ iat: now + 60 }, "iat_future"], [{ iat: now - 601 }, "iat_too_old"],
    [{ exp: now - 1 }, "JWTExpired"], [{ nbf: now + 4 }, "nbf"],
    [{ iat: undefined }, "iat_missing"], [{ iat: "invalid" }, "iat_invalid"]
  ] as const) {
    const invalid = await setup(claims)
    await expect(invalid.auth.callback("session", invalid.callback)).rejects.toMatchObject({ code: "identity", detail })
  }
})

it("returns verified AFK consent and rejects invalid claim types", async () => {
  const valid = await setup({ afk: true })
  expect((await valid.auth.callback("session", valid.callback)).afk).toBe(true)
  const invalid = await setup({ afk: "true" })
  await expect(invalid.auth.callback("session", invalid.callback)).rejects.toMatchObject({ detail: "afk" })
})

it("rejects duplicate state, mismatched callback issuer and missing code before transport", async () => {
  for (const suffix of ["&state=duplicate", "&iss=https://invalid.example", "&code=duplicate"]) {
    const { auth, callback, fetch } = await setup()
    await expect(auth.callback("session", callback + suffix)).rejects.toBeInstanceOf(AuthError)
    expect(fetch).not.toHaveBeenCalled()
  }
})

it.each([
  [{ nonce: "wrong" }, "nonce"], [{ iss: "https://invalid.example" }, "iss"], [{ aud: "wrong" }, "aud"],
  [{ aud: [clientId] }, "aud_array"], [{ exp: 1 }, "JWTExpired"], [{ mode: "live" }, "mode"],
  [{ sub: "short" }, "sub"], [{ signature: false }, "JWSSignatureVerificationFailed"]
] as const)("rejects invalid identity %j", async (change, detail) => {
  const { auth, callback } = await setup(change, "signature" in change)
  await expect(auth.callback("session", callback)).rejects.toMatchObject({ code: "identity", detail })
})

it("reports safe exchange and key diagnostics", async () => {
  const denied = await setup()
  denied.fetch.mockResolvedValueOnce(Response.json({ error: "invalid_grant", error_description: clientSecret }, { status: 400 }))
  await expect(denied.auth.callback("session", denied.callback)).rejects.toMatchObject({
    code: "exchange", detail: "http_400.invalid_grant"
  })
  const malformed = await setup()
  malformed.fetch.mockResolvedValueOnce(new Response(clientSecret, { status: 503 }))
  await expect(malformed.auth.callback("session", malformed.callback)).rejects.toMatchObject({
    code: "exchange", detail: "http_503.invalid_response"
  })
  const missing = await setup()
  missing.fetch.mockImplementationOnce(missing.fetch.getMockImplementation()!)
    .mockResolvedValueOnce(Response.json({ keys: [] }))
  await expect(missing.auth.callback("session", missing.callback)).rejects.toMatchObject({
    code: "identity", detail: "JWKSNoMatchingKey"
  })
})

it("rejects wrong sessions, wrong state, redirects and expired transactions before exchange", async () => {
  const { auth, callback, fetch, sessions } = await setup()
  await expect(auth.callback("other", callback)).rejects.toMatchObject({ code: "session" })
  await expect(auth.callback("session", callback + "x")).rejects.toMatchObject({ code: "state", detail: "mismatch" })
  await auth.authorize("session")
  await expect(auth.callback("session", callback.replace("callback", "other"))).rejects.toMatchObject({ code: "state" })
  await auth.authorize("session")
  sessions.get("session")!.expiresAt = Date.now()
  await expect(auth.callback("session", callback)).rejects.toMatchObject({ code: "session" })
  expect(fetch).not.toHaveBeenCalled()
})

it("hides provider errors and consumes cancelled flows", async () => {
  const { auth, callback, fetch } = await setup()
  await expect(auth.callback("session", callback + "&error=access_denied")).rejects.toMatchObject({ code: "provider", detail: "access_denied" })
  expect(fetch).not.toHaveBeenCalled()
  const denied = await setup()
  denied.fetch.mockResolvedValueOnce(Response.json({ error: clientSecret }, { status: 400 }))
  const error = await denied.auth.callback("session", denied.callback).catch(error => error)
  expect(error).toBeInstanceOf(AuthError)
  expect(error.detail).toBe("http_400.unknown")
  expect(String(error) + JSON.stringify(error) + error.stack).not.toContain(clientSecret)
  const cancelled = await setup()
  const controller = new AbortController()
  cancelled.fetch.mockImplementationOnce(async (_, init) => {
    controller.abort(clientSecret)
    init!.signal!.throwIfAborted()
    throw new Error()
  })
  await expect(cancelled.auth.callback("session", cancelled.callback, controller.signal)).rejects.toBeInstanceOf(AbortError)
  await expect(cancelled.auth.callback("session", cancelled.callback)).rejects.toMatchObject({ code: "session" })
})
