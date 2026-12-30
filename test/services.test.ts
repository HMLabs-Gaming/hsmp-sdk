import { expect, it, vi } from "vitest"
import { HugoConnections, HugoPay, HugoAFK, RateLimitError, NetworkError, ResponseError } from "../src/index.js"

const sub = "a".repeat(43)
const id = "p_test_" + "b".repeat(22)
const order = "order-1"
const options = { mode: "test" as const, apiKey: "hsmp_test_fixture" }
const payment = { id, order, payer: sub, to: "site", amount: 1000, state: "held", url: "https://example.org",
  title: "Test", pot: null, back: 0, used: 0, fee: 0, tax: 0, share: 0, got: [],
  created_at: "2026-01-01T00:00:00Z", due_at: null, ended_at: null }
const pot = { pot: "project", state: "held", payments: [], to_share: 1000, total: 1000,
  fee: 400, paid_out: 0, got: [], due_at: null }

it("maps every payment operation to the documented route and sends each request once", async () => {
  const fixtures = [payment, payment, payment, payment, payment, pot, pot, pot,
    { ...pot, id, order, amount: 1000, share: 0, tax: 0, created_at: payment.created_at },
    { id, order, amount: 1000, to: sub, created_at: payment.created_at }, { balance: 1000, held: 0 }]
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(fixtures.shift()))
  const pay = new HugoPay({ ...options, fetch })
  const data = { order, payer: sub, amount: 1000, to: "site", title: "Test", return_url: "http://localhost" }
  await pay.createPayment(data)
  await pay.findPayment(order)
  await pay.getPayment(id)
  await pay.settlePayment(id, { back: 10 })
  await pay.refundPayment(id)
  await pay.getPot("project")
  const to = [{ sub, amount: 1000 }]
  await pay.settlePot("project", { to })
  await pay.refundPot("project")
  await pay.payOutPot("project", { order, to })
  await pay.createPayout({ order, to: sub, amount: 1000 })
  await pay.getBalance()
  expect(fetch.mock.calls.map(([url, init]) => init!.method + " " + String(url).split("/v1/")[1])).toEqual([
    "POST payments", "GET payments?order=order-1", "GET payments/" + id,
    "POST payments/" + id + "/settle", "POST payments/" + id + "/refund", "GET pots/project",
    "POST pots/project/settle", "POST pots/project/refund", "POST pots/project/payouts",
    "POST payouts", "GET balance"
  ])
  expect(JSON.parse(String(fetch.mock.calls[0][1]!.body))).toEqual(data)
  expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer " + options.apiKey })
})

it("uses independent cursors and sends the AFK subject only in the POST body", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ connections: [], next: sub }))
    .mockResolvedValueOnce(Response.json({ events: [], next: null }))
    .mockResolvedValueOnce(Response.json({ ticket: "a".repeat(16), host: "example.org", name: "test", uuid: "fixture", expires_at: "2026-01-01" }))
  const connections = new HugoConnections({ ...options, fetch })
  expect((await connections.listConnections()).next).toBe(sub)
  const cursor = "x".repeat(32)
  await connections.listEvents({ after: cursor, limit: 20 })
  expect(String(fetch.mock.calls[1][0])).toBe("https://api.hugosmp.net/v1/events?after=" + cursor + "&limit=20")
  await new HugoAFK({ ...options, fetch }).createTicket(sub)
  expect(String(fetch.mock.calls[2][0])).toBe("https://api.hugosmp.net/v1/afk/tickets")
  expect(fetch.mock.calls[2][1]?.body).toBe(JSON.stringify({ sub }))
})

it("blocks cross-mode IDs and unsafe paths, never retries a failed write or exposes its error", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new Error(options.apiKey))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "30" } }))
    .mockResolvedValueOnce(Response.json({}))
  const pay = new HugoPay({ ...options, fetch })
  expect(() => new HugoPay({ ...options, mode: "live" })).toThrow()
  expect(() => pay.getPayment(id.replace("test", "live"))).toThrow()
  expect(() => pay.getPot("../balance")).toThrow()
  expect(() => pay.createPayout({ order, to: sub, amount: -1 })).toThrow()
  await expect(pay.refundPayment(id)).rejects.toBeInstanceOf(NetworkError)
  expect(fetch).toHaveBeenCalledTimes(1)
  await expect(pay.getBalance()).rejects.toBeInstanceOf(RateLimitError)
  expect(pay.rateLimit?.retryAfterMs).toBe(30000)
  await expect(pay.getBalance()).rejects.toBeInstanceOf(ResponseError)
})

it("preserves only known provider codes and the numeric remaining share", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "amounts", to_share: 123, message: options.apiKey } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ error: { code: options.apiKey } }, { status: 400 }))
  const pay = new HugoPay({ ...options, fetch })
  const error = await pay.getPot("project").catch(error => error)
  expect(error).toMatchObject({ status: 409, code: "amounts", toShare: 123 })
  expect(JSON.stringify(error)).not.toContain(options.apiKey)
  await expect(pay.getBalance()).rejects.toMatchObject({ status: 400, code: undefined })
})

it("rejects mismatched payment IDs, malformed pages and invalid tickets", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ ...payment, id: id.replace("test", "live") }))
    .mockResolvedValueOnce(Response.json({ events: [null], next: null }))
    .mockResolvedValueOnce(Response.json({ ticket: "bad", name: "fixture", uuid: "fixture", host: "fixture", expires_at: "fixture" }))
  const pay = new HugoPay({ ...options, fetch })
  await expect(pay.getPayment(id)).rejects.toBeInstanceOf(ResponseError)
  await expect(pay.listEvents()).rejects.toBeInstanceOf(ResponseError)
  await expect(new HugoAFK({ ...options, fetch }).createTicket(sub)).rejects.toBeInstanceOf(ResponseError)
})

it("rejects invalid payment parameters before dispatch", () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const pay = new HugoPay({ ...options, fetch })
  const data = { order, payer: sub, amount: 1000, title: "Test", return_url: "http://localhost" }
  expect(() => pay.createPayment({ ...data, to: "open" })).toThrow()
  expect(() => pay.createPayment({ ...data, to: "site", fee: 400 })).toThrow()
  expect(() => pay.createPayment({ ...data, to: sub, hold_hours: 47 })).toThrow()
  expect(() => pay.settlePot("project", { to: [] })).toThrow()
  expect(() => pay.payOutPot("project", { order, to: [{ sub, amount: 0 }] })).toThrow()
  expect(fetch).not.toHaveBeenCalled()
})
