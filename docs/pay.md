---
title: "HugoPay"
description: "Manage in-game payments, pots, payouts and recovery from uncertain writes."
sidebar:
  order: 8
---

# HugoPay

Create `new HugoPay({ mode: "test", apiKey: payKey })` with a pay key. All amounts are whole in-game dollars. Use site-specific player subjects, never player names. Each method accepts optional trailing `RequestOptions` with a signal. Responses are promises. See [connections and events](./connections.md) for inherited methods.

## Methods

| Method                     | Input                   | Result                                        |
| -------------------------- | ----------------------- | --------------------------------------------- |
| `getBalance()`             | None                    | `Balance` with available `balance` and `held` |
| `createPayment(data)`      | `NewPayment`            | `Payment`                                     |
| `findPayment(order)`       | Site order number       | `Payment`                                     |
| `getPayment(id)`           | Payment ID              | `Payment`                                     |
| `settlePayment(id, data?)` | ID, optional `{ back }` | Updated `Payment`                             |
| `refundPayment(id)`        | ID                      | Updated `Payment`                             |
| `getPot(name)`             | Pot name                | `Pot`                                         |
| `payOutPot(name, data)`    | `NewPotPayout`          | `PotPayout`                                   |
| `settlePot(name, data)`    | `Spread`                | Updated `Pot`                                 |
| `refundPot(name)`          | Pot name                | Updated `Pot`                                 |
| `createPayout(data)`       | `NewPayout`             | `Payout`                                      |

## Payment input

- `order` is a stable 1–64 character identifier using letters, digits, dots, underscores or hyphens. Persist it before sending.
- `payer` is the connected player's subject. `amount` is at least 1,000. `title` is a player-facing description of 1–60 characters.
- `return_url` must be registered. Use HTTPS without a port, username or IP address. Test mode also permits HTTP localhost.
- `to` is a recipient subject, `site` for your own offer, or `open` for a pot. Supply `pot` only for `open`. The name uses the order character set and cannot start with a dot.
- Optional `fee` is 400–1000 basis points for player or open payments. Omit it for site payments. Optional `hold_hours` is 48–720 for a player, 1–720 for the site or 1–2160 for a pot.

A payment includes its ID, order, state, amounts, parties, timestamps and payment window URL. Test IDs start with `p_test_`, live IDs with `p_live_`. States include waiting, held, reported, settled, refunded, expired and cancelled. A payment may already be held when created. Confirm the current state on the server. The return redirect alone proves nothing.

## Pots and payouts

A pot reports the total, outstanding amount `to_share`, prior payouts, recipients, deadline and payments. `payOutPot` uses `{ order, to: [{ sub, amount }] }` for a partial distribution. `settlePot` uses `{ to, back? }` to distribute the remainder. Each optional return has `payment` and `amount`. Each list contains 1–400 positive shares. A direct payout uses `{ order, to: sub, amount }` with a minimum of 1,000. Payouts take effect immediately.

## Recovery

```ts
import type { HugoPay } from "@hmlabs-gaming/hsmp-sdk";

export async function checkOrder(pay: HugoPay, order: string) {
  const payment = await pay.findPayment(order);
  return { id: payment.id, state: payment.state, amount: payment.amount };
}
```

The SDK sends writes once. If a response is lost, check the payment by order, inspect the pot, or reconcile events against your records. For creation and payout retries reuse the exact original payload and order. Never invent a replacement order for an uncertain operation. Check current state before repeating settlement or refund. Deduplicate fulfillment independently of the provider. See [errors](./errors.md).
