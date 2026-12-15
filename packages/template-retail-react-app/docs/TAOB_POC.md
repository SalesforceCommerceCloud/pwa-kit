# W-25314784: live guest TAOB failure in the latest SDK

**Confirmed against live SLAS: the locally built `commerce-sdk-react@6.0.0-dev`
fails guest TAOB after Account Manager authentication.** The SDK expects its
client-provided OAuth state, but SLAS returns `taob.gst.<uuid>`. The SDK throws
`Trusted agent login failed: state mismatch on authentication callback.` before
attempting a token exchange.

This branch adds a live reproduction page using the monorepo SDK. It does not
modify SDK code or simulate an authorization response.

## Reproduce

Prerequisites: a supported Node/npm version, installed Google Chrome, and an
Account Manager login. The default demo public SLAS client accepted the
localhost callback in the observed run. A different client must have the
`sfcc.ta_ext_on_behalf_of` scope and register `http://localhost:3000/callback`.

From the monorepo root:

```sh
npm ci
# If config/local.js already exists, merge app.taobPoc.enabled=true instead.
cp packages/template-retail-react-app/config/taob-poc.example.js packages/template-retail-react-app/config/local.js
npm run poc:taob:setup
npm run poc:taob
```

In a second terminal:

```sh
npm run poc:taob:browser
```

Playwright opens **visible Chrome** and starts the real Account Manager login.
Enter credentials and complete MFA yourself. It leaves the browser open and
reports the SDK result and token-request count. No credentials, authorization
codes, PKCE verifiers, or access tokens are recorded by this script.

Alternatively, open `http://localhost:3000/global/en-GB/taob-poc` in your browser
and click **Open Account Manager login**. The page fixes the flow to guest TAOB
with a public PKCE client, using the template's configured SLAS tenant/client.

`poc:taob:setup` rebuilds `packages/commerce-sdk-react`. Restart the server and
refresh the browser after rebuilding. The launcher checks both local package
resolution and the SDK version rendered by the page. The normal template
`/callback` route delivers the result; the POC's minimal shell avoids unrelated
catalog requests and automatic shopper login.

## Confirmed live result

Reproduced from SDK source at `b56939581` (2026-12-14), with an unmodified
state check:

| Observation | Result |
| --- | --- |
| SDK | `6.0.0-dev`, resolved to `packages/commerce-sdk-react/dist` |
| SLAS organization / site | `f_ecom_zzrf_001` / `RefArchGlobal` |
| Client | Demo public client, with PKCE |
| Shopper | `login_id=guest`, `idp_origin=slas` |
| Callback | `http://localhost:3000/callback` |
| SDK state vs. returned state | Different; SLAS returns `taob.gst.<uuid>` |
| Error | `Trusted agent login failed: state mismatch on authentication callback.` |
| Token-step calls / token network requests | **0 / 0** |

The returned state shown in the browser was independently matched to the local
server callback log, which contained zero `/oauth2/trusted-agent/token`
requests. This is a latest-source reproduction, not just a failure in the
customer's 5.4.0 SDK. The live test used a public client; the customer's private
client was not tested. MRT deployment was not needed.

## Cause

- `packages/commerce-sdk-react/src/auth/index.ts`, `authorizeTrustedAgent`:
  sends client state with the assumption that SLAS echoes it.
- `packages/commerce-sdk-react/src/hooks/useTrustedAgent.ts`, `login`:
  rejects a different returned state before calling `loginTrustedAgent`.
- SLAS `TrustedAgentServiceImpl.validateAndGetRedirectUrl`: guest callbacks
  deliberately return the internal `taob.gst.*` state, regardless of
  `TAOB_SEND_CLIENT_STATE`. The guest token endpoint uses it for the pending
  transaction lookup in Redis.

The immediate SDK incompatibility is its unconditional client-state echo
assumption. A secure fix must preserve both browser request correlation and the
SLAS guest transaction lookup. Removing the SDK check alone or replacing only
the backend's returned state does not address both requirements. This POC
demonstrates the incompatibility; it does not implement a fix.
