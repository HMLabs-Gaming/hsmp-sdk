---
title: "Data API"
description: "Read market prices, item metadata, server status and news."
sidebar:
  order: 3
---

# Data API

Create `new HugoSMP({ apiKey, mode: "test" })` with a read key. The optional mode checks the key prefix. See [configuration](./secrets.md) for transport options. Each method returns a promise except the async iterator.

## Market

| Method                            | Parameters                        | Result                                                       |
| --------------------------------- | --------------------------------- | ------------------------------------------------------------ |
| `market.listItems(options?)`      | `after`, `limit`, `signal`        | `ItemPage` with `updated_at`, `items`, `next`                |
| `market.items(options?)`          | Same as listItems                 | Async iterator of individual items                           |
| `market.getItem(id, options?)`    | Item ID, optional signal          | `Item`                                                       |
| `market.getHistory(id, options?)` | ID, `days`, `signal`              | `History` with daily `day`, `price`, `sold`                  |
| `market.getLive(options?)`        | Optional `item` filter and signal | `Live` with timestamped offers, sales, orders and deliveries |
| `market.getSummary(options?)`     | Optional signal                   | `Summary` with `sales_24h`, `delivered_24h`, `updated_at`    |

IDs contain 1–200 lowercase letters, digits or hyphens. Use `elytra` without the Minecraft namespace. History covers completed days, from 1 to 90, default 30. Prices are in-game dollars. On an item, `price_day`, `price_7d`, `sold`, `lowest_offer` and `highest_order` may be null. `price_period` is 1, 7 or 30 and `spark` holds up to seven points. Daily prices, sales counts and summary counters can also be null.

## Catalog, server and news

| Method                        | Options          | Result                                                        |
| ----------------------------- | ---------------- | ------------------------------------------------------------- |
| `catalog.listItems(options?)` | `lang`, `signal` | `Catalog.items` with ID, name, group and image URL            |
| `server.getStatus(options?)`  | `signal`         | `Server` with `online`, `players`, `updated_at`               |
| `news.list(options?)`         | `lang`, `signal` | `News` with up to 20 titles, dates and URLs plus `updated_at` |

The default language is `en`. The exported `components["schemas"]["Language"]` union lists supported codes.

## Pagination

The default page size is 100. Choose 1–500. Pass the previous `next` as `after` until it is null. The iterator follows cursors automatically and rejects repeated cursors. Breaking out stops further requests.

```ts
import type { HugoSMP } from "@hmlabs-gaming/hsmp-sdk";

export async function collectPrices(sdk: HugoSMP, signal: AbortSignal) {
  const prices = new Map<string, number>();
  for await (const item of sdk.market.items({ limit: 50, signal })) {
    prices.set(item.id, item.price);
  }
  return prices;
}
```

Use [rate-limit metadata](./errors.md) to pace larger reads.
