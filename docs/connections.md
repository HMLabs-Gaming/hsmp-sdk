---
title: "Connections and events"
description: "Read linked accounts and process events using durable cursors."
sidebar:
  order: 7
---

# Connections and events

Use `HugoConnections` with a read key. `HugoPay` and `HugoAFK` expose the same methods with their own keys.

## Methods

| Method                      | Result                                         |
| --------------------------- | ---------------------------------------------- |
| `listConnections(options?)` | `ConnectionPage` with `connections` and `next` |
| `listEvents(options?)`      | `EventPage` with `events` and `next`           |

Both accept `PageOptions` with optional `after`, `limit` and `signal`. The default limit is 100 and the maximum is 500. A connection cursor is a 43-character subject. An event cursor is a 32-character token. Keep them separate. Use the returned `next` verbatim. Null marks the end of the available pages.

A connection contains `sub`, `name`, `uuid`, `edition`, `connected_at` and `afk`. An event contains `id`, `kind`, `about` and `at`. The subject or payment ID in `about` depends on the event kind. The available kinds cover payment changes, completed payouts, removed connections and AFK consent changes.

## Poll safely

```ts
import type { HugoConnections, components } from "@hmlabs-gaming/hsmp-sdk";

type Event = components["schemas"]["EventPage"]["events"][number];
export async function poll(
  client: HugoConnections,
  after: string | undefined,
  applyOnce: (event: Event) => Promise<void>,
) {
  const page = await client.listEvents({ after, limit: 100 });
  for (const event of page.events) await applyOnce(event);
  return page.next ?? after;
}
```

Use a durable unique constraint on event IDs and commit the effect and deduplication record together. Save the cursor only after every event has been handled. If the last page has no next cursor, retain the previous checkpoint and deduplicate on subsequent polls. Verify payments by ID before fulfillment. HugoSMP documents polling rather than a webhook receiver.
