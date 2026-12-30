---
title: "Local examples"
description: "Try the package with a deterministic fetch fixture and no account."
sidebar:
  order: 6
---

# Local examples

Install the archive as described in [setup](./setup.md). This example runs entirely in memory. Save it as `demo.mts`.

```ts
import { HugoSMP, HugoConnections } from "@hmlabs-gaming/hsmp-sdk";

const fixture: typeof fetch = async (input) => {
  const path = new URL(input instanceof Request ? input.url : input).pathname;
  if (path === "/v1/server") {
    return Response.json({
      online: true,
      players: 12,
      updated_at: "2026-01-01T00:00:00Z",
    });
  }
  if (path === "/v1/events") return Response.json({ events: [], next: null });
  throw new Error("Missing fixture");
};
const options = {
  mode: "test" as const,
  apiKey: "hsmp_test_fixture",
  fetch: fixture,
};
const sdk = new HugoSMP(options);
const connections = new HugoConnections(options);
console.log((await sdk.server.getStatus()).players);
console.log((await connections.listEvents()).events.length);
```

```sh
npx tsc --strict --module nodenext --target es2024 demo.mts
node demo.mjs
```

The two lines should show 12 and 0. For a complete signed login fixture, see the repository's `test/auth.test.ts`. For payment and ticket examples with mocked transport, see `test/services.test.ts`. The [integration guide](./testing.md) explains how to run these tests.
