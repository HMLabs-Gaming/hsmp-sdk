---
title: "Set up the SDK"
description: "Install hsmp-sdk and fetch a sample price."
sidebar:
  order: 2
---

# Set up the SDK

Use Node.js 22 or later, npm and an ES module project.

## 1. Install in your application

```sh
npm init -y
npm pkg set type=module
npm install @hmlabs-gaming/hsmp-sdk
npm install -D typescript@5.9.3 @types/node@22
```

## 2. Optional local build

To build from source, run these commands in the repository. Install the resulting archive in your application instead of the registry package.

```sh
npm ci
npm run build
npm pack
```

## 3. Read a test price

Set `HUGOSMP_TEST_READ_KEY` in your server environment. See [Secrets and permissions](./secrets.md). Save this as `price.mts`.

```ts
import { HugoSMP } from "@hmlabs-gaming/hsmp-sdk";

const apiKey = process.env.HUGOSMP_TEST_READ_KEY;
if (!apiKey) throw new Error("Missing test read key");
const sdk = new HugoSMP({ apiKey, mode: "test" });
const item = await sdk.market.getItem("sample-apple");
console.log(item.id, item.price);
```

```sh
npx tsc --strict --module nodenext --target es2024 price.mts
node price.mjs
```

The test catalog contains fixed examples. For a live lookup, use the corresponding live read key, `mode: "live"` and a live ID such as `elytra`. To try the SDK without credentials, use the [local example](./examples.md).
