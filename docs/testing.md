---
title: "Integration and testing"
description: "Run the local checks and an optional owner-operated login test."
sidebar:
  order: 12
---

# Integration and testing

## Local checks

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run package:check
```

The tests use local fixtures and signed JWTs. The package check runs npm pack, installs the resulting archive in a temporary project, compiles a TypeScript consumer and runs its ESM import. It requires npm dependencies to be available from the cache or registry.

## Optional HugoAuth test

Only the site owner should start this check. It binds to loopback, handles one login and expires after five minutes. It has no application UI and stores no account data. Check that the registered test callback is exactly `http://localhost:3000/auth/callback` and that port 3000 is free. If the provider rejects this URI, use an approved callback in your own integration.

1. Supply the test client ID and secret through the environment or an ignored `.env.local`. See [credentials](./secrets.md). Preserve any existing values.
2. Run `npm run build` and then `npm run auth:check`.
3. Open `http://localhost:3000/auth/start` in your browser and choose the test account yourself.
4. Check the terminal for `[HugoAuth] verified` or the sanitized diagnostic. Start a new process for each attempt. See [troubleshooting](./troubleshooting.md).

The check verifies test claims only. It never requests AFK consent, performs a payment or creates a ticket. Never share the callback URL.

## Contract maintenance

Run `npm run generate` against the official OpenAPI source or `npm run generate -- path/to/openapi.json` with a local snapshot. Review generated declarations and error codes, then rerun the checks. The upstream schema declares no license. The project's MIT license covers original code.
