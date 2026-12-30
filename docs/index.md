---
title: "hsmp-sdk"
description: "Use the unofficial HMLabs Gaming TypeScript SDK on a Node.js server."
sidebar:
  order: 1
---

# hsmp-sdk

**HugoSMP SDK von HMLabs** brings HugoSMP's Data API, HugoAuth, HugoPay and HugoAFK to Node.js. HMLabs Gaming maintains this unofficial community SDK independently of HugoSMP. The package is `@hmlabs-gaming/hsmp-sdk`.

## Start here

1. [Install the SDK](./setup.md) and run a test-mode price lookup.
2. [Configure credentials](./secrets.md) for the capabilities your server needs.
3. [Run the examples](./examples.md) with local fixtures before connecting an account.

## API reference

| Client | Purpose | Guide |
| --- | --- | --- |
| `HugoSMP` | Market, catalog, server and news | [Data API](./data.md) |
| `HugoAuth` | Verify a player login | [HugoAuth](./auth.md) |
| `HugoConnections` | Read connections and poll events | [Connections and events](./connections.md) |
| `HugoPay` | Inspect and manage in-game payments | [HugoPay](./pay.md) |
| `HugoAFK` | Obtain a single-use ticket with consent | [HugoAFK](./afk.md) |

See [Errors and limits](./errors.md) for retry behavior and [Troubleshooting](./troubleshooting.md) for callback diagnostics. The [integration guide](./testing.md) covers local tests and the optional owner-operated login check.

## Upstream references

- [HugoSMP community documentation](https://www.hugosmp.net/websites/docs/)
- [OpenAPI 3.1 contract](https://www.hugosmp.net/websites/openapi.json)
- [OpenID Connect discovery](https://www.hugosmp.net/oauth/.well-known/openid-configuration)
