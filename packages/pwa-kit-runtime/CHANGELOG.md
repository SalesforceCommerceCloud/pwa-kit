## v3.22.0-nightly-20261224080241 (Dec 24, 2026)
## v3.22.0-dev (Oct 09, 2026)
- [Feature] Add preview cookie lifecycle helpers (`serializePreviewCookie`, `serializeClearPreviewCookie`, `isPreviewActive`, `getJwtExpiry`) and export `SHARE_PREVIEW_COOKIE_NAME` from `share-preview`. Cookie `Max-Age` is derived from the JWT `exp` claim; clearing sets `Max-Age=0`. [#4169](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4169)
- [Feature] Add `createSharePreviewMiddleware` Express guard middleware for share-preview links. Strips empty/invalid `previewContext` tokens via redirect with `Cache-Control: no-store`; valid tokens pass through to the React layer for client-side processing.
- [Security] Add `previewContext` to `REDACTED_LOG_QUERY_PARAMS` so share-preview JWTs are masked in request logs.
- Add Node 26 support.
- The startup Node version check now warns for Node versions Managed Runtime does not support (22 and 24) instead of using the package `engines` range.
- The SLAS private client proxy now sends the `x-slas-client-auth` header (raw base64 private client credentials) on `/oauth2/login` and `/oauth2/authorize`, so private clients work with SLAS strict client auth. `/oauth2/authorize` (GET) is added to the default `SLAS_PRIVATE_PROXY_ALLOWLIST`, and `SlasProxyAuthType.SLAS_CLIENT_AUTH` is added for custom allow-lists. `/oauth2/trusted-agent/token` continues to use `_sfdc_client_auth`.
- Request logs now mask the `token`, `login_id`, and `email` query parameter values, matched case-insensitively (for example in passwordless and reset password links) so shopper emails and one-time tokens are not written to logs. [#4092](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4092)
## v3.21.0 (Oct 08, 2026)
- Version alignment release; no functional changes to `pwa-kit-runtime` since v3.20.0.

## v3.20.0 (Aug 12, 2026)
- Remove the custom per-request CloudWatch metrics emitted by the SSR remote server (`GCTime`, `RequestTime`, `RequestSuccess`, `RequestFailed404`/`RequestFailed400`/`RequestFailed500`, `LambdaCreated`, `LambdaReused`, `RenderTime`, `RenderErrors`) to eliminate the `PutMetricData` cost incurred on every request. This is not a breaking change: `app.sendMetric()` and the `MetricsSender` (`send()`/`flush()`) are retained with their original signatures as no-ops for backwards compatibility.
- **Bug Fix**: `getCustomGlobalPreferences` and `getCustomSitePreferences` now correctly unwrap the SCAPI `getSiteCustomPreferenceList` response envelope `{ data: [...], total: N }`. Previously, the raw envelope was stored as the preferences value, so attribute access (e.g. `preferences.c_myFlag`) silently returned `undefined`. The envelope is now flattened into a single flat map via shallow merge; non-object elements in `data` are skipped; later groups win on key collision. Port of [commerce-emu/storefront-next#2559](https://github.com/commerce-emu/storefront-next/pull/2559). [#3974](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3974)
## v3.19.0 (Jul 13, 2026)
- **Security**: Upgrade `@salesforce/mrt-utilities` from `^0.1.6` to `^0.2.2` to eliminate fast-xml-parser dependency and resolve CVE-2026-26278 (Critical), CVE-2025-23333, CVE-2024-55565, CVE-2024-41818, CVE-2024-41810, CVE-2023-52426, and CVE-2023-34104. The mrt-utilities 0.2.2 uses AWS SDK 3.1049.0 which no longer depends on fast-xml-parser. [#3911](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3911)
- HttpOnly session cookies now honor `commerceAPI.cookieDomain` from the runtime config: when set, the SLAS proxy attaches `Domain=` to every Set-Cookie header it emits and also expires the host-scoped versions for clean migration. Mirrors the existing client-side behavior in commerce-sdk-react.
- **Bug Fix**: HttpOnly session cookies with `commerceAPI.cookieDomain` set — the SLAS proxy now emits the host-scoped cookie deletion *before* the real `Domain=` cookie (previously after). On a cookieless SSR load, commerce-sdk-isomorphic reconstructs the guest-login token from the response's `Set-Cookie` headers using last-write-wins per cookie name; the previous order let the trailing empty host-scoped deletion clobber the real token, leaving the SSR shopper token empty and returning 401 on data-bearing routes (e.g. a PLP deep link). Browser behavior is unchanged because host-scoped and `Domain`-scoped cookies are keyed separately, so their relative order does not matter. The same reconstruction hazard affected the refresh token: both `cc-nx` and `cc-nx-g` map to `refresh_token` in the SSR parser, and the empty opposite-refresh-cookie deletion (emitted to switch between guest/registered) was appended *after* the real refresh write — so it is now emitted *before* it, keeping the reconstructed SSR refresh token intact. This refresh path was latent regardless of `cookieDomain`.
- HttpOnly session cookies: SLAS proxy now mirrors `customer_id`, `customer_type`, `enc_user_id`, `id_token` (non-HttpOnly) and `idp_refresh_token` (HttpOnly) as siteId-suffixed cookies; replaces `cc-nx-exists` with `cc-nx-expires` (absolute epoch seconds, mirroring `cc-at-expires`); strips `idp_refresh_token` from the response body and upstream proxy requests [#3830](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3830)
- HttpOnly session cookies: also strip `idp_access_token_{siteId}` from upstream proxy requests to SLAS
- Storefront Preview iframe (1/2 — foundations, no behavior change): the BFF now sets a server-only `__Host-pwakit_preview_ctx` marker cookie (`Path=/; Secure; HttpOnly; SameSite=None; Partitioned`) when the incoming request is an iframe document load from a trusted Runtime Admin parent (validated via `Sec-Fetch-Dest`/`Sec-Fetch-Site`/`Referer`, accepting both `cross-site` and `same-site` so non-prod RA testing works). PR 2/2 will read this marker on SLAS proxy responses to issue session cookies as `SameSite=None; Partitioned` instead of `Lax` so they attach on cross-site iframe fetches. Also adds `Partitioned` (CHIPS) support to the BFF cookie serializer. The default CSP `frame-ancestors`/`connect-src`/`script-src` directives now include the staging and preview Runtime Admin hosts in addition to the production host, so Storefront Preview against non-prod environments is no longer blocked at the browser layer. [#3850](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3850)
- Storefront Preview iframe (2/2 — fix): the SLAS proxy response handler now reads the `__Host-pwakit_preview_ctx` marker (set by the middleware in 1/2) and, when the marker validates against the trusted-parent allow-list, issues every session cookie (`cc-at`, `cc-nx-g`, `cc-nx`, `idp_access_token`, `idp_refresh_token`, and the indicator cookies) with `SameSite=None; Partitioned` instead of `SameSite=Lax`. Top-level (non-preview) traffic continues to receive `SameSite=Lax` — no regression for the common path. Logout (`expireHttpOnlySessionCookies`) also clears the marker cookie itself so iframe-context state doesn't outlive the SLAS session. Resolves "Failed to receive a response to 'requestUsid' within the 10000ms timeout" / `access_token_cookie_missing` 400s when the storefront is loaded inside a trusted Runtime Admin preview iframe. [#3851](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3851)
- Storefront Preview iframe (follow-on fix): the SLAS proxy response handler now also honors a client-sent `x-pwakit-preview-parent` header (re-validated against `STOREFRONT_PREVIEW_PARENT_ALLOW_LIST`) as an alternate trusted-preview signal when deciding session-cookie `SameSite`/`Partitioned` attributes. The `__Host-pwakit_preview_ctx` marker cookie set in 1/2 depends on the iframe document load reaching the origin, but that load is cacheable (`s-maxage`), so a CDN cache hit bypasses the marker writer and session cookies fall back to `SameSite=Lax` — blocked in the cross-site preview iframe. The header rides on the never-cached SLAS token request so it always reaches the origin; it is stripped before proxying to SLAS/SCAPI. Either signal (marker cookie or header) now suffices.
- HttpOnly session cookies: SCAPI proxy now narrows its `Authorization` replacement to non-Bearer cases. A valid `Bearer <jwt>` (case-insensitive scheme, non-empty value, `\s+`-separated) is passed through to SCAPI unchanged so the SDK's SSR-time bearer (obtained via `commerce-sdk-isomorphic@5.2.0`'s SSR-aware SLAS helpers) is no longer overwritten by a stale or empty cookie. Cookie-derived bearer is still injected when the incoming header is empty `Bearer `, `Basic` (Protected Storefronts), or absent. Closes the cold-tab 401 and the expired-token-on-hard-refresh 401 on PLP/PDP routes when `MRT_ENABLE_HTTPONLY_SESSION_COOKIES=true`. The same narrowing must be applied to MRT's CloudFront Lambda@Edge for the production fix to take effect.
- HttpOnly session cookies: SCAPI proxy now normalizes the forwarded `Authorization` scheme to canonical `Bearer`. An incoming bearer matched case-insensitively (e.g. lowercase `bearer <jwt>` or a tab-separated scheme) is re-emitted as `Bearer <jwt>` — previously it was forwarded verbatim, and SCAPI rejects a non-canonical scheme (lowercase `bearer` → 401). The token is forwarded unchanged, so a fresh SSR bearer still wins over a stale cookie. Hardening/parity follow-on to the bearer pass-through narrowing above (no known live break, since the SDK always sends canonical `Bearer`); the same normalization must be mirrored in MRT's CloudFront Lambda@Edge. [#3859](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3859)
- **Bug Fix**: Fixed signature mismatch between client and server versions of `getCustomSitePreferences` and `getCustomGlobalPreferences`. Both functions are now async and accept the same parameters for consistency. Client version accepts but ignores `siteId` parameter. This enables proper usage with React Query and SSR prepass patterns. [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811)
- HttpOnly session cookies: the `customer_id` and `customer_type` cookies now expire with the access token (aligned to the JWT `exp`, like `cc-at-expires`/`uido`/`id_token`) instead of the refresh-token TTL, and are (re)issued on every access-token response so they stay in sync with the current token. `usid` and `enc_user_id` remain refresh-TTL-aligned. [#3858](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3858)

## v3.18.1 (May 21, 2026)

## v3.18.0 (May 07, 2026)
- Add option to keep original User Agent header in proxy requests [#3798](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3798)
- WIP: Add support for HttpOnly session cookies [#3804](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3804)
- **Data Store Simplified**: Removed internal provider pattern and dynamic loading. Now imports data store directly from `@salesforce/mrt-utilities@0.1.6+`, which uses conditional exports (`dev-data-store`) to provide local in-memory implementation in development and DynamoDB in production. Removed ~250 lines of complex provider code (`data-store-provider.js`, `local-dev-provider-loader.js`). Removed optional peer dependency on `@salesforce/pwa-kit-dev`.  **Environment Variables**: Local data store uses `MRT_DATA_STORE_DEFAULTS` and `MRT_DATA_STORE_WARN_ON_MISSING` (legacy `PWAKIT_MRT_DATA_STORE_ENABLED` still supported). **Breaking for internal imports only**: Use public API at `utils/data-store/data-store-utils` instead of internal paths. [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811)
- `utils/ssr-server/data-store` imports `@salesforce/mrt-utilities/data-store` (DataStore + error classes). Jest `moduleNameMapper` maps `data-store` to ESM production slice for tests (mocks DynamoDB). [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787) [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811)
- Add `isMrtDataStoreEnabled(config)` (`utils/data-store/data-store-utils`, re-exported from `utils/ssr-server`): opt-in for SSR Data Store bootstrap (resolve prefs + serialize `__MRT_DATA_STORE__`). Distinct from `DataStore.isDataStoreAvailable()`. Controlled by `app.mrtDataStore.enabled` or `PWAKIT_MRT_DATA_STORE_ENABLED`. When disabled, `__MRT_DATA_STORE__` is omitted from `#mobify-data` (not `{}`). Client `getCustomSitePreferences` / `getCustomGlobalPreferences` return `{}` and may emit `PWAKitLogger` warnings in development when the key is missing (each getter call) (skipped for `production` / `test` `NODE_ENV`). [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787)
- Add `getCustomGlobalPreferences` / `getCustomSitePreferences` from `utils/data-store/ssr-global-preferences` / `ssr-site-preferences` (conditional: server async Data Store fetch, client reads `window.__MRT_DATA_STORE__`) and shared DAL helpers under `utils/data-store/` (`constants`, `data-store-utils` with `getPlainObjectForDataStoreKey`). Data Store keys: `custom-global-preferences` and `<siteId>-custom-site-preferences`. [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787)
- Add `DataStore` test hooks `_testDocumentClient` and `_testLogMRTError` aligned with `@salesforce/mrt-utilities`. [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787)
- Add additional logging and error handling for SLAS error handling [#3750](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3750)
- Harden the SLAS private-client proxy with a path-and-method allow-list and path normalization. The legacy `applySLASPrivateClientToEndpoints` option is no longer used; the allow-list can be overridden via `slasPrivateClientAllowList` [#3802](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3802)
- Fix SSR QueryClient memory retention across warm Lambda invocations [#3795](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3795)
- Refactor: Extract reusable SLAS proxy helpers [#3812](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3812)

## v3.17.1 (Mar 20, 2026)
- Add base path prefix to support multiple MRT environments under 1 domain [#3614](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3614)
- Remove base path from /__pwa-kit route requests when showBasePath is false [#3758](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3758)

## v3.17.0 (Mar 12, 2026)
- Add Node 24 support. Migrate deprecated Node.js `url.parse()` and `url.format()` to the WHATWG `URL` [#3652](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3652)

## v3.16.0 (Feb 12, 2026)
- Migrate AWS SDK from v2 to v3 [#3566](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3566)
- Updated the SLAS private client proxy to enable customizing the proxy response body [#3662](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3662)

## v3.15.0 (Dec 17, 2025)
- Fix multiple set-cookie headers [#3508](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3508)

## v3.14.0 (Nov 04, 2025)
- Replace aws-serverless-express with @h4ad/serverless-adapter [#3325](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3325)
- Added Hybrid Proxy support for local and ODS hybrid development [#3409] (https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3409)
- Add extensibility hooks for SLAS private client proxy with `onSLASPrivateProxyReq` and `onSLASPrivateProxyRes` callbacks [#3411](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3411)
- Remove exception when transfer-encoding: chunked [#3439](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3439)
- Fix chunked encoding option name [#3440](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3440)

## v3.13.0 (Sep 25, 2025)

## v3.12.0 (Sep 04, 2025)
- Add support for environment level base paths on /mobify routes [#2892](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2892)
- This feature introduces an AI-powered shopping assistant that integrates Salesforce Embedded Messaging Service with PWA Kit applications. The shopper agent provides real-time chat support, search assistance, and personalized shopping guidance directly within the e-commerce experience. [#2658](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2658)
- Disallow the SLAS private client proxy from handling trusted system on behalf of requests [#3042](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3042)
- Mask user not found messages to prevent user enumeration from passwordless login [#3113](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3113)


## v3.11.0 (Jul 22, 2025)
- Fix the logger so that it will now print out details of the given Error object [#2486](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2486)
- Only allow requests for `/shopper/auth/` through the SLAS private client proxy. Also stop the proxy from swallowing SLAS errors [#2608](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2608)

## v3.10.0 (May 22, 2025)

## v3.9.2 (Mar 08, 2025)
- Disable CloudWatch metrics sender retries [#2304](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2304) 

## v3.9.1 (Mar 05, 2025)
- Update PWA-Kit SDKs to v3.9.1 [#2301](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2301)
- Remove forced garbage collection on each invocation. Set `FORCE_GC=true` for the old behavior. [#2285](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2285)

## v3.9.0 (Feb 18, 2025)
- Fix stale service worker file that could cause requests to still use old Content-Security-Policy [#2191](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2191)
- Support Node 22 [#2218](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2218)
- Support Social Login, Passwordless Login, and Password Reset: update the default value for `applySLASPrivateClientToEndpoints` option [#2250](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2250)

## v3.8.0 (Oct 28, 2024)
- Add proxy handling for trusted agent on behalf of (TAOB) requests [#2077](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2077)
- Encode non ASCII HTTP headers when `encodeNonAsciiHttpHeaders` flag is set to true in `ssr.js` in the retail react app [#2009](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2009)
- Add x-forwarded-host header into res locals, which can be used to build an app origin [#2050](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2050)

## v3.7.0 (Aug 07, 2024)

## v3.6.0 (Jun 25, 2024)
- Add logger to print logs generated by PWA Kit packages [#1822](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1822)
- Memoize `getConfig` on the server-side [#1800](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1800)
- Added the `x-correlation-id` response header, which is set to the MRT correlation ID. This enhances traceability by including the correlation ID from the request in the response. [#1787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1787)
- Keep API Gateway headers in proxied requests [#1772](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1772)
- Hide x-sfdc-access-control header [#1805](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1805)

## v3.5.1 (Apr 17, 2024)
- Update SLAS private proxy path [#1752](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1752)

## v3.5.0 (Apr 15, 2024)

## v3.4.0 (Jan 19, 2024)

- Add Support for SLAS private flow [#1722](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1722)
- Add support for node 20 [#1612](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1612)

## v3.3.0 (Dec 08, 2023)

- Update engine compatibility to include npm 10 [#1597](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1597)

## v3.2.1 (Nov 08, 2023)

- Revert mandatory enforcement of Content-Security-Policy headers. Provide middleware as an opt-in replacement. [#1528](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1528)

```js
// your-project/app/ssr.js
import {defaultPwaKitSecurityHeaders} from '@salesforce/pwa-kit-runtime/utils/middleware'
const {handler} = runtime.createHandler(options, (app) => {
    app.use(defaultPwaKitSecurityHeaders)
    // ...
}
```

## v3.2.0 (Nov 03, 2023)

- Move Content-Security-Policy logic to pwa-kit-runtime [#1457](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1457)

## v3.1.1 (Sep 21, 2023)

## v3.1.0 (Jul 26, 2023)

- Allow setting cookies using the `MRT_ALLOW_COOKIES` environment variable [#1318](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1318)
- Fix potential security vulnerability in `semver` dependency [#1358](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1358)

## v3.0.0 (Jun 15, 2023)

- Package name changed to `@salesforce/pwa-kit-runtime`
- Changes to accomodate Template Extensibility. Read the upgrade guide [#1224][the upgrade guide](https://developer.salesforce.com/docs/commerce/pwa-kit-managed-runtime/guide/upgrade-to-v3.html)
- Remove usage of `detect-device-type` due to deprecation of user agent string. [#1168](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1168)
- Update engines to drop npm 7, and requires Node to start from version 16.11 [#1166](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1166)

## Older Versions Without Namespace

The older versions below were published without the `@salesforce` namespace.

## v2.7.1 (May 11, 2023)

- Add optional parameter to override configuration folder used in `getConfig` [#1049](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1049)
- Moved the MRT reference app to the SDKs, so that we can verify eg. Node support [#966](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/966)

## v2.7.0 (Mar 03, 2023)

- Support Node 16 [#965](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/965)

## v2.6.0 (Jan 25, 2023)

- Security package updates

## v2.5.0 (Jan 05, 2023)

- Logging cid from res header isntead of req in local development [#821](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/821)
- Replace morgan stream to use console.log [#847](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/847)

## v2.4.0 (Dec 01, 2022)

## v2.3.0 (Oct 27, 2022)

- Performance: Skip retries when flushing CloudWatch metrics, prioritize returning a response instead. [720](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/720)
- Add Correlation ID to SCAPI requests. [#728](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/728)

## v2.2.0 (Aug 25, 2022)

## v2.1.0 (Jul 05, 2022)

## v2.0.0 (May 16, 2022)

- Drop node 12 support for [#589](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/589)
- Improve test coverage [#550](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/550)
- Make the createApp API idiomatic for Express, fix service-worker loading. [#536](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/536)
- Add environment specific configuration support via `getConfig`. [#447](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/447)
- Remove legacy remote proxy, which allowed remote environments to use proxy configs in package.json [#425](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/425)
- Remove default `body-parser` middleware from express server. [#444](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/444)
