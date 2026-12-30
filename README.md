# hsmp-sdk

**HugoSMP SDK von HMLabs** — an unofficial, independent TypeScript SDK by HMLabs Gaming for Node.js 22+ and ESM. It supports market data, catalog, server status, news, HugoAuth, connections, events, HugoPay and HugoAFK.

## Installation

```sh
npm install @hmlabs-gaming/hsmp-sdk
```

## Quick start

```ts
import { HugoSMP } from "@hmlabs-gaming/hsmp-sdk"

const apiKey = process.env.HUGOSMP_TEST_READ_KEY
if (!apiKey) throw new Error("Missing test read key")
const sdk = new HugoSMP({ mode: "test", apiKey })
const item = await sdk.market.getItem("sample-apple")
console.log(item.price)
```

Keep credentials on the server. [Developer documentation](https://github.com/HMLabs-Gaming/hsmp-sdk/blob/main/docs/index.md) · [Local examples](https://github.com/HMLabs-Gaming/hsmp-sdk/blob/main/docs/examples.md) · [Testing and login diagnostics](https://github.com/HMLabs-Gaming/hsmp-sdk/blob/main/docs/testing.md) · [Official API](https://www.hugosmp.net/websites/docs/)

The MIT license covers original SDK code. Type declarations are derived from the [HugoSMP OpenAPI schema](https://www.hugosmp.net/websites/openapi.json), which declares no license.
