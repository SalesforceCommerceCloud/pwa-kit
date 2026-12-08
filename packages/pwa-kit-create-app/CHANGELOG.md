## v3.22.0-dev
- Add Node 26 support to the generated project's `package.json` `engines`.
- The Node version warning now reflects the Node versions Managed Runtime supports (22 and 24) instead of the generator's `engines` range.
- The Node version warning now reflects the Node versions Managed Runtime supports (22 and 24) rather than the generator's `engines` range.
- [Breaking] Generated projects no longer include Salesforce Payments. `app.sfPayments`, payment-gateway Content Security Policy entries, and `/api/payment-metadata` are removed from the config and `ssr.js` templates.
- [Bugfix] Include disabled-by-default token-response cache workaround configuration and request-class gating in generated storefronts.
- [Docs] Remove the obsolete WIP warning from the generated `enableHttpOnlySessionCookies` configuration; production support starts with PWA Kit 3.19 and the feature remains opt-in. [#4116](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4116)
- [Bugfix] Generated extensible projects now include the config-gated routes from `@salesforce/retail-react-app` via `getDynamicRoutes`. Previously the reset password landing page (on by default) and the passwordless login landing page returned 404, so emailed magic links could not complete. In hybrid projects the SFRA catch-all route still matches last.
- [Security] Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app`: passwordless magic links carry only the token, not the shopper email. [#4092](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4092)
- [Feature] Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app` for Shopper Agent express payments: allow storefront-owned express-payment routes to be embedded in same-origin iframes. [#4063](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4063)
- Keep the generated `ssr.js.hbs` template in sync with `template-retail-react-app`: extract the passwordless-login callback handler to a named exported function (`passwordlessLoginCallbackHandler`), add `email_id` claim cross-validation against the request body to prevent email-relay attacks, and differentiate the notification type between `passwordless-registration` and `passwordless-login` based on the `?register=true` query parameter. [#4072](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4072)
- [Security] Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app`: fix the registration-verification callback guard to check `registrationVerification.callbackURI` instead of `passwordless.mode` (non-extended template variant), and bind the `email_id` claim in the SLAS callback token to the request body to prevent email-relay attacks. [#4067](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4067)
- [Bugfix] Temporarily pin transitive Vitest to 4.1.11 in the create-app package and generated extensible apps to avoid an npm 10 dependency resolver crash while the Vitest browser packages require 4.1.11.
- [Enhancement] Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app` for Commerce Client widget telemetry: add the Salesforce o11y (Falcon) host `o11y.sfproxy-core1.sfdc-y37hzm.svc.sfdcfc.net` to `connect-src` in both SSR template variants so generated projects don't block the widget's telemetry uploads. [#4065](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4065)

## v3.21.0 (Oct 08, 2026)
- [Bugfix] Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app` for Commerce Client image upload (`cc_enableImageUpload`): add `blob:` and `data:` to `img-src` in both SSR template variants so the widget's image preview and sent-image thumbnail are not blocked by CSP in generated projects. [#4053](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4053)
- Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app`: fix GLO endpoints to read the SLAS access token from `req.headers.authorization` (sent by the client via `useAccessToken().getTokenWhenReady()`) instead of the `cc-at_*` cookie, which is never written in standard SLAS setups. Remove the unused `parseCookieValue` helper. Add `pwakit-notify` token acquisition via a dedicated private SLAS client: `getNotifyToken()` requires `notifyClientId` in `commerceAPI.parameters` and `PWA_KIT_NOTIFY_SLAS_CLIENT_SECRET`; there is no public-client fallback. **Do not add the `c_pwakit_notify` scope to the shopper client.** See `cartridges/app_pwakit_base/README.md` for the required notify-client setup. [#4012](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4012)
- Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app` for the `dw_attribution` first-touch marketing-attribution cookie (W-23493129): both SSR template variants now import `createAttributionCookieMiddleware`, construct it with the configured `cookieDomain`, and mount it on the catch-all render route, so generated projects write the attribution cookie instead of shipping the utility as dead code.
- Keep the generated `ssr.js.hbs` templates in sync with `template-retail-react-app` for Guest Order Lookup (GLO): add all `/api/order-lookup/*` Express route handlers (verify, order, oms-meta, cancel, return), helper functions (`makeShopperOrders`, `filterGuestOrderFields`, `parseGuestOrderCookie`, `evictIfNeeded`, `createVerifyThrottle`), and the `commerce-sdk-isomorphic` `ShopperOrders` import so generated projects compile and run the feature when `guestOrderLookup.enabled` is set to `true`. [#3982](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3982)
- Keep the generated Commerce Client auth-link templates in sync with `template-retail-react-app`: the browser reads the deployment-scoped `cim_af_ct_<orgId>_<embeddedServiceName>` storage value and calls SCRT2's `/iamessage/api/v2/authorization/authlink` endpoint directly with the Commerce Client JWT to obtain an `auth_link_key` for Token Bridge use. The generated `ssr.js.hbs` no longer registers a `/api/agent/authlink` proxy route. [#3981](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3981)

## v3.20.0 (Aug 12, 2026)
- [Bugfix] Keep the generated `ssr.js.hbs` and `request-processor.js` templates in sync with `template-retail-react-app` for the Trusted Agent (Order on Behalf) callback fix. The request processor now keeps `code` on a `/callback` request when `state` is also present, and the generated `/callback` handler serves that variant with `Cache-Control: no-store` so the callback page can post the result back to the opener, while the standard SLAS redirect stays CDN cacheable.

## v3.19.0 (Jul 13, 2026)
- Add Commerce Client messaging widget CSP entries (`*.cimulate.ai`, `*.sfcc-store-internal.net`) to `script-src`, `connect-src`, and `img-src` in the generated `ssr.js.hbs` templates, keeping the create-app scaffolding in sync with `template-retail-react-app` (PR #3890). [#3921](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3921)
- Forward the distributed-tracing `traceparent` header in the generated retail-react-app's `_app-config` (`index.jsx.hbs`), keeping the generator template in sync with `template-retail-react-app` so generated projects propagate the SSR trace onto outbound SCAPI/SLAS calls. [#3889](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3889)
- Add maintenance mode page configuration to generated `config/default.js` templates. Configure `app.pages.maintenancePage.sharedMaintenancePage` (default `true`) to fetch and display a CDN-hosted maintenance page, or set to `false` for the built-in fallback message. Supports CDN URL and forwarded host customization. [#3827](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3827)
- [Bugfix] Make `create-mobify-app-dev.js` resilient under Node 24 + Docker. Discard Verdaccio's stdio (instead of piping through a `data` listener that the synchronous `lerna publish` can't drain, and instead of inheriting which floods CI logs and the outer wrapper's pipe), pin Verdaccio to `127.0.0.1:4873` in `local-npm-repo/config.yaml`, and probe readiness via a raw TCP connect (Node 24's `fetch` may resolve `localhost` to `::1` first). Also tolerate spurious non-zero exits from `npm run lerna -- publish from-package` when the captured output contains `Successfully published:`. Surfaced after the e2e-pr workflow moved into the Playwright Docker container.

## v3.18.1 (May 21, 2026)
- Add react-router override for @salesforce/storefront-next-runtime in generated project template [#3839](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3839)
- [Bugfix] Fix verdaccio config to not proxy monorepo `@salesforce/*` packages, ensuring locally published versions are used in generated project tests [#3842](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3842)

## v3.18.0 (May 07, 2026)
- Add opt-in `app.mrtDataStore.enabled` to generated `config/default.js` templates (default `false`; enable MRT Data Store bootstrap with `true` or `PWAKIT_MRT_DATA_STORE_ENABLED`; when false, `__MRT_DATA_STORE__` is omitted from `#mobify-data`). Comments reference `isMrtDataStoreEnabled`. Document local defaults env vars (`MRT_DATA_STORE_DEFAULTS`, etc.) for the in-memory local provider from `@salesforce/mrt-utilities`. [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787) [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811) [#3823](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3823)
- Allow auth related cookies domain to be set via config [#3782](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3782)
- Update generated `app/ssr.js` guidance for the SLAS private-client proxy: replace the deprecated `applySLASPrivateClientToEndpoints` example with a pointer to `slasPrivateClientAllowList` [#3802](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3802)
- WIP: Add support for HttpOnly session cookies [#3804](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3804)
- Add Node 24 support to the extensible app template's generated `package.json`. Aligns the template with the rest of the monorepo. [#3821](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3821)

## v3.17.1 (Mar 20, 2026)
- Add base path prefix to support multiple MRT environments under 1 domain [#3614](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3614)

## v3.17.0 (Mar 12, 2026)
- Add Salesforce Payments configuration to generated projects [#3725] (https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3725)
- Clear verdaccio npm cache during project generation [#3652](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3652)
- Add Node 24 support, remove legacy `url` module import. Drop Node 16 support [#3652](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3652)
- One Click Checkout removed from Developer Preview. When shoppers use passwordless OTP login with one-click checkout, the system saves their shipping and payment information for faster checkout in the future. Security safeguards required: (1) Captcha - Protects the passwordless login from bots. (2) OTP for Email Changes - Verifies identity before an email update, prevents accidental account lockouts from typos, and prevents unauthorized access to saved payment methods.
- [Bugfix] Add missing dependency overrides to extensible app package.json template to address console warnings on build [#3745](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3745)

## v3.16.0 (Feb 12, 2026)
- Add new One-Click Checkout configuration [#3609](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3609)
- Support email mode by default for passwordless login and password reset in a generated app [#3525](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3525)
- Util function for passwordless callback URI [#3630](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3630)
- Add `tokenLength` to login configuration [#3554](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3554)

## v3.15.0 (Dec 17, 2025)
- Add new Google Cloud API configuration and Bonus Product configuration [#3523](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3523)

## v3.14.0 (Nov 04, 2025)
- Prompt text for Site ID should match actual validation: Site ID may contain uppercase or lowercase letters, numbers, hyphens, or underscores. - Updated Site ID validator regex to allow both uppercase and lowercase letters for improved compatibility, clarity. [#3410] (https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3410)
- Added Hybrid Proxy support configuration for local and ODS hybrid development [#3409] (https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3409)

## v3.13.0 (Sep 25, 2025)
- This features introduces enhancements to the shopping assistant that integrates Salesforce Embedded Messaging Service with PWA Kit applications, adding comprehensive context support, localization capabilities, and improved user experience features. [#3259](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3259)

## v3.12.0 (Sep 04, 2025)
- This feature introduces an AI-powered shopping assistant that integrates Salesforce Embedded Messaging Service with PWA Kit applications. The shopper agent provides real-time chat support, search assistance, and personalized shopping guidance directly within the e-commerce experience. [#2658](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2658)
- Add BOPIS and MULTISHIP configuration defaults [#3142](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3142)
- Add support for environment level base paths on /mobify routes [#2892](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2892)
- Update _app-config generator template to include `hybridAuthEnabled` prop [#3151](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3151)
- Update templates files to include sfdc_user_agent header for debugging and metrics prupose [#3183](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3183)

## v3.11.0 (Jul 22, 2025)
- Fix the demo instance details in `program.json`[#2800](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2800)
- Fix exiting before `program.json` content can be flushed [#2699](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2699)
- Add `program.json` + Support for Agent-Friendly CLI Input via stdio [#2662](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2662)
- Change the default ECOM instance in the generated application [#2610](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2610)
- Load active data scripts on demand only [#2623](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2623)
- Introduce the cursor rules to assist storefront project developers [#2578](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2578) [#2754](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2754)
- Add `StoreLocatorProvider` to the `AppConfig` template to support BOPIS [#2753](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2753)
- Remove search constants overrides so more than 3 products at a time can be fetched [#2819](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2819)
- Update Data Cloud configurations [#2843](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2843) [#2811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2811)
- Remove the need of redundant assets/cursor_rules [#2820](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2820)

## v3.10.0 (May 22, 2025)
- Add Data Cloud API configuration to `default.js`. [#2318](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2318)
- Fix dependencies vulnerabilities [#2338](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2338)

## v3.9.1 (Mar 05, 2025)
- Update PWA-Kit SDKs to v3.9.1 [#2301](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2301)

## v3.9.0 (Feb 18, 2025)

- Update `default.js` and `ssr.js` template to support new passwordless, social, and reset password flows. [#2263](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2263)
- Support Node 22 [#2218](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2218)
- Update `default.js` template to include new login configurations [#2079](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2079)
- Handle import error when ssr.js imports from template retail react app [#2270](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2270)

## v3.8.0 (Oct 28, 2024)

- Removed OCAPISessionURL prop from provider template. [#2090](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2090)
- Update ssr.js templates to include new feature flag to encode non ASCII HTTP headers [#2048](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2048)
- Replace getAppOrigin with useOrigin to have a better support for an app origin building. [#2050](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2050)

## v3.7.0 (Aug 7, 2024)

- Update default Node.js version to v20. [#1867](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1867/files)

## v3.6.0 (Jun 25, 2024)

- Fix: 'Cannot use import statement outside a module' error in generated extensible project unit tests [#1821](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1821)

## v3.5.1 (Apr 15, 2024)

- Add Support for SLAS private flow [#1722](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1722)

## v3.4.0 (Jan 19, 2024)

- Add local development support for node 20 [#1612](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1612)
  - Support for node 20 is not yet available on Managed Runtime

## v3.3.0 (Nov 8, 2023)

- Replace max-age with s-maxage to only cache shared caches [#1564](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1564)
- Update engine compatibility to include npm 10 [#1597](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1597)

## v3.2.0 (Nov 3, 2023)

## v3.1.0 (Jul 26, 2023)

- Fix potential security vulnerability in `semver` dependency [#1358](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1358)

## v3.0.0 (June 15, 2023)

- Package name changed to `@salesforce/pwa-kit-create-app`
- Add `--templateVersion` argument to allow template version selection when generating a project using a template that is hosted on NPM. [#1229](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1229)
- Add extensible project generation support. [#1205](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1205)

## Older Versions Without Namespace

The older versions below were published without the `@salesforce` namespace.

## v2.7.1 (May 11, 2023)

- Moved the MRT reference app to the SDKs, so that we can verify eg. Node support [#966](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/966)

## v2.5.0 (Jan 5, 2023)

- Add instanceType to Einstein activity body [#858](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/858)
- Do not use a proxy to call Einstein [#857](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/857)

## v2.4.0 (Dec 01, 2022)

- Update instanceUrl on retail-react-app-demo preset [#799](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/799)
- Update usages of zzrf-001 ODS instance to the new short URL format [#816](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/816)

## v2.3.0 (Oct 27, 2022)

- Fix generated projects missing required fields in the `manifest.json` file. [#729](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/729)
- Update ODS instance URL for the `retail-react-app-demo` preset. [#799](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/799)

## v2.2.0 (Aug 25, 2022)

## v2.1.0 (Jul 05, 2022)

- Throw error if the output directory exists [#627](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/627)

## v2.0.0 (May 16, 2022)

- Pin versions of pwa-kit-\* packages [#577](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/577)
- Add typescript-minimal and typescript-minimal-test-project presets [#574](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/574)
- Drop node 12 support for [#589](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/589)
- Fix generator log [#571](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/571)
- Fix incorrect site related values when generating without use of a preset [#470](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/470)
- Support Multi-site implementation using dynamic config [#469](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/469)
- Add verbose flag to generator [#463](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/463)
- Environment Specific Configuration Support [#477](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/447)

## v1.5.0 (Mar 17, 2022)

- Node warnings with more readable Node versions [#410](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/410)
- Fix project generation on Windows when using WSL [#385](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/385)
- Show warning when using incompatible node version [#384](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/384)
- Update App Generator questions copy and slugify Project Name as the Project Id [#374](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/374)

## v1.4.0 (Jan 27, 2022)

- Add a demo project option that produces a project with our demo sandbox presets [#322](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/322)
- Generate `test-project` with the correct Einstein's site id [#285](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/285)
- Generator creates a project configured to use a single-locale [#325](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/325)

## v1.3.0 (Jan 06, 2022)

## v1.1.0 (Sep 27, 2021)

- Add a hello world app option for testing purposes. [#82](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/82)

## v1.0.0 (Sep 08, 2021)

- PWA Kit General Avaliability and open source. 🎉
