import { expect, it, vi } from "vitest"
import {
  HugoSMP, HttpError, RateLimitError, NetworkError, AbortError, TimeoutError, ResponseError
} from "../src/index.js"

const apiKey = "fixture-secret"
const updated_at = "2026-01-01T10:00:00Z"
const item = {
  id: "elytra", price: 2500, price_day: null, price_7d: null, price_period: 7,
  sold: null, spark: [], lowest_offer: null, highest_order: null
}

function mock(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => responses.shift()!)
  return { hugo: new HugoSMP({ apiKey, fetch }), fetch }
}

it("uses the documented GET routes and server headers", async () => {
  const fixtures = [
    item, { id: item.id, days: [{ day: "2025-12-31", price: null, sold: null }] },
    { updated_at, entries: [] }, { updated_at, sales_24h: null, delivered_24h: 2 },
    { items: [] }, { updated_at, online: true, players: 12 }, { updated_at, items: [] }
  ]
  const { hugo, fetch } = mock(...fixtures.map(value => Response.json(value)))
  const results = [
    await hugo.market.getItem("elytra"), await hugo.market.getHistory("elytra", { days: 7 }),
    await hugo.market.getLive({ item: "elytra" }), await hugo.market.getSummary(),
    await hugo.catalog.listItems({ lang: "de" }), await hugo.server.getStatus(),
    await hugo.news.list({ lang: "en" })
  ]
  expect(results).toEqual(fixtures)
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "market/items/elytra", "market/items/elytra/history?days=7", "market/live?item=elytra",
    "market/summary", "catalog/items?lang=de", "server", "news?lang=en"
  ].map(path => "https://api.hugosmp.net/v1/" + path))
  for (const [, init] of fetch.mock.calls) {
    expect(init).toMatchObject({ method: "GET", redirect: "error", headers: {
      Authorization: "Bearer " + apiKey, Accept: "application/json"
    } })
    expect(init?.headers).not.toHaveProperty("If-None-Match")
  }
})

it("passes next as after, preserving limit and stopping at null", async () => {
  const { hugo, fetch } = mock(
    Response.json({ updated_at, items: [item], next: "elytra" }),
    Response.json({ updated_at, items: [], next: null })
  )
  const items = []
  for await (const entry of hugo.market.items({ limit: 1 })) items.push(entry)
  expect(items).toEqual([item])
  expect(fetch.mock.calls.map(([url]) => String(url).split("?")[1])).toEqual(["limit=1", "after=elytra&limit=1"])
})

it("rejects repeated cursors and invalid inputs", async () => {
  const { hugo, fetch } = mock(Response.json({ updated_at, items: [], next: "elytra" }))
  await expect(hugo.market.items({ after: "elytra" }).next()).rejects.toThrow("Repeated cursor")
  await expect(hugo.market.getItem("minecraft:elytra")).rejects.toThrow()
  await expect(hugo.market.getHistory("elytra", { days: 91 })).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([401, 403, 429, 503])("handles HTTP %i with safe metadata", async status => {
  const response = () => Response.json({ error: { message: apiKey } }, {
    status, headers: { "Retry-After": "0", "RateLimit-Remaining": "0", "RateLimit-Reset": "30" }
  })
  const { hugo, fetch } = mock(response(), response())
  const error = await hugo.server.getStatus().catch(error => error)
  expect(error).toBeInstanceOf(status === 429 ? RateLimitError : HttpError)
  expect(error).toMatchObject({ status, rateLimit: { remaining: 0, resetSeconds: 30, retryAfterMs: 0 } })
  expect(String(error) + JSON.stringify(error) + error.stack).not.toContain(apiKey)
  expect(fetch).toHaveBeenCalledTimes(status === 503 ? 2 : 1)
})

it("retries a short 503 and exposes rate limits on success", async () => {
  const { hugo } = mock(new Response(null, { status: 503, headers: { "Retry-After": "0" } }),
    Response.json(item, { headers: { "RateLimit-Limit": "120" } }))
  expect(await hugo.market.getItem("elytra")).toEqual(item)
  expect(hugo.rateLimit?.limit).toBe(120)
})

it("rejects 304, invalid JSON and unexpected shapes", async () => {
  const { hugo } = mock(new Response(null, { status: 304 }), new Response("broken"), Response.json({}))
  for (let i = 0; i < 3; i++) await expect(hugo.news.list()).rejects.toBeInstanceOf(ResponseError)
})

it("distinguishes timeout, cancellation and transport errors without leaking reasons", async () => {
  const hugo = new HugoSMP({ apiKey, timeoutMs: 10, fetch: async (_, init) => {
    await new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(new Error(apiKey))))
    throw new Error(apiKey)
  } })
  await expect(hugo.server.getStatus()).rejects.toBeInstanceOf(TimeoutError)
  const controller = new AbortController()
  const pending = hugo.server.getStatus({ signal: controller.signal })
  controller.abort(apiKey)
  await expect(pending).rejects.toBeInstanceOf(AbortError)
  const broken = new HugoSMP({ apiKey, fetch: async () => { throw new Error(apiKey) } })
  await expect(broken.server.getStatus()).rejects.toBeInstanceOf(NetworkError)
  expect(JSON.stringify(hugo)).not.toContain(apiKey)
})

it("cancels during retry delay", async () => {
  const { hugo, fetch } = mock(new Response(null, { status: 503, headers: { "Retry-After": "1" } }))
  const controller = new AbortController()
  const pending = hugo.server.getStatus({ signal: controller.signal })
  await vi.waitFor(() => expect(hugo.rateLimit?.retryAfterMs).toBe(1000))
  controller.abort()
  await expect(pending).rejects.toBeInstanceOf(AbortError)
  expect(fetch).toHaveBeenCalledTimes(1)
})
