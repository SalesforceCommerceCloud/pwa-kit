## v3.22.1 (Dec 18, 2026)
- Pin webpack to 5.113.0 to avoid a production minifier regression in webpack 5.114.0 that corrupts server-rendered HTML and bootstrap JSON (pages render `[object Object]`). [#4171](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4171)

## v3.22.0 (Nov 10, 2026)
- Fix `pwa-kit-dev push` masking unrelated errors (e.g. `400`/`404`/`500`) as Managed Runtime maintenance mode. Because MRT stamps the `X-MRT-Read-Only` header on every response during a read-only window, the maintenance message now additionally requires an HTTP `503` status, so non-maintenance failures surface their real cause. [#4080](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/4080)
## v3.21.0 (Oct 08, 2026)
- `pwa-kit-dev push` now detects Managed Runtime read-only (maintenance) mode via the `X-MRT-Read-Only` response header and fails with an actionable message pointing to the MRT status page, instead of a generic HTTP error.
## v3.20.0 (Aug 12, 2026)
- The dev server's `app.sendMetric()` is now a backwards-compatible no-op, following removal of custom per-request CloudWatch metrics in `pwa-kit-runtime`.
## v3.19.0 (Jul 13, 2026)
- Add TextEncoder polyfill alongside existing TextDecoder in Jest test environment setup (setup-jest.js). Required for complete AWS SDK 3.x's @smithy/core CBOR support (both encode and decode paths) used by mrt-utilities 0.2.2+. [#3917](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3917)
- **Security**: Add TextDecoder polyfill to Jest test environment setup (setup-jest.js). Required for AWS SDK 3.x's @smithy/core CBOR encoding used by mrt-utilities 0.2.2+. Ensures template tests run successfully with the upgraded AWS SDK dependency. [#3911](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3911)
- Fix babel-loader exclude regex on Windows where unescaped backslashes created broken escape sequences [#3840](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3840)

## v3.18.1 (May 21, 2026)

## v3.18.0 (May 07, 2026)
- Add option to keep original User Agent header in proxy requests [#3798](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3798)
- WIP: Add support for HttpOnly session cookies [#3804](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3804)
- Add `createLocalMrtDataStoreProvider` in `src/utils/mrt-data-store-local-provider.js` for local MRT Data Store defaults (`PWAKIT_MRT_DATA_STORE_DEFAULTS`, `PWAKIT_MRT_DATA_STORE_WARN_ON_MISSING`), loaded dynamically from `@salesforce/pwa-kit-runtime` when DynamoDB is not configured. [#3787](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3787)
- **Removed Data Store Code**: Removed `mrt-data-store-local-provider.js` and related code. Local data store implementation now lives in `@salesforce/mrt-utilities@0.1.6+` and is loaded via conditional exports. This package is now purely focused on build and development tooling. [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811)
- **Webpack Configuration**: Added `dev-data-store` to webpack's `conditionNames` in development mode to enable mrt-utilities conditional export resolution. [#3811](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3811)

## v3.17.1 (Mar 20, 2026)
- Add base path prefix to support multiple MRT environments under 1 domain [#3614](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3614)

## v3.17.0 (Mar 12, 2026)
- Add Page Designer Design CSS Support [#3727](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3727)
- Update jest, archiver and remove rimraf dependencies [#3663](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3663)
- Add Node 24 support, remove legacy `url` module import. Drop Node 16 support [#3652](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3652)

## v3.16.0 (Feb 12, 2026)

## v3.15.0 (Dec 17, 2025)

## v3.14.0 (Nov 04, 2025)

## v3.13.0 (Sep 25, 2025)
- Exclude opentelemetry packages from client side bundling [#3133](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3133)
- Add @h4ad/serverless-adapter to jest config [#3325](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/3325)

## v3.12.0 (Sep 04, 2025)
- Add support for environment level base paths on /mobify routes [#2892](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2892)

## v3.11.0 (Jul 22, 2025)

## v3.10.0 (May 22, 2025)
- Support source map for both client and server on MRT [#240](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2240)
- Fix dependencies vulnerabilities [#2338](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2338)

## v3.9.2 (Mar 07, 2025)
- Update PWA-Kit SDKs to v3.9.2 [#2304](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2304)

## v3.9.1 (Mar 05, 2025)
- Update PWA-Kit SDKs to v3.9.1 [#2301](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2301)

## v3.9.0 (Feb 18, 2025)
- Support Node 22 [#2218](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2218) 
- Set minimum target node version [#2241](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/2241)

## v3.8.0 (Oct 28, 2024)

## v3.7.0 (Aug 07, 2024)

## v3.6.0 (Jun 25, 2024)

## v3.5.1 (Apr 17, 2024)

- Update SLAS private proxy path [#1752](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1752)

## v3.5.0 (Apr 15, 2024)

- Add Support for SLAS private flow [#1722](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1722)

## v3.4.0 (Jan 19, 2024)

- Add support for node 20 [#1612](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1612)

## v3.3.0 (Dec 08, 2023)

- Update engine compatibility to include npm 10 [#1597](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1597)
- Improve `pwa-kit-dev start` command to accept CLI arguments for babel-node that get passed as CLI args to `pwa-kit-dev start` [#1591](https://github.com/SalesforceCommerceCloud/pwa-kit/issues/1591)
- Bugfix for TS not loading in typescript minimal project `ssr.js` [#1591](https://github.com/SalesforceCommerceCloud/pwa-kit/issues/1591)
- Add `source-map-loader` plugin to webpack configuration. [#1535](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1535)
- Only use source maps in server when `inspect` flag is being used. [#1535](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1535)

## v3.2.0 (Nov 03, 2023)

## v3.1.1 (Sep 21, 2023)

- Bugfix: resolve performance issue due to webpack stats [#1418](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1418)

- Added a new `--wait` flag to the `push` command. When `--target` is specified, setting the `--wait` flag will cause the script to exit after the triggered deployment has completed, rather than after the bundle has been pushed.

## v3.1.0 (Jul 26, 2023)

- Allow setting cookies using the `MRT_ALLOW_COOKIES` environment variable [#1318](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1318)
- Send package versions as bundle metadata [#1354](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1354)
- Fix loading screen sometimes hanging on refresh [#1370](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1370)
- Avoid an error when using `pwa-kit-dev` outside a directory with a `package.json` file if the command does not require one [#1376](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1376) [#1380](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1380)

## v3.0.0 (Jun 15, 2023)

- Package name changed to `@salesforce/pwa-kit-dev`
- Added Template Extensibility feature in `@salesforce/pwa-kit-dev`, follow the [upgrade guide](https://developer.salesforce.com/docs/commerce/pwa-kit-managed-runtime/guide/upgrade-to-v3.html)
- Update engines to drop npm 7, and requires Node to start from version 16.11 [#1166](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1166)

## Older Versions Without Namespace

The older versions below were published without the `@salesforce` namespace.

## v2.7.1 (May 11, 2023)

- Fix static file serving [#1196](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1196)
- Add suffix to SSR build files [#1157](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1157)
- Mitigate local dev memory leaks [#1155](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1155)
- Minor performance improvements [#974](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/974)
- Fix getConfig referencing config from incorrect location [#1049](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/1049)
- Moved the MRT reference app to the SDKs, so that we can verify eg. Node support [#966](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/966)

## v2.7.0 (Mar 03, 2023)

- Add explicit `ws` dependency [#865](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/865)

## v2.6.0 (Jan 25, 2023)

- Upgrade prettier to v2 [#926](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/926)
- Security package updates

## v2.5.0 (Jan 05, 2023)

- Logging cid from res header instead of req in local development [#821](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/821)

## v2.4.0 (Dec 01, 2022)

- Add `tail-logs` command [#789](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/789)
- Upgrade minimatch [#793](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/793)

## v2.3.0 (Oct 27, 2022)

- Minimize "Module not found" error during webpack rebuild, whenever a package dependency is being updated/built [#722](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/722)
- Update minimatch [#793](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/793)

## v2.2.0 (Aug 25, 2022)

- Added option to specify where/from the credentials can be saved/read [#647](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/647)

## v2.1.0 (Jul 05, 2022)

- Disable the error overlay on hot-reload[#656](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/656/)
- Introduce client-side hot module replacement. [#630](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/630)
- Add support for a custom build directory to `pwa-kit-dev build`. [#628](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/628)
- Replace `Mobify` references/links with proper PWA Kit values. [#619](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/619)

## v2.0.0 (May 16, 2022)

- Drop node 12 support for [#589](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/589)
- Implement dev server serveStaticFile [#580](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/580)
- Improve test coverage [#550](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/550)
- Make the createApp API idiomatic for Express, fix service-worker loading. [#536](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/536)
- Remove lodash and bluebird. [#534](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/534)
- Allow pass thru cli options for test command [#537](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/537)
- Ensure we copy the `package.json` file into the build folder. Also move logic for copying config files into the build script from the webpack config [#524](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/524)
- Loading page: avoid seeing infinite reloads [#532](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/532)
- Remove legacy remote proxy, which allowed remote environments to use proxy configs in package.json [#425](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/425)
- Fix source maps cannot be found when debugging the server [#526](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/526)
- Generate different reports for different bundles [#508](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/508)
- Allow custom webpack config in projects [#462](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/462)
- Hide webpack performance warnings [#471](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/471)
- Support Multi-site implementation using dynamic config [#469](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/469)
- Loading screen [#473](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/473)
- Service worker loading for dev server [#464](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/464)
- Environment Specific Configuration Support [#477](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/447)
- Remove Webpack PwaKitConfigPlugin [#443](https://github.com/SalesforceCommerceCloud/pwa-kit/pull/443)
