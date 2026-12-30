---
title: "Troubleshooting"
description: "Diagnose configuration, callback and API failures without exposing secrets."
sidebar:
  order: 9
---

# Troubleshooting

## Login failure

Run the [local login check](./testing.md) and inspect the single `[HugoAuth]` line. Report the stage and reason only. The callback URL contains a code and state. Avoid screenshots, raw request dumps, browser network exports and token logs.

| Diagnostic                                                     | What to check                                                                |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `session.missing_cookie`                                       | Same browser, hostname and cookie path. Use localhost consistently.          |
| `session.missing_transaction` or `expired_transaction`         | A consumed, expired or missing record. Start a fresh login.                  |
| `state.redirect_uri`                                           | Exact registered URI and public scheme behind a proxy.                       |
| `state.mismatch` or `state.iss`                                | The pending session and the expected issuer. Discard the response.           |
| `provider.access_denied`                                       | The user declined consent.                                                   |
| `exchange.http_401.invalid_client`                             | Client ID, secret and mode belong to the same site.                          |
| `exchange.http_400.invalid_grant`                              | Check redirect URI, verifier, code age and single use.                       |
| `identity.aud` or `identity.aud_array`                         | Confirm the expected client and provider audience format.                    |
| `identity.nonce`, `identity.mode`, `identity.sub`              | Verify session binding and environment. Reject the login.                    |
| `identity.JWTExpired` or `identity.iat_too_old`                | Check the server clock and restart the flow.                                 |
| `identity.iat_future`                                          | The issue time is more than five seconds ahead. Check clock synchronization. |
| `identity.iat_missing` or `identity.iat_invalid`               | The provider must supply a numeric issue time.                               |
| `identity.JWKSNoMatchingKey` or `identity.jwks_request_failed` | Check access to the provider's signing keys and key rotation.                |

Keep verification enabled. A callback error alone cannot identify the cause without the sanitized reason.

## Data and payment failures

For a 404, check the key's mode and item ID. Test mode uses `sample-apple`. For a 403, check scope and site status. For an unexpected 304, remove conditional headers from the transport. For a payment conflict, check the authoritative state and the original order before deciding whether to retry. See [errors and limits](./errors.md).
