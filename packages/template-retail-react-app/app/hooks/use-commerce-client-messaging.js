/*
 * Copyright (c) 2025, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {useEffect, useRef} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {
    COMMERCE_CLIENT_PAGE_CONTEXT_KEY,
    getCommerceClientPageContext
} from '@salesforce/retail-react-app/app/hooks/use-commerce-client-page-context'
import {
    DEFAULT_COMMERCE_CLIENT_CAPABILITIES_VERSION,
    DEFAULT_COMMERCE_CLIENT_COMPONENT_CONFIG,
    DEFAULT_COMMERCE_CLIENT_ELEMENT_ID
} from '@salesforce/retail-react-app/app/constants'

const onClient = typeof window !== 'undefined'

// pageContext.set() validates its argument and throws on a context it rejects;
// for example, bundles older than 1.68.0 don't know the category page's `plp`
// type. The bundle is whichever version the site configures, so a rejection
// mustn't break the storefront. While syncing on navigation, set() runs inside
// a synchronous query-cache listener, where a throw reaches the app-level error
// boundary; while seeding at injection, a throw stops the widget from mounting.
// So log the rejection, and clear the widget's context so the agent doesn't
// answer about the previous page.
const setWidgetPageContext = (pageContext, context) => {
    try {
        pageContext.set(context)
    } catch (error) {
        const hint =
            context.type === 'plp' ? ' (category context needs cc_cdnVersion >= 1.68.0)' : ''
        console.error(`Commerce Client rejected ${context.type} page context${hint}`, error)
        pageContext.clear()
    }
}

const isTranslationCatalog = (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Injects the Commerce Client messaging widget into the page using the global
 * `window.CimulateMessaging.injectMessagingWidget` exposed by the messaging
 * UMD bundle (messaging.umd.js).
 *
 * The function is defensive: it returns `false` (and logs) when not running on
 * the client or when the messaging bundle has not loaded yet, so callers can
 * safely retry.
 *
 * @param {Object} options - Widget injection options
 * @param {string} [options.elementId] - DOM element id to render the widget into
 * @param {string} options.scrt2Url - SCRT2 instance URL for Salesforce messaging
 * @param {string} options.orgId - Salesforce organization ID
 * @param {string} options.esDeveloperName - Embedded Service developer name
 * @param {string} [options.capabilitiesVersion] - Embedded Messaging capabilities version (defaults to '66')
 * @param {boolean} [options.enableEscalationToAgent=true] - Whether shoppers can escalate to a human agent
 * @param {boolean} [options.enableDownloadTranscript=true] - Whether shoppers can download the chat transcript
 * @param {boolean} [options.enableImageUpload=false] - Whether shoppers can upload images in the chat
 * @param {boolean} [options.enableOrderTracking] - Forwarded as `messagingConfig.enableOrderTracking` when set; shows the order lookup form and order status blocks. Omitted when undefined so the widget's own default (off) applies
 * @param {boolean} [options.enableFeedback=false] - Whether shoppers see thumbs up/down feedback controls under the newest Agentforce reply. Commerce Client bundles older than 1.67.0 ignore it
 * @param {boolean} [options.enablePageContext] - Opt in to widget-owned page-context snapshots and transport
 * @param {Object} [options.initialPageContext] - Resolved PDP context seeded through the public API before widget mount
 * @param {Object} [options.routingAttributes] - Optional Agentforce routing attributes
 * @param {string} [options.logoUrl] - URL of the logo shown in the widget
 * @param {string} [options.headerText] - Header text shown at the top of the widget
 * @param {string} [options.disclaimerMarkdown] - Markdown disclaimer shown in the widget (supports links/basic markdown)
 * @param {Object} [options.searchConfig] - Search input configuration for the widget
 * @param {string} [options.searchConfig.placeholder] - Placeholder text for the search input
 * @param {string} [options.searchConfig.buttonLabel] - Label for the search button
 * @param {string} [options.searchConfig.buttonType] - Search button style (e.g. 'icon', 'text', 'icon-text')
 * @param {string} [options.searchConfig.buttonIconUrl] - URL of the icon shown on the search button
 * @param {string} [options.globalClassName] - Custom class added to widget elements for CSS specificity
 * @param {boolean} [options.isDevelopment] - When true, logs widget events to the console
 * @param {Object} [options.componentConfig] - Partial component config merged over the defaults
 * @param {Object} [options.theme] - Theme recipe passed through to the widget (the SDK resolves preset defaults internally)
 * @param {string} [options.overridesUrl] - URL to customer's component override script (sets window.CimulateOverrides)
 * @param {Object} [options.overrides] - Inline map of override keys (e.g. `ProductTile`) to registered custom element tag names. The widget takes a single override source, so callers should pass this or `overridesUrl`, not both
 * @param {Object} [options.headerConfig] - Header styling config forwarded as `headerConfig` (e.g. `logoUrl`, `headerText`, `headerBackgroundColor`, `headerTextColor`, `headerTextFontSize`, `headerTextFontWeight`, `headerTextFontFamily`, `headerTextTextAlign`)
 * @param {Object} [options.suggestionButtonConfig] - Suggestion-button config forwarded as `suggestionButtonConfig` (`icon`: 'sparkle' | 'plus' | 'paper-plane', `iconPosition`: 'left' | 'right')
 * @param {string} [options.messageAlignment] - Message-list alignment forwarded as `messageAlignment` ('start' | 'end')
 * @param {boolean} [options.autoScroll] - Forwarded as `autoScroll` when set; auto-scrolls to the newest message. Omitted when undefined so the widget's own default applies
 * @param {boolean} [options.openLinksInNewTab] - Forwarded as `openLinksInNewTab` when set; opens links rendered by the widget in a new tab. Omitted when undefined so the widget's own default applies
 * @param {function} [options.onNavigate] - Storefront router callback forwarded as `onNavigate`. The widget calls this on an unmodified same-origin product/checkout/markdown click so the host can `history.push` instead of a full page load. Omitted when not a function
 * @param {boolean} [options.showProductDescription] - Forwarded as `showProductDescription` when set; shows the product description on product tiles. Omitted when undefined so the widget's own default applies
 * @param {boolean} [options.showProductCaptions] - Forwarded as `messagingConfig.showProductCaptions` when set; shows product captions in the recommendation carousel. Omitted when undefined so the widget's own default applies
 * @param {Object} [options.promptsConfig] - Prompts-extension config forwarded as `promptsConfig`. The extension mounts into a merchant-supplied `elementId` and needs `isOpen`/`isInline`/`elementId`; other fields (e.g. `staticQuestions`, `promptsDisplay`) are optional
 * @param {string} [options.locale] - BCP-47 locale used by the widget translation catalog
 * @param {Object} [options.translations] - Optional full or partial widget translation catalog
 * @param {Object} [options.translationOverrides] - Optional merchant overrides layered over the active catalog
 * @returns {boolean} True when the widget injection was invoked, false otherwise
 */
const injectCommerceClientWidget = ({
    elementId = DEFAULT_COMMERCE_CLIENT_ELEMENT_ID,
    scrt2Url,
    orgId,
    esDeveloperName,
    capabilitiesVersion = DEFAULT_COMMERCE_CLIENT_CAPABILITIES_VERSION,
    enableEscalationToAgent = true,
    enableDownloadTranscript = true,
    enableImageUpload = false,
    enableFeedback = false,
    initialPageContext,
    routingAttributes,
    logoUrl,
    headerText,
    disclaimerMarkdown,
    searchConfig,
    globalClassName,
    isDevelopment = false,
    componentConfig,
    theme,
    overridesUrl,
    overrides,
    headerConfig,
    suggestionButtonConfig,
    messageAlignment,
    autoScroll,
    openLinksInNewTab,
    onNavigate,
    showProductDescription,
    showProductCaptions,
    promptsConfig,
    enableOrderTracking,
    enablePageContext,
    cartTransport,
    storefrontCartPageUrl,
    locale,
    translations,
    translationOverrides
} = {}) => {
    if (!onClient) return false

    try {
        const commerceClient = window.CimulateMessaging
        if (!commerceClient || typeof commerceClient.injectMessagingWidget !== 'function') {
            console.error(
                'Commerce Client messaging bundle is not available. Ensure messaging.umd.js has loaded before injecting the widget.'
            )
            return false
        }

        const messagingConfig = {
            scrt2Url,
            orgId,
            esDeveloperName,
            capabilitiesVersion,
            enableEscalationToAgent,
            enableDownloadTranscript,
            enableImageUpload,
            enableFeedback
        }
        if (routingAttributes && typeof routingAttributes === 'object') {
            messagingConfig.routingAttributes = routingAttributes
        }
        if (typeof showProductCaptions === 'boolean') {
            messagingConfig.showProductCaptions = showProductCaptions
        }
        if (typeof enableOrderTracking === 'boolean') {
            messagingConfig.enableOrderTracking = enableOrderTracking
        }
        if (typeof enablePageContext === 'boolean') {
            messagingConfig.enablePageContext = enablePageContext
        }
        if (enablePageContext === true) {
            const pageContext = commerceClient.eventHandlers?.pageContext
            if (
                typeof pageContext?.set !== 'function' ||
                typeof pageContext?.clear !== 'function'
            ) {
                console.error(
                    'Commerce Client PDP context requires a messaging bundle with the public pageContext.set/clear API (use >= 1.53.0).'
                )
                // Keep chat available without page context on unsupported bundles.
                messagingConfig.enablePageContext = false
            } else if (initialPageContext) {
                // Seed synchronously. Passing messagingConfig.initialPageContext
                // would let the widget's asynchronous React mount replay an old
                // snapshot after a subsequent storefront navigation/set/clear.
                setWidgetPageContext(pageContext, initialPageContext)
            } else {
                // The bundle may retain proxy state from an earlier mount.
                pageContext.clear()
            }
        }

        if (cartTransport === 'direct') {
            messagingConfig.cartTransport = 'direct'
            if (storefrontCartPageUrl) messagingConfig.storefrontCartPageUrl = storefrontCartPageUrl
        }

        commerceClient.injectMessagingWidget({
            elementId,
            mode: 'messaging',
            messagingConfig,
            ...(logoUrl ? {logoUrl} : {}),
            ...(headerText ? {headerText} : {}),
            ...(disclaimerMarkdown ? {disclaimerMarkdown} : {}),
            ...(searchConfig && typeof searchConfig === 'object' ? {searchConfig} : {}),
            ...(globalClassName ? {globalClassName} : {}),
            isDevelopment,
            componentConfig: {
                ...DEFAULT_COMMERCE_CLIENT_COMPONENT_CONFIG,
                ...componentConfig,
                options: {
                    ...DEFAULT_COMMERCE_CLIENT_COMPONENT_CONFIG.options,
                    ...componentConfig?.options
                }
            },
            theme,
            ...(locale ? {locale} : {}),
            ...(isTranslationCatalog(translations) ? {translations} : {}),
            ...(isTranslationCatalog(translationOverrides) ? {translationOverrides} : {}),
            ...(overridesUrl ? {overridesUrl} : {}),
            ...(overrides && typeof overrides === 'object' ? {overrides} : {}),
            ...(headerConfig && typeof headerConfig === 'object' ? {headerConfig} : {}),
            ...(suggestionButtonConfig && typeof suggestionButtonConfig === 'object'
                ? {suggestionButtonConfig}
                : {}),
            ...(messageAlignment ? {messageAlignment} : {}),
            ...(typeof autoScroll === 'boolean' ? {autoScroll} : {}),
            ...(typeof openLinksInNewTab === 'boolean' ? {openLinksInNewTab} : {}),
            ...(typeof onNavigate === 'function' ? {onNavigate} : {}),
            ...(typeof showProductDescription === 'boolean' ? {showProductDescription} : {}),
            ...(promptsConfig && typeof promptsConfig === 'object' ? {promptsConfig} : {})
        })
        return true
    } catch (err) {
        console.error('Error injecting Commerce Client messaging widget: ', err)
        return false
    }
}

/**
 * Custom hook that injects the Commerce Client messaging widget once the
 * messaging UMD bundle has finished loading. The widget is injected a single
 * time for the lifetime of the component to avoid duplicate widgets.
 *
 * @param {Object} scriptLoadStatus - Status of the messaging bundle script load
 * @param {boolean} scriptLoadStatus.loaded - Whether the script finished loading
 * @param {boolean} scriptLoadStatus.error - Whether the script failed to load
 * @param {Object} options - Widget injection options. See {@link injectCommerceClientWidget}.
 */
const useCommerceClientMessaging = (scriptLoadStatus, options = {}) => {
    const hasInjectedRef = useRef(false)
    const queryClient = useQueryClient()
    const lastContextRef = useRef()

    useEffect(() => {
        if (!scriptLoadStatus?.loaded || scriptLoadStatus?.error) {
            return
        }

        const syncPageContext = (forceClear = false) => {
            if (!hasInjectedRef.current || options.enablePageContext !== true) return
            const context = getCommerceClientPageContext(queryClient)
            const contextKey = JSON.stringify(context)
            if (lastContextRef.current === contextKey && (context || !forceClear)) return
            const pageContext = window.CimulateMessaging?.eventHandlers?.pageContext
            if (typeof pageContext?.set !== 'function' || typeof pageContext?.clear !== 'function')
                return
            if (context) {
                setWidgetPageContext(pageContext, context)
            } else {
                pageContext.clear()
            }
            lastContextRef.current = contextKey
        }

        if (!hasInjectedRef.current) {
            // Read the cache at injection time: PDP layout effects can publish after
            // this sibling rendered, before its passive effect gets to mount the widget.
            const context = getCommerceClientPageContext(queryClient)
            const didInject = injectCommerceClientWidget({...options, initialPageContext: context})
            if (didInject) {
                hasInjectedRef.current = true
                lastContextRef.current = JSON.stringify(context)
            }
        }
        if (options.enablePageContext !== true) return
        syncPageContext()

        // Cache notifications are synchronous, so navigation clears/updates the
        // widget before another shopper turn can read it. No widget remount needed.
        return queryClient.getQueryCache().subscribe((event) => {
            if (
                event.type === 'updated' &&
                event.query.queryKey[0] === COMMERCE_CLIENT_PAGE_CONTEXT_KEY[0]
            ) {
                // Another widget integration can set context after we last cleared it.
                syncPageContext(true)
            }
        })
    }, [scriptLoadStatus, options, queryClient])
}

export default useCommerceClientMessaging
export {injectCommerceClientWidget}
