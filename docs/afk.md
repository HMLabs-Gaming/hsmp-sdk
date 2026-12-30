---
title: "HugoAFK"
description: "Request a single-use ticket for a consenting Java player."
sidebar:
  order: 10
---

# HugoAFK

A ticket enables a real connection even in test mode. Use the [local tests](./testing.md) for development. Request the `openid afk` scope only with explicit consent. Verify the signed claims and current connection before requesting a ticket.

## Create a ticket

```ts
import type { HugoAFK, HugoClaims } from "@hmlabs-gaming/hsmp-sdk";

export async function ticketFor(
  client: HugoAFK,
  player: HugoClaims,
  signal: AbortSignal,
) {
  if (
    player.edition !== "java" ||
    player.afk !== true ||
    player.exp * 1000 <= Date.now()
  ) {
    throw new Error("Current Java player consent required");
  }
  const page = await client.listConnections({ signal });
  if (!page.connections.some((row) => row.sub === player.sub && row.afk)) {
    throw new Error("Confirm the player's connection before continuing");
  }
  return client.createTicket(player.sub, { signal });
}
```

This example checks only the first page and fails closed. For larger sites, follow the [connection cursor](./connections.md) to locate the matching subject.

Construct `new HugoAFK({ mode: "test", apiKey: afkKey })` with an AFK key for the same site and mode. `createTicket(sub, options?)` sends the 43-character subject and returns `AfkTicket` with `ticket`, `host`, `name`, `uuid` and `expires_at`. Only pass the ticket to the authorized server-side Minecraft client. Use it as the username for one connection to the returned host within 60 seconds. A new ticket invalidates unused older tickets for that player.

Keep tickets out of logs, browser responses and persistent storage. Never request a password. Stop when permission is withdrawn. Respect the provider's 10-per-minute and 60-per-hour limits per player. If the player joins, the connection ends. Wait at least a minute before another attempt and increase the delay after repeated failures. The SDK never retries a ticket request automatically.
