import type { components } from "./data.js"
import { limits, type HugoOptions, type RequestOptions } from "./client.js"
import { AbortError, HugoError, HttpError, httpError, NetworkError, ResponseError, TimeoutError, type RateLimit } from "./errors.js"

type S = components["schemas"]
export interface ServiceOptions extends HugoOptions {
  mode: "test" | "live"
}
export type PageOptions = RequestOptions & { after?: string; limit?: number }
const sub = /^[\w-]{43}$/
const order = /^[\w.-]{1,64}$/
const pot = /^[\w-][\w.-]{0,63}$/

function check(value: string, pattern: RegExp) {
  if (typeof value !== "string" || !pattern.test(value)) throw new HugoError("Invalid identifier")
  return value
}

function amount(value: number, minimum = 1000) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new HugoError("Invalid amount")
}

function shares(values: readonly unknown[]) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 400) throw new HugoError("Invalid shares")
}

function range(value: number | undefined, min: number, max: number) {
  if (value !== undefined && (!Number.isInteger(value) || value < min || value > max))
    throw new HugoError("Invalid payment range")
}

class Service {
  #options: ServiceOptions
  #rate?: RateLimit
  constructor(options: ServiceOptions) {
    if (typeof window !== "undefined" || typeof process === "undefined" || !process.versions?.node ||
        !["test", "live"].includes(options.mode) || !options.apiKey?.startsWith("hsmp_" + options.mode + "_") ||
        !/^[!-~]+$/.test(options.apiKey)) throw new HugoError("Invalid server configuration or key mode")
    this.#options = { ...options }
    const timeout = options.timeoutMs ?? 10000
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) throw new HugoError("Invalid timeout")
  }

  get rateLimit() { return this.#rate }

  protected payment(id: string) {
    return check(id, new RegExp("^p_" + this.#options.mode + "_[A-Za-z0-9_-]{22}$"))
  }

  protected async request<T>(path: string, fields: string, options?: RequestOptions, body?: object): Promise<T> {
    const timeout = AbortSignal.timeout(this.#options.timeoutMs ?? 10000)
    const signal = options?.signal ? AbortSignal.any([timeout, options.signal]) : timeout
    try {
      signal.throwIfAborted()
      const fetcher = this.#options.fetch ?? globalThis.fetch
      const response = await fetcher("https://api.hugosmp.net/v1/" + path, {
        method: body ? "POST" : "GET", signal, cache: "no-store", redirect: "error",
        headers: { Authorization: "Bearer " + this.#options.apiKey, Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body && JSON.stringify(body)
      })
      const rate = this.#rate = limits(response.headers)
      if (response.status !== 200) throw await httpError(response, rate)
      const result = await response.json()
      signal.throwIfAborted()
      if (!result || typeof result !== "object" || !fields.split(" ").every(name => Object.hasOwn(result, name)))
        throw new ResponseError("Invalid service response")
      const prefix = "p_" + this.#options.mode + "_"
      const parts = path.split("/")
      if (path === "balance" && ![result.balance, result.held].every(n => Number.isSafeInteger(n) && n >= 0))
        throw new ResponseError("Invalid balance")
      if (fields === paymentFields && (!["waiting", "held", "reported", "settled", "refunded", "expired", "cancelled"].includes(result.state) ||
          !Number.isSafeInteger(result.amount) || result.amount < 0 || !Array.isArray(result.got) ||
          typeof result.url !== "string" || typeof result.payer !== "string" || !sub.test(result.payer)))
        throw new ResponseError("Invalid payment")
      if (fields === potFields && (!Array.isArray(result.payments) || !Array.isArray(result.got) ||
          !Number.isSafeInteger(result.to_share) || result.to_share < 0 ||
          !result.payments.every((p: S["Payment"]) => typeof p?.id === "string" && p.id.startsWith(prefix))))
        throw new ResponseError("Invalid pot")
      if (fields.startsWith("id ") && (typeof result.id !== "string" || !result.id.startsWith(prefix) ||
          !/^p_(test|live)_[\w-]{22}$/.test(result.id))) throw new ResponseError("Invalid payment ID")
      if (parts[0] === "payments" && parts[1] && result.id !== parts[1]) throw new ResponseError("Payment mismatch")
      if (parts[0] === "pots" && result.pot !== parts[1]) throw new ResponseError("Pot mismatch")
      if (path.startsWith("payments?order=") && result.order !== path.split("=")[1]) throw new ResponseError("Order mismatch")
      if (body && "order" in body && body.order !== result.order) throw new ResponseError("Order mismatch")
      if (path === "afk/tickets" && (typeof result.ticket !== "string" || !/^[a-z2-7]{16}$/.test(result.ticket)))
        throw new ResponseError("Invalid ticket")
      return result
    } catch (error) {
      if (options?.signal?.aborted) throw new AbortError("Request cancelled")
      if (timeout.aborted) throw new TimeoutError("Request timed out")
      if (error instanceof HttpError || error instanceof ResponseError) throw error
      if (error instanceof SyntaxError) throw new ResponseError("Invalid JSON")
      throw new NetworkError("Request failed")
    }
  }

  private async page<T>(route: "events" | "connections", options: PageOptions): Promise<T> {
    const pattern = route === "events" ? /^[\w-]{32}$/ : sub
    const params = new URLSearchParams()
    if (options.after !== undefined) params.set("after", check(options.after, pattern))
    if (options.limit !== undefined) {
      if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 500) throw new HugoError("Invalid limit")
      params.set("limit", String(options.limit))
    }
    const result = await this.request<Record<string, unknown>>(route + (params.size ? "?" + params : ""), route + " next", options)
    if (!Array.isArray(result[route]) || (result.next !== null && (typeof result.next !== "string" || !pattern.test(result.next))))
      throw new ResponseError("Invalid page")
    if (!result[route].every(row => row && (route === "events"
      ? typeof row.id === "string" && typeof row.kind === "string" && typeof row.about === "string" && typeof row.at === "string"
      : typeof row.sub === "string" && sub.test(row.sub) && typeof row.afk === "boolean" &&
        typeof row.name === "string" && typeof row.uuid === "string" && typeof row.connected_at === "string" &&
        ["java", "bedrock"].includes(row.edition)))) throw new ResponseError("Invalid page entry")
    return result as T
  }

  listEvents(options: PageOptions = {}) { return this.page<S["EventPage"]>("events", options) }
  listConnections(options: PageOptions = {}) { return this.page<S["ConnectionPage"]>("connections", options) }
}

export class HugoConnections extends Service {}

const paymentFields = "id to state order pot title amount back used fee tax share payer got created_at due_at ended_at url"
const potFields = "pot state total fee paid_out to_share got due_at payments"

export class HugoPay extends Service {
  getBalance(options?: RequestOptions) {
    return this.request<S["Balance"]>("balance", "balance held", options)
  }
  findPayment(number: string, options?: RequestOptions) {
    return this.request<S["Payment"]>("payments?order=" + check(number, order), paymentFields, options)
  }
  getPayment(id: string, options?: RequestOptions) {
    return this.request<S["Payment"]>("payments/" + this.payment(id), paymentFields, options)
  }
  createPayment(data: S["NewPayment"], options?: RequestOptions) {
    check(data.order, order)
    check(data.payer, sub)
    amount(data.amount)
    range(data.fee, 400, 1000)
    range(data.hold_hours, data.to === "open" || data.to === "site" ? 1 : 48, data.to === "open" ? 2160 : 720)
    if (typeof data.title !== "string" || !data.title.trim() || data.title.trim() !== data.title ||
        [...data.title].length > 60 || !/^[\p{L}0-9 .,:!?'()+\-/&]+$/u.test(data.title))
      throw new HugoError("Invalid payment title")
    if (data.to === "open") check(data.pot!, pot)
    else {
      if (data.pot !== undefined) throw new HugoError("Unexpected pot")
      if (data.to !== "site") check(data.to, sub)
      else if (data.fee !== undefined) throw new HugoError("Unexpected fee")
    }
    return this.request<S["Payment"]>("payments", paymentFields, options, data)
  }
  settlePayment(id: string, data: S["Settle"] = {}, options?: RequestOptions) {
    if (data.back !== undefined) amount(data.back, 0)
    return this.request<S["Payment"]>("payments/" + this.payment(id) + "/settle", paymentFields, options, data)
  }
  refundPayment(id: string, options?: RequestOptions) {
    return this.request<S["Payment"]>("payments/" + this.payment(id) + "/refund", paymentFields, options, {})
  }
  getPot(name: string, options?: RequestOptions) {
    return this.request<S["Pot"]>("pots/" + check(name, pot), potFields, options)
  }
  settlePot(name: string, data: S["Spread"], options?: RequestOptions) {
    shares(data.to)
    if (data.back !== undefined) shares(data.back)
    for (const share of data.to) {
      check(share.sub, sub)
      amount(share.amount, 1)
    }
    for (const share of data.back ?? []) {
      this.payment(share.payment)
      amount(share.amount, 1)
    }
    return this.request<S["Pot"]>("pots/" + check(name, pot) + "/settle", potFields, options, data)
  }
  refundPot(name: string, options?: RequestOptions) {
    return this.request<S["Pot"]>("pots/" + check(name, pot) + "/refund", potFields, options, {})
  }
  payOutPot(name: string, data: S["NewPotPayout"], options?: RequestOptions) {
    check(data.order, order)
    shares(data.to)
    for (const share of data.to) {
      check(share.sub, sub)
      amount(share.amount, 1)
    }
    return this.request<S["PotPayout"]>("pots/" + check(name, pot) + "/payouts", "id order pot amount fee tax share to_share created_at", options, data)
  }
  createPayout(data: S["NewPayout"], options?: RequestOptions) {
    check(data.order, order)
    check(data.to, sub)
    amount(data.amount)
    return this.request<S["Payout"]>("payouts", "id order to amount created_at", options, data)
  }
}

export class HugoAFK extends Service {
  createTicket(player: string, options?: RequestOptions) {
    return this.request<S["AfkTicket"]>("afk/tickets", "ticket host name uuid expires_at", options, { sub: check(player, sub) })
  }
}
