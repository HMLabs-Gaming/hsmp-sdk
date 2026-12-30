import { setTimeout as delay } from "node:timers/promises"
import type { paths, components } from "./data.js"
import {
  HugoError, httpError, TimeoutError, AbortError,
  NetworkError, ResponseError, type RateLimit
} from "./errors.js"

export interface HugoOptions {
  apiKey: string
  mode?: "test" | "live"
  timeoutMs?: number
  fetch?: typeof fetch
}

export interface RequestOptions {
  signal?: AbortSignal
}

type Path = Extract<keyof paths, `/v1/market/${string}` | "/v1/catalog/items" | "/v1/news" | "/v1/server">
type Query<P extends Path> = RequestOptions & (paths[P]["get"]["parameters"]["query"] extends undefined
  ? unknown : paths[P]["get"]["parameters"]["query"])
type Data<P extends Path> = paths[P]["get"]["responses"][200]["content"]["application/json"]
type Item = components["schemas"]["Item"]
type ListOptions = Query<"/v1/market/items">

function itemId(id: string) {
  if (!/^[a-z0-9-]{1,200}$/.test(id)) throw new HugoError("Invalid item ID")
  return id
}

export function limits(headers: Headers): RateLimit {
  function number(name: string) {
    const value = headers.get(name)
    if (value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value)
  }
  const retry = headers.get("Retry-After")
  const seconds = number("Retry-After")
  const date = retry ? Date.parse(retry) : NaN
  return {
    limit: number("RateLimit-Limit"),
    remaining: number("RateLimit-Remaining"),
    resetSeconds: number("RateLimit-Reset"),
    retryAfterMs: seconds !== undefined ? seconds * 1000 :
      Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined
  }
}

function validItem(item: Item) {
  return typeof item?.id === "string" && price(item.price) &&
    Array.isArray(item.spark) && item.spark.every(price) && [1, 7, 30].includes(item.price_period) &&
    (item.price_day === null || typeof item.price_day === "string") &&
    [item.price_7d, item.lowest_offer, item.highest_order].every(n => n === null || price(n)) &&
    count(item.sold)
}

function price(n: unknown) { return typeof n === "number" && Number.isFinite(n) && n >= 0 }
function count(n: unknown) { return n === null || price(n) && Number.isInteger(n) }

function valid(path: Path, data: any): boolean {
  if (!data || typeof data !== "object") return false
  switch (path) {
    case "/v1/market/items/{id}": return validItem(data)
    case "/v1/market/items/{id}/history": return typeof data.id === "string" && Array.isArray(data.days) &&
      data.days.every((row: components["schemas"]["History"]["days"][number]) =>
        typeof row?.day === "string" && (row.price === null || price(row.price)) && count(row.sold))
    case "/v1/catalog/items": return Array.isArray(data.items) && data.items.every(
      (row: components["schemas"]["Catalog"]["items"][number]) => typeof row?.id === "string" &&
        typeof row.name === "string" && typeof row.image === "string" && typeof row.group === "string")
  }
  if (typeof data.updated_at !== "string") return false
  switch (path) {
    case "/v1/market/items":
      return Array.isArray(data.items) && data.items.every(validItem) &&
        (data.next === null || typeof data.next === "string" && /^[a-z0-9-]{1,200}$/.test(data.next))
    case "/v1/market/live": return Array.isArray(data.entries) && data.entries.every(
      (row: components["schemas"]["Live"]["entries"][number]) => typeof row?.id === "string" &&
        typeof row.item === "string" && typeof row.at === "string" && price(row.price) &&
        Number.isInteger(row.count) && row.count > 0 && ["offer", "sale", "order", "delivery"].includes(row.kind))
    case "/v1/market/summary": return count(data.sales_24h) && count(data.delivered_24h)
    case "/v1/server": return typeof data.online === "boolean" && Number.isInteger(data.players) && data.players >= 0
    case "/v1/news": return Array.isArray(data.items) && data.items.every(
      (row: components["schemas"]["News"]["items"][number]) => typeof row?.title === "string" &&
        typeof row.day === "string" && typeof row.url === "string")
  }
}

export class HugoSMP {
  #key: string
  #timeout: number
  #fetch: typeof fetch
  #rateLimit?: RateLimit

  constructor(options: HugoOptions) {
    if (typeof window !== "undefined" || typeof process === "undefined" || !process.versions?.node)
      throw new HugoError("HugoSMP requires a Node.js server")
    if (typeof options.apiKey !== "string" || !/^[!-~]+$/.test(options.apiKey) ||
        (options.mode !== undefined && (!["test", "live"].includes(options.mode) ||
          !options.apiKey.startsWith("hsmp_" + options.mode + "_"))))
      throw new HugoError("Invalid API key")
    this.#key = options.apiKey
    this.#fetch = options.fetch ?? globalThis.fetch
    this.#timeout = options.timeoutMs ?? 10_000
    if (!Number.isInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 2147483647)
      throw new HugoError("Invalid timeout")
  }

  get rateLimit() {
    return this.#rateLimit
  }

  readonly market = {
    listItems: ({ after, limit, signal }: ListOptions = {}) =>
      this.#get("/v1/market/items", { after, limit, signal }),
    getItem: async (id: string, options: RequestOptions = {}) =>
      this.#get("/v1/market/items/{id}", { signal: options.signal }, itemId(id)),
    getHistory: async (id: string, { days, signal }: Query<"/v1/market/items/{id}/history"> = {}) =>
      this.#get("/v1/market/items/{id}/history", { days, signal }, itemId(id)),
    getLive: ({ item, signal }: Query<"/v1/market/live"> = {}) =>
      this.#get("/v1/market/live", { item, signal }),
    getSummary: ({ signal }: RequestOptions = {}) => this.#get("/v1/market/summary", { signal }),
    items: (options: ListOptions = {}) => this.#items(options)
  }

  readonly catalog = {
    listItems: ({ lang, signal }: Query<"/v1/catalog/items"> = {}) =>
      this.#get("/v1/catalog/items", { lang, signal })
  }

  readonly server = {
    getStatus: ({ signal }: RequestOptions = {}) => this.#get("/v1/server", { signal })
  }

  readonly news = {
    list: ({ lang, signal }: Query<"/v1/news"> = {}) => this.#get("/v1/news", { lang, signal })
  }

  async *#items(options: ListOptions) {
    let after = options.after
    const seen = new Set<string>(after ? [after] : [])
    do {
      const page = await this.market.listItems({ ...options, after })
      yield* page.items
      if (page.next === null) return
      if (seen.has(page.next)) throw new ResponseError("Repeated cursor")
      after = page.next
      seen.add(after)
    } while (true)
  }

  async #get<P extends Path>(path: P, options: Query<P>, id?: string): Promise<Data<P>> {
    const url = new URL(id === undefined ? path : path.replace("{id}", id), "https://api.hugosmp.net")
    const { signal, ...params } = options
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue
      if (key === "after" || key === "item") itemId(String(value))
      if (key === "days" || key === "limit") {
        if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > (key === "days" ? 90 : 500))
          throw new HugoError("Invalid range")
      }
      url.searchParams.set(key, String(value))
    }
    const timeout = AbortSignal.timeout(this.#timeout)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      for (let attempt = 0; ; attempt++) {
        combined.throwIfAborted()
        const response = await this.#fetch(url, {
          method: "GET", signal: combined, redirect: "error", cache: "no-store",
          headers: { Authorization: `Bearer ${this.#key}`, Accept: "application/json" }
        })
        const rate = this.#rateLimit = limits(response.headers)
        if (response.status !== 200) {
          if (response.status === 304) throw new ResponseError("Unexpected 304 without a cached response")
          const wait = rate.retryAfterMs ?? 250
          if (response.status === 503 && attempt === 0 && wait <= 1000) {
            await response.body?.cancel()
            await delay(wait, undefined, { signal: combined })
            continue
          }
          throw await httpError(response, rate)
        }
        const data = await response.json()
        combined.throwIfAborted()
        if (!valid(path, data) || (id && data.id !== id)) throw new ResponseError("Invalid response shape")
        return data as Data<P>
      }
    } catch (error) {
      if (signal?.aborted) throw new AbortError("Request cancelled")
      if (timeout.aborted) throw new TimeoutError("Request timed out")
      if (error instanceof HugoError) throw error
      if (error instanceof SyntaxError) throw new ResponseError("Invalid JSON")
      throw new NetworkError("Request failed")
    }
  }
}
