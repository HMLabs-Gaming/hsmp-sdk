---
title: "Secrets and permissions"
description: "Configure isolated test and live credentials for the server."
sidebar:
  order: 4
---

# Secrets and permissions

Use a server-side environment or secret manager. Keep secrets out of browser bundles, logs, URLs, build artifacts and source control. The SDK reads only values passed by the application. The local login script can load an ignored `.env.local`.

## Credentials

| Capability           | Test environment variable                              | Required permission |
| -------------------- | ------------------------------------------------------ | ------------------- |
| Data and connections | `HUGOSMP_TEST_READ_KEY`                                | read                |
| HugoAuth             | `HUGOSMP_TEST_CLIENT_ID`, `HUGOSMP_TEST_CLIENT_SECRET` | OAuth client        |
| Payments             | `HUGOSMP_TEST_PAY_KEY`                                 | pay                 |
| AFK tickets          | `HUGOSMP_TEST_AFK_KEY`                                 | afk                 |

These names are conventions. Use separate live variables and stores. A test API key starts with `hsmp_test_`, a live key with `hsmp_live_`. The key determines the environment. The SDK sends API keys as bearer tokens. HugoAuth uses the client credentials for the token exchange.

## Client options

`HugoOptions` accepts `apiKey`, optional `mode`, `timeoutMs` and `fetch`. `ServiceOptions` requires `mode` for HugoPay, HugoAFK and HugoConnections. A mismatched prefix fails before transport. Supply a trusted fetch implementation only for testing or controlled transport. The default timeout is 10 seconds. `RequestOptions.signal` cancels a call.

HugoAuth uses its own [configuration](./auth.md). Keep session records, subject mappings, order numbers and event cursors isolated by website and mode. Never expose a raw API client through a public proxy.
