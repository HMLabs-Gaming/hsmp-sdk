import { createServer } from "node:http"
import { randomBytes } from "node:crypto"
import { HugoAuth, AuthError, AbortError, TimeoutError } from "@hmlabs-gaming/hsmp-sdk"

const origin = "http://localhost:3000"
const redirectUri = origin + "/auth/callback"
const { HUGOSMP_TEST_CLIENT_ID: clientId, HUGOSMP_TEST_CLIENT_SECRET: clientSecret,
  HUGOSMP_TEST_REDIRECT_URI: configured } = process.env
if (!clientId || !clientSecret || (configured && configured !== redirectUri)) {
  console.error("Set the test client ID, secret and exact localhost callback.")
  process.exit(1)
}

const session = randomBytes(32).toString("base64url")
let transaction
let started = false
let finished = false
const auth = new HugoAuth({
  clientId, clientSecret, redirectUri, mode: "test",
  store: {
    async save(_, value) { transaction = value },
    async consume() {
      const current = transaction
      transaction = undefined
      return current
    }
  }
})

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  if (req.headers.host !== "localhost:3000" || req.method !== "GET") return res.writeHead(403).end()
  if (req.url === "/auth/start" && !started) {
    started = true
    const url = await auth.authorize(session)
    res.setHeader("Set-Cookie", "hsmp_check=" + session + "; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=300")
    return res.writeHead(303, { Location: url.href }).end()
  }
  if (req.url === "/auth/done" && finished) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" })
    res.end("HugoAuth check complete. See the terminal for the result.")
    server.close()
    return
  }
  if (req.url.split("?")[0] !== "/auth/callback" || finished) return res.writeHead(404).end()
  finished = true
  const cookie = req.headers.cookie?.split(/;\s*/).includes("hsmp_check=" + session)
  let result = "session.missing_cookie"
  if (cookie) {
    try {
      await auth.callback(session, origin + req.url)
      result = "verified"
    } catch (error) {
      result = error instanceof AuthError ? [error.code, error.detail].filter(Boolean).join(".") :
        error instanceof TimeoutError ? "timeout" : error instanceof AbortError ? "abort" : "unexpected"
    }
  }
  console.log("[HugoAuth] " + result)
  res.setHeader("Set-Cookie", "hsmp_check=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0")
  res.writeHead(303, { Location: "/auth/done" }).end()
  setTimeout(() => { server.close(); server.closeAllConnections() }, 5000).unref()
})
server.on("error", () => { console.error("Unable to listen on localhost:3000"); process.exitCode = 1 })
server.listen(3000, "127.0.0.1", () => {
  console.log("Open http://localhost:3000/auth/start in your browser to begin the test.")
  setTimeout(() => { server.close(); server.closeAllConnections() }, 300000).unref()
})
