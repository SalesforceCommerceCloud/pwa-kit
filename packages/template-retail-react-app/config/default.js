/*
 * Copyright (c) 2021, salesforce.com, inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const sites = require('./sites.js')
const {parseSettings, validateOtpTokenLength} = require('./utils.js')

module.exports = {
    app: {
        // MRT Data Store (opt-in): when true, SSR resolves prefs and serializes `__MRT_DATA_STORE__` in
        // `#mobify-data`; when false, that key is omitted. See `isMrtDataStoreEnabled` in pwa-kit-runtime.
        // Set `PWAKIT_MRT_DATA_STORE_ENABLED=true|false` to override without editing files.
        // Local dev without DynamoDB: use `MRT_DATA_STORE_DEFAULTS` (JSON map of full DAL keys → objects)
        // and optional `MRT_DATA_STORE_WARN_ON_MISSING=false`. Local data store provided by
        // @salesforce/mrt-utilities via conditional exports (automatic in development mode).
        // Demo page + scripted env: `npm run start:mrt-data-store-demo` in this package, route `/demo/mrt-data-store`.
        mrtDataStore: {
            enabled: false
        },
        commerceAgent: parseSettings(process.env.COMMERCE_AGENT_SETTINGS) || {
            enabled: 'false',
            askAgentOnSearch: 'false',
            embeddedServiceName: '',
            embeddedServiceEndpoint: '',
            scriptSourceUrl: '',
            scrt2Url: '',
            salesforceOrgId: '',
            commerceOrgId: '',
            siteId: '',
            enableConversationContext: 'false',
            conversationContext: [],
            // Widget provider: 'miaw' (default, Salesforce Embedded Messaging) or
            // 'commerce-client' (Commerce Client widget). Selecting 'commerce-client' uses the
            // fields below instead of the MIAW embedded-service fields above.
            provider: 'miaw',
            // Cimulate CDN version of the Commerce Client messaging UMD bundle (e.g.
            // '1.18.0'). Resolved into
            // https://cdn.search.cimulate.ai/copilot-widget/<version>/messaging.umd.js.
            // Only used when provider === 'commerce-client'.
            cc_cdnVersion: '',
            // Opt-in direct basket controls require Commerce Client 1.58.1 or newer.
            // Typed chat continues through the agent in either mode.
            cc_cartTransport: 'agent',
            // Optional merchant-owned embeddable cart; Cart override takes precedence.
            cc_storefrontCartPageUrl: '',
            // Optional explicit bundle URL. Overrides cc_cdnVersion when set; use for local
            // dev (http://localhost:...) or an SFCC self-hosted bundle.
            commerceClientScriptSourceUrl: '',
            // Embedded Service developer name for the Commerce Client widget. Falls back
            // to embeddedServiceName when not set.
            cc_esDeveloperName: '',
            // Header text shown at the top of the Commerce Client widget.
            cc_headerText: '',
            // Markdown disclaimer shown in the Commerce Client widget. Supports links and
            // basic markdown (e.g. 'This is AI. See [details](https://example.com).').
            cc_disclaimerMarkdown: '',
            // When 'true' (default) the widget renders as a full-height side panel
            // docked to the configured corner; when 'false' it renders as a standard
            // floating corner dialog. Forwarded to the widget as `dialogFullHeight`.
            cc_dialogFullHeight: 'true',
            // Width of the side panel when cc_dialogFullHeight is 'true'.
            cc_dialogWidth: '420px',
            // Corner the widget docks to: 'bottom-left' or 'bottom-right' (default).
            // Forwarded to the widget as `dialogPosition`.
            cc_widgetPosition: 'bottom-right',
            // When 'true', a floating action button is rendered at cc_widgetPosition.
            // Clicking it opens the Commerce Client shopping agent. Defaults to 'false'.
            cc_showFab: 'false',
            // When 'true', storefront content shifts aside for the open side panel
            // instead of being overlaid by it. Handled template-side by
            // useCommerceClientPagePush; needs an enabled agent on a full-height
            // dialog widget (cc_dialogFullHeight 'true') and `lg`+ width.
            cc_pagePush: 'false',
            // Optional URL of a logo shown in the widget, forwarded as `logoUrl`.
            cc_logoUrl: '',
            // When 'true', the widget opens automatically as the page loads. Forwarded
            // to the widget as `componentConfig.isOpen`. Defaults to 'false'.
            cc_isOpen: 'false',
            // When 'true', the widget logs its events to the console. Forwarded to the
            // widget as `isDevelopment`. Defaults to 'false'.
            cc_isDevelopment: 'false',
            // When 'true', shoppers can escalate the conversation to a human agent.
            // Forwarded as `messagingConfig.enableEscalationToAgent`. Defaults to 'false'.
            cc_enableEscalationToAgent: 'false',
            // When 'true' (default), shoppers can download the chat transcript.
            // Forwarded as `messagingConfig.enableDownloadTranscript`.
            cc_enableDownloadTranscript: 'true',
            // When 'true', shoppers can upload images in the chat. Requires a
            // Commerce Client bundle that supports image upload (cc_cdnVersion
            // >= 1.44.0) plus the backend file-upload prerequisites; app/ssr.js
            // already allows the blob:/data: img-src the previews need. See the
            // CHANGELOG entry for details. Forwarded as
            // `messagingConfig.enableImageUpload`. Defaults to 'false'.
            cc_enableImageUpload: 'false',
            // When 'true', shoppers can rate the newest Agentforce reply with a
            // thumbs up or down and a quick reason. Requires a Commerce Client
            // bundle that supports feedback (cc_cdnVersion >= 1.67.0); older
            // bundles ignore it. Ratings go to the same SCRT2 host as the chat,
            // so the CSP needs no change. Forwarded as
            // `messagingConfig.enableFeedback`. Defaults to 'false'.
            cc_enableFeedback: 'false',
            // Opt in to PDP and results-page context on shopper turns. Requires messaging.umd.js >= 1.53.0
            // for the commerce_agent_context envelope, context chips, and local dividers.
            // Uses public pageContext.set/clear, including seeding before widget mount,
            // and enables the shopper-agent handoff to prime product context.
            // Product rows require a messaging bundle with SRP-8 support. Category pages without a
            // search query send `plp` context, which needs messaging.umd.js >= 1.68.0; older bundles
            // reject it, so those pages send no context.
            // Forwarded as messagingConfig.enablePageContext; the widget defaults to false.
            cc_enablePageContext: 'false',
            // Optional URL to customer's component override script. Must use HTTPS;
            // a non-HTTPS or malformed URL is dropped and the widget keeps its defaults.
            // The script defines Web Components that replace default product cards, carousels,
            // and custom action payloads. See Commerce Client override documentation.
            // This origin is added to the `script-src` CSP directive in app/ssr.js, otherwise
            // the browser blocks the script before it can register window.CimulateOverrides.
            // Serving the script from a host other than the one configured here (for example
            // when the URL varies per environment) means adding that hostname to `script-src`
            // in app/ssr.js yourself.
            cc_overridesUrl: ''
            // Optional: pass `cc_searchConfig` (object) via COMMERCE_AGENT_SETTINGS
            // to customize the widget search input. Forwarded to the widget as
            // `searchConfig`: { placeholder, buttonLabel, buttonType, buttonIconUrl }.
            // Theme recipe for the Commerce Client widget. The SDK resolves preset
            // defaults, trait overrides (density, shape, elevation), and token
            // overrides internally. Flat legacy fields (primaryColor, etc.) are
            // still accepted for backward compatibility. Pass via
            // COMMERCE_AGENT_SETTINGS to override; e.g.
            //   { "preset": "commerce", "density": "comfortable", "shape": "round", "elevation": "raised" }
            // cc_theme: { preset: 'legacy', density: 'compact', shape: 'sharp', elevation: 'flat' },
            // Optional: pass `cc_routingAttributes` (object) via COMMERCE_AGENT_SETTINGS to
            // forward Agentforce routing attributes to the widget as `routingAttributes`.
            // Always augmented with `clientVersion` (from `cc_cdnVersion`) and
            // `isCartMgmtSupported` (`'true'`/`'false'`, default `'false'`) for backend gating.
            // Optional: pass `cc_overrides` (object) via COMMERCE_AGENT_SETTINGS to map widget
            // override keys (e.g. `ProductTile`) to custom element tag names, such as
            // {"ProductTile": "my-product-tile"}. Forwarded to the widget as `overrides`. The
            // elements must already be registered with customElements.define() before the widget
            // injects. Mutually exclusive with `cc_overridesUrl` — set one or the other, not
            // both; when both are set `cc_overrides` wins and the URL is ignored.
            // Optional: pass `cc_headerConfig` (object) via COMMERCE_AGENT_SETTINGS to style the
            // widget header. Forwarded to the widget as `headerConfig` (e.g. `logoUrl`,
            // `headerText`, `headerBackgroundColor`, `headerTextColor`, `headerTextFontSize`,
            // `headerTextFontWeight`, `headerTextFontFamily`, `headerTextTextAlign`).
            // Optional: pass `cc_suggestionButtonConfig` (object) via COMMERCE_AGENT_SETTINGS to
            // configure suggestion buttons. Forwarded as `suggestionButtonConfig`
            // ({ icon: 'sparkle' | 'plus' | 'paper-plane', iconPosition: 'left' | 'right' }).
            // Optional: pass `cc_messageAlignment` ('start' | 'end') via COMMERCE_AGENT_SETTINGS,
            // forwarded to the widget as `messageAlignment`.
            // Optional: pass `cc_autoScroll` ('true' | 'false') via COMMERCE_AGENT_SETTINGS,
            // forwarded to the widget as the boolean `autoScroll`.
            // Optional: pass `cc_openLinksInNewTab` ('true' | 'false') via COMMERCE_AGENT_SETTINGS,
            // forwarded to the widget as the boolean `openLinksInNewTab`.
            // Optional: pass `cc_showProductDescription` ('true' | 'false') via
            // COMMERCE_AGENT_SETTINGS, forwarded as the boolean `showProductDescription`.
            // Optional: pass `cc_showProductCaptions` ('true' | 'false') via COMMERCE_AGENT_SETTINGS,
            // forwarded as the boolean `messagingConfig.showProductCaptions`.
            // Optional: pass `cc_enableOrderTracking` ('true' | 'false') via COMMERCE_AGENT_SETTINGS,
            // forwarded as the boolean `messagingConfig.enableOrderTracking`. The guest order
            // lookup also needs `cc_capabilitiesVersion` >= '66', or SCRT2 drops the email and ZIP.
            // Optional: pass `cc_promptsConfig` (object) via COMMERCE_AGENT_SETTINGS to configure the
            // prompts extension. Forwarded as `promptsConfig`; requires `isOpen`, `isInline`, and
            // `elementId` to mount, plus optional fields like `staticQuestions` and `promptsDisplay`.
            // Optional: pass `cc_locale` (BCP-47 string) to override the active storefront locale
            // forwarded to the widget. POSIX identifiers such as `fr_FR` are normalized to `fr-FR`.
            // Optional: pass `cc_translations` (object) to supply a widget translation catalog. When
            // present, the widget skips its locale CDN fetch. Use `cc_translationOverrides` (object)
            // for merchant-specific strings layered over the active catalog instead.
            // Apart from cc_locale falling back to the active storefront locale, the optional
            // settings above apply no storefront default — the widget uses its own when omitted.
        },
        url: {
            site: 'path',
            locale: 'path',
            showDefaults: true,
            showBasePath: false,
            interpretPlusSignAsSpace: false
        },
        login: {
            // The length of the token for OTP authentication. Used by passwordless login and reset password.
            // If the env var `OTP_TOKEN_LENGTH` is set, it will override the config value. Valid values are 6 or 8. Defaults to: 8
            tokenLength: validateOtpTokenLength(process.env.OTP_TOKEN_LENGTH),
            passwordless: {
                enabled: true,
                mode: 'callback',
                landingPath: '/passwordless-login-landing',
                callbackURI: '/passwordless-login-callback'
            },
            social: {
                enabled: false,
                idps: ['google', 'apple'],
                redirectURI: process.env.SOCIAL_LOGIN_REDIRECT_URI || '/social-callback'
            },
            resetPassword: {
                mode: 'callback',
                landingPath: '/reset-password-landing',
                callbackURI: '/reset-password-callback'
            },
            registrationVerification: {
                callbackURI: '/registration-verification-callback'
            }
        },
        defaultSite: 'RefArchGlobal',
        siteAliases: {
            RefArch: 'us',
            RefArchGlobal: 'global'
        },
        sites,
        commerceAPI: {
            // Opt matching browser request classes into the Googlebot token-cache workaround.
            // Classify requests via setRequestClass() in app/request-processor.js.
            tokenCacheBusting: {
                enabled: false,
                requestClass: 'bot'
            },
            proxyPath: `/mobify/proxy/api`,
            parameters: {
                clientId: 'c9c45bfd-0ed3-4aa2-9971-40f88962b836',
                notifyClientId: 'cdaa0bde-f866-4bf9-941a-e0fe5076db42',
                organizationId: 'f_ecom_zzrf_001',
                shortCode: 'kv7kzm78',
                siteId: 'RefArchGlobal'
            }
            // Optional: Set the domain for auth cookies to share them across subdomains.
            // If not set, cookies default to the current host.
            // cookieDomain: '.example.com'
        },
        einsteinAPI: {
            host: 'https://api.cquotient.com',
            einsteinId: '1ea06c6e-c936-4324-bcf0-fada93f83bb1',
            // This differs from the siteId in commerceAPIConfig for testing purposes
            siteId: 'aaij-MobileFirst',
            isProduction: false
        },
        dataCloudAPI: {
            appSourceId: '7ae070a6-f4ec-4def-a383-d9cacc3f20a1',
            tenantId: 'g82wgnrvm-ywk9dggrrw8mtggy.pc-rnd'
        },
        // One Click Checkout: When enabled, shoppers using passwordless OTP login can save shipping
        // and payment information for faster checkout in the future. To use, enable the flag and
        // configure private SLAS client. Security safeguards required:
        // 1. Captcha - Protects the passwordless login from bots (e.g., Cloudflare Turnstile).
        // 2. OTP for Email Changes - Verifies identity before an email update, prevents accidental
        //    account lockouts from typos, and prevents unauthorized access to saved payment methods.
        oneClickCheckout: {
            enabled: false
        },
        partialHydrationEnabled: false,
        pages: {
            cart: {
                groupBonusProductsWithQualifyingProduct: true
            },
            maintenancePage: {
                // When true (default), the maintenance page is fetched from the CDN URL below
                // and rendered as-is. Set to false to display the built-in maintenance message.
                sharedMaintenancePage: true,
                cdnUrl: 'https://prd.cmp.cdn.commercecloud.salesforce.com',
                forwardedHost: ''
            }
        },
        storeLocatorEnabled: true,
        guestOrderLookup: {
            enabled: true,
            orderNumberRegex: '^[a-zA-Z0-9-]{6,32}$',
            requestCodeThrottle: {
                windowMs: 60000,
                max: 5
            }
        },
        sharePreview: {
            enabled: true
        },
        multishipEnabled: true,
        embeddedAgent: {
            enabled: false,
            cc_embeddedWidgetCdnVersion: '0.1.0',
            embeddedWidgetSourceUrl: '',
            scrt2Url: '',
            orgId: '',
            esDeveloperName: '',
            placeholder: '',
            persistSession: true,
            enableLogging: false,
            preWarm: true,
            mode: 'inline',
            ...(parseSettings(process.env.EMBEDDED_AGENT_COMMERCE_SETTINGS) || {})
        },
        googleCloudAPI: {
            apiKey: process.env.GOOGLE_CLOUD_API_KEY
        }
    },
    externals: [],
    pageNotFoundURL: '/page-not-found',
    ssrEnabled: true,
    ssrOnly: ['ssr.js', 'ssr.js.map', 'node_modules/**/*.*'],
    ssrShared: [
        'static/ico/favicon.ico',
        'static/robots.txt',
        '**/*.js',
        '**/*.js.map',
        '**/*.json'
    ],
    ssrParameters: {
        ssrFunctionNodeVersion: '24.x',
        // Store the session cookies as HttpOnly for enhanced security.
        enableHttpOnlySessionCookies: false,
        proxyConfigs: [
            {
                host: 'kv7kzm78.api.commercecloud.salesforce.com',
                path: 'api'
            },
            {
                host: 'zzrf-001.dx.commercecloud.salesforce.com',
                path: 'ocapi'
            }
        ]
    }
}
