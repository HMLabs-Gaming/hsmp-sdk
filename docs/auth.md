---
title: "HugoAuth"
description: "Verify an authorization code with PKCE and a one-time server session."
sidebar:
  order: 5
---

# HugoAuth

Use a confidential client. Register the exact redirect URI for the site, including scheme, host, port and path. Use HTTPS for live mode. Test mode permits an HTTP loopback URI in the SDK. Check that the provider accepts the exact address.

## 1. Configure the client

`HugoAuthOptions` requires `clientId`, `clientSecret`, `redirectUri`, `mode` and an `AuthStore`. An optional `fetch` replaces the default transport. The following example illustrates a single-process store for local development.

```ts
import { HugoAuth, type AuthTransaction } from "@hmlabs-gaming/hsmp-sdk";

const pending = new Map<string, AuthTransaction>();
const auth = new HugoAuth({
  clientId: process.env.HUGOSMP_TEST_CLIENT_ID!,
  clientSecret: process.env.HUGOSMP_TEST_CLIENT_SECRET!,
  redirectUri: "http://localhost:3000/auth/callback",
  mode: "test",
  store: {
    async save(session, tx) {
      pending.set(session, tx);
      setTimeout(() => {
        if (pending.get(session) === tx) pending.delete(session);
      }, 300_000).unref();
    },
    async consume(session) {
      const tx = pending.get(session);
      pending.delete(session);
      return tx;
    },
  },
});

export const start = (session: string) => auth.authorize(session);
export const finish = (session: string, request: Request) =>
  auth.callback(session, request.url, request.signal);
```

For multiple workers, use a shared store with expiring records and an atomic read-and-delete operation. `save` stores the pending state, nonce, PKCE verifier and expiry. `consume` returns the record once, or undefined. The SDK rejects expired records after five minutes.

## 2. Start a login

Generate an unpredictable session ID on the server. Bind it to the browser with an HttpOnly, SameSite=Lax cookie, Secure on HTTPS, and a short lifetime. Protect the login action against CSRF. Call `authorize(session, options?)` only after a deliberate action and redirect the browser to the returned URL. The SDK creates fresh random values, requests `openid` and uses PKCE S256. Only request `{ afk: true }` for a separate, consented AFK flow.

## 3. Verify the callback

Read the session ID from the cookie. Pass the original absolute callback URL to `callback(session, callbackUrl, signal?)`. The SDK consumes the transaction, checks the redirect, state and any issuer parameter, exchanges the single-use code using HTTP Basic and verifies the ID token with the provider's JWKS. The code expires after 60 seconds. Verification checks RS256, issuer, audience, issue time, expiration, nonce, subject and mode.

The resulting `HugoClaims` contains `sub`, `name`, `preferred_username`, `uuid`, `edition`, `mode`, `exp` in Unix seconds and optional `afk`. Use the site-specific subject as the account key. Rotate the session identifier, clear pending state and redirect to a clean URL. On failure, discard the attempt and start again. Keep authorization codes, callback URLs and tokens out of logs. See [troubleshooting](./troubleshooting.md).
