/*
 * Copyright (c) 2025, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React, {useEffect, useRef, useMemo} from 'react'
import useCommerceClientCart from '@salesforce/retail-react-app/app/hooks/use-commerce-client-cart'
import {
    normalizeCartTransport,
    normalizeCartPageUrl
} from '@salesforce/retail-react-app/app/utils/commerce-client-cart'
import {defineMessage, useIntl} from 'react-intl'
import useScript from '@salesforce/retail-react-app/app/hooks/use-script'
import {
    useAccessToken,
    useCommerceApi,
    useConfig,
    useConfigurations,
    useCustomerType,
    useUsid
} from '@salesforce/commerce-sdk-react'
import PropTypes from 'prop-types'
import {useTheme} from '@salesforce/retail-react-app/app/components/shared/ui'
import useMiaw, {normalizeLocaleToSalesforce} from '@salesforce/retail-react-app/app/hooks/use-miaw'
import useCommerceClientMessaging from '@salesforce/retail-react-app/app/hooks/use-commerce-client-messaging'
import useNavigation from '@salesforce/retail-react-app/app/hooks/use-navigation'
import {
    DEFAULT_COMMERCE_CLIENT_CAPABILITIES_VERSION,
    DEFAULT_COMMERCE_CLIENT_ELEMENT_ID,
    COMMERCE_CLIENT_UI_STATE_EVENT
} from '@salesforce/retail-react-app/app/constants'
import useMultiSite from '@salesforce/retail-react-app/app/hooks/use-multi-site'
import {toStorefrontNavigatePath} from '@salesforce/retail-react-app/app/utils/url'
import {attachAgentProductLinkRouting} from '@salesforce/retail-react-app/app/utils/shopper-agent-product-links'
import {useAppOrigin} from '@salesforce/retail-react-app/app/hooks/use-app-origin'
import {useToast} from '@salesforce/retail-react-app/app/hooks/use-toast'
import {
    endCommerceClientConversation,
    getPersistedCommerceClientOpenState,
    persistCommerceClientOpenState,
    resetEmbeddedMessagingForCommerceSessionChange,
    resolveCommerceClientRoutingAttributes,
    resolveCommerceClientScriptUrl,
    validateCommerceClientAgentSettings
} from '@salesforce/retail-react-app/app/utils/shopper-agent-utils'
import {resolveCommerceClientOverrideOptions} from '@salesforce/retail-react-app/app/utils/commerce-client-overrides'
import {callTokenBridge} from '@salesforce/retail-react-app/app/components/shopper-agent/token-bridge'
import CommerceClientFab from '@salesforce/retail-react-app/app/components/shopper-agent/commerce-client-fab'
import {callAuthLink} from '@salesforce/retail-react-app/app/components/shopper-agent/auth-link-client'

const onClient = typeof window !== 'undefined'

const HTTP_OK = 200

const SESSION_INIT_ERROR_MESSAGE = defineMessage({
    id: 'shopper_agent.error.session_init_failed',
    defaultMessage: 'Something went wrong. Try again.'
})

/**
 * Validates that a URL is from a trusted Salesforce domain.
 *
 * @param {string} url - The URL to validate (e.g., 'https://myorg.salesforce.com/script.js')
 * @returns {boolean} True if the URL is from a trusted Salesforce domain, false otherwise
 * @throws {TypeError} If the URL is invalid and cannot be parsed
 */
const validateSalesforceDomain = (url) => {
    try {
        const urlObj = new URL(url)
        const hostname = urlObj.hostname

        // Check for trusted Salesforce domains
        return (
            hostname.endsWith('.salesforce.com') ||
            hostname.endsWith('.salesforce-scrt.com') ||
            hostname.endsWith('pc-rnd.salesforce-scrt.com') ||
            hostname.endsWith('.pc-rnd.site.com') ||
            hostname.endsWith('.my.site.com')
        )
    } catch {
        return false
    }
}

/**
 * Validates the commerce agent configuration object to ensure all required fields
 * are present and valid before initializing the embedded messaging service.
 *
 * @param {Object} commerceAgent - Commerce agent configuration object
 * @returns {boolean} True if configuration is valid, false otherwise
 * @throws {Error} When configuration validation fails
 */
const validateCommerceAgentSettings = (commerceAgent) => {
    if (!commerceAgent || typeof commerceAgent !== 'object') {
        console.error('Commerce agent configuration must be an object.')
        return false
    }

    const requiredFields = [
        'enabled',
        'askAgentOnSearch',
        'embeddedServiceName',
        'embeddedServiceEndpoint',
        'scriptSourceUrl',
        'scrt2Url',
        'salesforceOrgId',
        'commerceOrgId',
        'siteId'
    ]

    const isValid = requiredFields.every(
        (key) => typeof commerceAgent[key] === 'string' && commerceAgent[key].trim() !== ''
    )

    if (!isValid) {
        console.error('Invalid commerce agent settings.')
        return false
    }

    // Validate optional conversation context properties if present
    if (commerceAgent.enableConversationContext !== undefined) {
        if (typeof commerceAgent.enableConversationContext !== 'string') {
            console.error('enableConversationContext must be a string.')
            return false
        }
    }

    if (commerceAgent.conversationContext !== undefined) {
        if (!Array.isArray(commerceAgent.conversationContext)) {
            console.error('conversationContext must be an array.')
            return false
        }
    }

    // Add domain validation for script URL
    if (commerceAgent.scriptSourceUrl) {
        const isTrustedDomain = validateSalesforceDomain(commerceAgent.scriptSourceUrl)
        if (!isTrustedDomain) {
            console.error('Script URL must be from a trusted Salesforce domain.')
            return false
        }
    }

    return true
}

/**
 * Checks if the shopper agent only runs when explicitly enabled
 * and when executing in a browser environment.
 *
 * @param {string} enabled - String representation of enabled state ('true' or 'false')
 * @returns {boolean} True if enabled is 'true' and running on client, false otherwise
 */
const isEnabled = (enabled) => {
    return enabled === 'true' && onClient
}

/**
 * Internal component that renders the embedded messaging window.
 * This component handles the lifecycle of the Salesforce Embedded Messaging service,
 * including script loading, initialization, event handling, and cleanup.
 *
 * Key responsibilities:
 * - Loads the embedded messaging script using useScript hook
 * - Initializes the MIAW service using useMiaw hook
 * - Sets up prechat fields with current locale, currency, and user context on embedded messaging ready
 * - Calls Core's Token Bridge proxy when a conversation starts (`onEmbeddedMessagingConversationStarted`)
 * - Manages event listeners for messaging lifecycle events
 * - Handles z-index management for maximized chat windows
 * - On guest ↔ registered Commerce session transitions, resets MIAW (FAB) so shoppers start a fresh agent session
 * - Cleans up resources on unmount
 *
 * @param {Object} props - Component props
 * @param {Object} props.commerceAgentConfiguration - Commerce agent configuration object
 * @param {string} props.commerceAgentConfiguration.embeddedServiceName - Name of the embedded service
 * @param {string} props.commerceAgentConfiguration.embeddedServiceEndpoint - Service endpoint URL
 * @param {string} props.commerceAgentConfiguration.scriptSourceUrl - Script source URL
 * @param {string} props.commerceAgentConfiguration.scrt2Url - SCRT2 URL
 * @param {string} props.commerceAgentConfiguration.salesforceOrgId - Salesforce org ID
 * @param {string} props.commerceAgentConfiguration.commerceOrgId - Commerce org ID
 * @param {string} props.commerceAgentConfiguration.siteId - Site identifier
 * @param {string} [props.commerceAgentConfiguration.enableConversationContext] - Enable conversation context feature
 * @param {string[]} [props.commerceAgentConfiguration.conversationContext] - Conversation context data array
 * @param {string} props.domainUrl - The domain URL of the current page
 * @returns {null} This component doesn't render any visible UI, only manages the messaging service
 *
 * @example
 * <ShopperAgentWindow commerceAgentConfiguration={config} domainUrl="https://example.com/current-page" />
 *
 * @since 3.12.0
 * @see {@link useScript} - For script loading functionality
 * @see {@link useMiaw} - For MIAW initialization
 * @see {@link useMultiSite} - For locale and currency information
 * @see {@link useUsid} - For user session identifier
 */
const ShopperAgentWindow = ({commerceAgentConfiguration, domainUrl}) => {
    // Theme hook for z-index management
    const theme = useTheme()

    const {formatMessage} = useIntl()
    const toast = useToast()
    const toastRef = useRef(toast)
    toastRef.current = toast

    // Multi-site hook for locale and currency information
    const {locale} = useMultiSite()

    // Normalize locale to Salesforce language format
    const sfLanguage = normalizeLocaleToSalesforce(locale.id)

    // Destructure configuration for cleaner access
    const {
        embeddedServiceName,
        embeddedServiceEndpoint,
        scriptSourceUrl,
        scrt2Url,
        salesforceOrgId,
        commerceOrgId,
        siteId,
        provider = 'miaw',
        enableConversationContext = 'false',
        conversationContext = [],
        enableAgentFromFloatingButton = 'true'
    } = commerceAgentConfiguration

    // User session identifier hook
    const {usid} = useUsid()
    const {customerType} = useCustomerType()
    const {organizationId, siteId: configSiteId} = useConfig()

    // Fetch my_domain from Shopper Configurations API
    const {data: configurationsData} = useConfigurations({})
    const myDomain = configurationsData?.configurations?.find(
        (config) => config.configurationType === 'globalConfiguration' && config.id === 'my_domain'
    )?.value

    // SLAS access token — needed to call Core's Token Bridge directly.
    const {getTokenWhenReady} = useAccessToken()
    const getTokenWhenReadyRef = useRef(getTokenWhenReady)
    getTokenWhenReadyRef.current = getTokenWhenReady

    const prevCommerceCustomerTypeRef = useRef(undefined)

    /**
     * Reset embedded messaging whenever customerType changes (login, logout, registration).
     * This ensures the chat context is cleared when user authentication state changes.
     *
     * MIAW-only: resetEmbeddedMessagingForCommerceSessionChange() drives
     * window.embeddedservice_bootstrap.userVerificationAPI.clearSession, which
     * exists only for the Salesforce Embedded Messaging (MIAW) provider. The
     * Commerce Client provider re-links its conversation in place instead of
     * clearing the session, so we no-op here for any non-MIAW provider.
     */
    useEffect(() => {
        const prev = prevCommerceCustomerTypeRef.current
        prevCommerceCustomerTypeRef.current = customerType

        // Skip initial mount
        if (prev === undefined) {
            return
        }

        // Reset on any customerType change (login, logout, register) — MIAW only.
        if (prev !== customerType && provider === 'miaw') {
            resetEmbeddedMessagingForCommerceSessionChange()
        }
    }, [customerType, provider])

    const formatMessageRef = useRef(formatMessage)
    formatMessageRef.current = formatMessage

    /** Latest values for embedded messaging handlers (stable window listeners). */
    const embeddedLifecycleRef = useRef({})
    embeddedLifecycleRef.current = {
        siteId,
        localeId: locale.id,
        preferredCurrency: locale.preferredCurrency,
        commerceOrgId,
        usid,
        sfLanguage,
        domainUrl,
        organizationId,
        configSiteId,
        myDomain
    }

    const lastConversationSessionInitRef = useRef(null)

    /**
     * Retrieves conversation context data based on configuration.
     * If conversation context is enabled, returns the array of context values.
     * If disabled or no data available, returns empty array.
     *
     * @returns {Promise<string[]>} Array of conversation context values
     */
    const getConversationContext = async () => {
        try {
            // Check if conversation context is enabled
            if (!enableConversationContext || enableConversationContext !== 'true') {
                return []
            }

            // Check if conversation context data is available and is an array
            if (!Array.isArray(conversationContext)) {
                console.warn('Conversation context is enabled but no valid array data provided')
                return []
            }

            // Return the conversation context array directly
            return conversationContext
        } catch (error) {
            console.error('Error retrieving conversation context:', error)
            return []
        }
    }

    /**
     * Sends conversation context data to the embedded messaging iframe.
     * Includes proper error handling and null checks for iframe elements.
     *
     * @param {string} type - Message type to send
     * @param {Object} payload - Data payload to send
     */
    const sendConversationContext = (type, payload = {}) => {
        try {
            const embeddedMessagingFrame = document.querySelector('div.embedded-messaging iframe')

            if (!embeddedMessagingFrame) {
                console.warn('Embedded messaging iframe not found')
                return
            }

            if (!embeddedMessagingFrame.src) {
                console.warn('Embedded messaging iframe has no source URL')
                return
            }

            const eventData = {
                type,
                payload
            }

            const targetOrigin = new URL(embeddedMessagingFrame.src).origin
            embeddedMessagingFrame.contentWindow.postMessage(eventData, targetOrigin)
        } catch (error) {
            console.error('Error sending conversation context:', error)
        }
    }

    /**
     * Handles incoming MIAW events requesting customer data.
     * Processes conversation context requests and sends appropriate responses.
     *
     * @param {MessageEvent} event - The message event from the iframe
     */
    const handleMiawEvent = async (event) => {
        if (event.source && event.source !== window) {
            try {
                if (event.data.type === 'lwc.getConversationContext') {
                    // Check if conversation context is enabled before making the call
                    if (enableConversationContext && enableConversationContext === 'true') {
                        const conversationContext = await getConversationContext()
                        sendConversationContext('conversational.actualConversationContext', {
                            conversationContext
                        })
                    }
                } else if (event.data.type === 'lwc.getDomainUrl') {
                    // Handle domain URL request
                    sendConversationContext('conversational.domainUrl', {
                        domainUrl
                    })
                }
            } catch (error) {
                console.error('Error handling Miaw event:', error)
            }
        }
    }

    /**
     * Event listener for the MIAW event
     */
    useEffect(() => {
        window.addEventListener('message', handleMiawEvent)
        return () => {
            window.removeEventListener('message', handleMiawEvent)
        }
    }, [])

    /**
     * Register embedded messaging window listeners once. Handlers read latest values from refs so we do not
     * remove/re-add listeners when auth or config updates (which would fight the widget and loop loading).
     */
    useEffect(() => {
        const applyHiddenPrechatFields = () => {
            const bootstrap = window.embeddedservice_bootstrap
            if (!bootstrap?.prechatAPI?.setHiddenPrechatFields) {
                return
            }
            const s = embeddedLifecycleRef.current
            bootstrap.prechatAPI.setHiddenPrechatFields({
                SiteId: s.siteId,
                Locale: s.localeId,
                OrganizationId: s.commerceOrgId,
                UsId: s.usid,
                IsCartMgmtSupported: 'true',
                Currency: s.preferredCurrency,
                Language: s.sfLanguage,
                DomainUrl: s.domainUrl
            })
        }

        const handleEmbeddedMessagingReady = () => {
            applyHiddenPrechatFields()
        }

        // Reset the embedded messaging session and surface a localized error
        // toast. Called from every failure branch of the conversation-started
        // flow so the shopper sees consistent feedback and the next attempt
        // starts from a clean state.
        const failSessionInit = () => {
            resetEmbeddedMessagingForCommerceSessionChange()
            toastRef.current({
                title: formatMessageRef.current(SESSION_INIT_ERROR_MESSAGE),
                status: 'error'
            })
        }

        const handleEmbeddedMessagingConversationStarted = (event) => {
            const {
                organizationId: orgId,
                configSiteId: sid,
                myDomain: domain
            } = embeddedLifecycleRef.current

            if (!orgId || !sid) return

            if (!domain) return

            // Prevents refiring of the event if already call has been done
            const conversationId = event?.detail?.conversationId
            if (!conversationId || typeof conversationId !== 'string' || !conversationId.trim()) {
                return
            }
            const normalizedConversationId = conversationId.trim()
            if (lastConversationSessionInitRef.current === normalizedConversationId) return
            lastConversationSessionInitRef.current = normalizedConversationId

            const getAuthLinkKey =
                window.embeddedservice_bootstrap?.userVerificationAPI?.getAuthLinkKey
            if (typeof getAuthLinkKey !== 'function') {
                console.error('Shopper Agent: getAuthLinkKey is not available')
                return
            }

            getAuthLinkKey()
                .then(async (authLinkKey) => {
                    // Direct callout to Core's Token Bridge via the same-origin
                    // PWA Kit proxy. Replaces the prior postSessionInit SCAPI call.
                    try {
                        // Check if HttpOnly mode is enabled by reading the flag directly
                        // (same source as CommerceApiProvider's enableHttpOnlySessionCookies)
                        const isHttpOnly =
                            typeof window !== 'undefined'
                                ? window.__MRT_ENABLE_HTTPONLY_SESSION_COOKIES__ === 'true'
                                : process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES === 'true'

                        // In non-HttpOnly mode, fetch the access token from localStorage
                        const slasAccessToken = isHttpOnly
                            ? undefined
                            : await getTokenWhenReadyRef.current()

                        const result = await callTokenBridge({
                            authLinkKey,
                            // Only send access token in non-HttpOnly mode (from localStorage)
                            // In HttpOnly mode, server reads from cc-at_{siteId} cookie
                            slasAccessToken,
                            siteId: sid
                        })

                        if (result.status !== HTTP_OK) {
                            const errorCode = result.body?.error || `HTTP_${result.status}`
                            console.error('Token Bridge failed', {
                                status: result.status,
                                error: errorCode
                            })
                            failSessionInit()
                        }
                    } catch (error) {
                        console.error('Token Bridge threw', error)
                        failSessionInit()
                    }
                })
                .catch((error) => {
                    console.error('Shopper Agent: getAuthLinkKey failed', error)
                    failSessionInit()
                })
        }

        const handleEmbeddedMessagingWindowMaximized = () => {
            const zIndex = theme.zIndices.sticky + 1
            const embeddedMessagingFrame = document.body.querySelector(
                'div.embedded-messaging iframe'
            )
            if (embeddedMessagingFrame) {
                embeddedMessagingFrame.style.zIndex = zIndex
            }
        }

        window.addEventListener('onEmbeddedMessagingReady', handleEmbeddedMessagingReady)
        window.addEventListener(
            'onEmbeddedMessagingConversationStarted',
            handleEmbeddedMessagingConversationStarted
        )
        window.addEventListener(
            'onEmbeddedMessagingWindowMaximized',
            handleEmbeddedMessagingWindowMaximized
        )

        return () => {
            window.removeEventListener('onEmbeddedMessagingReady', handleEmbeddedMessagingReady)
            window.removeEventListener(
                'onEmbeddedMessagingConversationStarted',
                handleEmbeddedMessagingConversationStarted
            )
            window.removeEventListener(
                'onEmbeddedMessagingWindowMaximized',
                handleEmbeddedMessagingWindowMaximized
            )
        }
        // All dynamic config/auth values are read from embeddedLifecycleRef inside
        // the handlers, so we only re-register listeners when the z-index token
        // (used directly in the maximize handler's DOM mutation) changes.
    }, [theme.zIndices.sticky])

    // Load the embedded messaging script asynchronously
    const scriptLoadStatus = useScript(scriptSourceUrl)

    // Initialize the embedded messaging service once script is loaded
    useMiaw(
        scriptLoadStatus,
        salesforceOrgId,
        embeddedServiceName,
        embeddedServiceEndpoint,
        scrt2Url,
        locale.id,
        enableAgentFromFloatingButton
    )

    // This component doesn't render visible UI, only manages the messaging service
    return null
}

ShopperAgentWindow.propTypes = {
    /**
     * Commerce agent configuration object containing all necessary settings
     * for initializing and managing the embedded messaging service.
     *
     * @type {Object}
     * @required
     *
     * @property {string} embeddedServiceName - Name of the embedded service deployment
     * @property {string} embeddedServiceEndpoint - URL of the embedded service deployment
     * @property {string} scriptSourceUrl - URL to load the embedded messaging script
     * @property {string} scrt2Url - SCRT2 URL for the embedded messaging service
     * @property {string} salesforceOrgId - Salesforce organization ID
     * @property {string} commerceOrgId - Commerce Cloud organization ID
     * @property {string} siteId - Site identifier
     * @property {string} [enableConversationContext] - Enable conversation context feature ('true' or 'false')
     * @property {string[]} [conversationContext] - Conversation context data array
     */
    commerceAgentConfiguration: PropTypes.object.isRequired,

    /**
     * The domain URL of the current page, used as context for the embedded messaging.
     * This provides the chat agent with information about the current page location.
     *
     * @type {string}
     * @required
     */
    domainUrl: PropTypes.string.isRequired
}

/**
 * Class name added to the Commerce Client widget elements via the widget's
 * `globalClassName` option. Provides a stable hook for targeting the widget
 * (e.g. analytics or optional consumer CSS).
 */
const COMMERCE_CLIENT_GLOBAL_CLASS = 'commerce-client-shopper-agent'

/**
 * Default width of the Commerce Client side panel. Applied through the widget's
 * `componentConfig.options.dialogWidth` option when `cc_dialogFullHeight` is 'true'.
 */
const DEFAULT_COMMERCE_CLIENT_PANEL_WIDTH = '420px'

/**
 * Normalizes an optional storefront boolean config into a real boolean for the
 * widget. Storefront settings arrive as strings ('true'/'false'), but the widget
 * expects actual booleans. Strings are trimmed and lowercased so values like
 * 'True' and ' true ' still match. Returns `undefined` when the value is unset
 * (undefined, null, or blank), so callers can pass it straight through and let the
 * injection hook omit the option — leaving the widget's own default in place rather
 * than forcing `false`.
 *
 * @param {string|boolean|null|undefined} value - Raw config value ('true'/'false'/boolean)
 * @returns {boolean|undefined} `true`/`false` when set, otherwise `undefined`
 */
const toOptionalWidgetBoolean = (value) => {
    if (value === undefined || value === null) return undefined
    if (typeof value === 'boolean') return value
    if (typeof value !== 'string') return false
    const normalized = value.trim().toLowerCase()
    if (normalized === '') return undefined
    return normalized === 'true'
}

const CommerceClientCart = ({transport, ready}) => {
    useCommerceClientCart({transport, ready})
    return null
}
CommerceClientCart.propTypes = {transport: PropTypes.string.isRequired, ready: PropTypes.bool}

/** Normalize SFCC-style POSIX locale identifiers to the BCP-47 form used by widget catalogs. */
const normalizeCommerceClientLocale = (value) => {
    if (typeof value !== 'string') return undefined
    const normalized = value.trim().replaceAll('_', '-')
    return normalized || undefined
}

/**
 * Internal component that renders the Commerce Client messaging widget.
 *
 * Unlike {@link ShopperAgentWindow} (which boots the Salesforce Embedded
 * Messaging iframe), this component loads the Commerce Client messaging UMD bundle and
 * injects the widget into a container element via
 * `window.CimulateMessaging.injectMessagingWidget`. The two providers are
 * mutually exclusive and selected by `commerceAgent.provider`.
 *
 * @param {Object} props - Component props
 * @param {Object} props.commerceAgentConfiguration - Commerce agent configuration object
 * @param {Object} props.lastAuthLinkKeyRef - Last successful conversation/shopper link key
 * @param {Object} props.lastCommerceClientJWTRef - Last successfully linked Commerce Client JWT
 * @param {Object} props.authLinkGenerationRef - Monotonic auth-link attempt generation
 * @param {Object} props.authLinkQueueRef - Serialized auth-link operation queue
 * @param {Object} props.lastAttemptedCommerceClientJWTRef - JWT used by the latest auth-link attempt
 * @param {Object} props.prevSlasIdentityRef - Last observed SLAS identity, kept across remounts
 * @param {string} props.commerceAgentConfiguration.scrt2Url - SCRT2 URL (passed to `messagingConfig.scrt2Url`)
 * @param {string} props.commerceAgentConfiguration.salesforceOrgId - Salesforce org ID (passed to `messagingConfig.orgId`)
 * @param {string} [props.commerceAgentConfiguration.cc_esDeveloperName] - Embedded Service developer name
 * @param {string} [props.commerceAgentConfiguration.embeddedServiceName] - Fallback for `cc_esDeveloperName`
 * @param {string} [props.commerceAgentConfiguration.cc_capabilitiesVersion] - Embedded Messaging capabilities version passed to `messagingConfig.capabilitiesVersion` (defaults to '66')
 * @param {string} [props.commerceAgentConfiguration.cc_enableEscalationToAgent] - When 'true', lets shoppers escalate to a human agent; forwarded as `messagingConfig.enableEscalationToAgent`. Defaults to 'false'
 * @param {string} [props.commerceAgentConfiguration.cc_enableDownloadTranscript] - 'true' (default) lets shoppers download the chat transcript; forwarded as `messagingConfig.enableDownloadTranscript`
 * @param {string} [props.commerceAgentConfiguration.cc_enableOrderTracking] - When 'true', shows the order lookup form and order status blocks in the chat; forwarded as `messagingConfig.enableOrderTracking`. Unset leaves the widget default (off). The guest order lookup also needs `cc_capabilitiesVersion` of '66' or higher: below that, SCRT2 drops the email and ZIP the form sends
 * @param {string} [props.commerceAgentConfiguration.cc_enableImageUpload] - When 'true', lets shoppers upload images in the chat; forwarded as `messagingConfig.enableImageUpload`. Requires a Commerce Client bundle that supports image upload. Defaults to 'false'
 * @param {string} [props.commerceAgentConfiguration.cc_enableFeedback] - When 'true', shows thumbs up/down feedback controls under the newest Agentforce reply; forwarded as `messagingConfig.enableFeedback`. Requires Commerce Client bundle 1.67.0 or later; older bundles ignore it. Defaults to 'false'
 * @param {string} [props.commerceAgentConfiguration.cc_cdnVersion] - Cimulate CDN bundle version (e.g. '1.18.0'); resolved into the full messaging bundle URL
 * @param {string} [props.commerceAgentConfiguration.commerceClientScriptSourceUrl] - Explicit bundle URL override (local dev / self-hosting); wins over cc_cdnVersion
 * @param {string} [props.commerceAgentConfiguration.cc_logoUrl] - URL of the logo shown in the widget, forwarded as `logoUrl`
 * @param {string} [props.commerceAgentConfiguration.cc_headerText] - Header text shown at the top of the widget
 * @param {string} [props.commerceAgentConfiguration.cc_disclaimerMarkdown] - Markdown disclaimer shown in the widget (supports links/basic markdown)
 * @param {Object} [props.commerceAgentConfiguration.cc_searchConfig] - Search input config forwarded to the widget as `searchConfig` (e.g. `placeholder`, `buttonLabel`, `buttonType`, `buttonIconUrl`)
 * @param {string} [props.commerceAgentConfiguration.commerceClientElementId] - Container element id (defaults to 'commerce-client-messaging-widget')
 * @param {string} [props.commerceAgentConfiguration.cc_dialogFullHeight] - 'true' (default) renders a full-height side panel; 'false' renders a standard corner dialog
 * @param {string} [props.commerceAgentConfiguration.cc_dialogWidth] - Width of the side panel when cc_dialogFullHeight is 'true' (e.g. '420px')
 * @param {string} [props.commerceAgentConfiguration.cc_displayType] - Widget type: 'chat' | 'dialog' | 'modal'
 * @param {string} [props.commerceAgentConfiguration.cc_widgetPosition] - Widget corner position: 'bottom-left' | 'bottom-right' (default)
 * @param {string} [props.commerceAgentConfiguration.cc_showFab] - When 'true', renders a floating action button at `cc_widgetPosition` that opens the agent; defaults to 'false'
 * @param {string} [props.commerceAgentConfiguration.cc_isOpen] - When 'true', the widget opens automatically on page load (forwarded as `componentConfig.isOpen`); defaults to 'false'
 * @param {string} [props.commerceAgentConfiguration.cc_isDevelopment] - When 'true', logs widget events to the console (forwarded as `isDevelopment`)
 * @param {Object} [props.commerceAgentConfiguration.cc_theme] - Partial theme overrides for the widget
 * @param {Object} [props.commerceAgentConfiguration.cc_routingAttributes] - Optional Agentforce routing attributes forwarded to the widget as `routingAttributes`. Augmented with `isCartMgmtSupported` (string `'true'`/`'false'`, default `'false'`) and, unless a `commerceClientScriptSourceUrl` override is set, `clientVersion` (from `cc_cdnVersion`) for backend component gating
 * @param {string} [props.commerceAgentConfiguration.cc_overridesUrl] - Optional HTTPS URL of a component override script, forwarded as `overridesUrl`
 * @param {Object} [props.commerceAgentConfiguration.cc_overrides] - Optional inline map of widget override keys (e.g. `ProductTile`) to already-registered custom element tag names, forwarded as `overrides`. Mutually exclusive with `cc_overridesUrl`, which it takes precedence over
 * @param {Object} [props.commerceAgentConfiguration.cc_headerConfig] - Optional header styling object forwarded as `headerConfig` (e.g. `logoUrl`, `headerText`, `headerBackgroundColor`, `headerTextColor`, `headerTextFontSize`, `headerTextFontWeight`, `headerTextFontFamily`, `headerTextTextAlign`)
 * @param {Object} [props.commerceAgentConfiguration.cc_suggestionButtonConfig] - Optional suggestion-button config forwarded as `suggestionButtonConfig` (`icon`: 'sparkle' | 'plus' | 'paper-plane', `iconPosition`: 'left' | 'right')
 * @param {string} [props.commerceAgentConfiguration.cc_messageAlignment] - Optional message-list alignment forwarded as `messageAlignment` ('start' | 'end')
 * @param {string} [props.commerceAgentConfiguration.cc_autoScroll] - When set ('true'/'false'), forwarded as the boolean `autoScroll`; auto-scrolls to the newest message. Omitted when unset so the widget's own default applies
 * @param {string} [props.commerceAgentConfiguration.cc_openLinksInNewTab] - When set ('true'/'false'), forwarded as the boolean `openLinksInNewTab`; opens widget links in a new tab. Omitted when unset so the widget's own default applies. When omitted (same-tab), product/checkout/markdown clicks are routed through `onNavigate` so the storefront stays an SPA
 * @param {string} [props.commerceAgentConfiguration.cc_showProductDescription] - When set ('true'/'false'), forwarded as the boolean `showProductDescription`; shows the product description on tiles. Omitted when unset so the widget's own default applies
 * @param {string} [props.commerceAgentConfiguration.cc_showProductCaptions] - When set ('true'/'false'), forwarded as the boolean `messagingConfig.showProductCaptions`; shows product captions in the recommendation carousel. Omitted when unset so the widget's own default applies
 * @param {Object} [props.commerceAgentConfiguration.cc_promptsConfig] - Optional prompts-extension config forwarded as `promptsConfig`. Needs `isOpen`/`isInline`/`elementId` to mount; other fields (e.g. `staticQuestions`, `promptsDisplay`) are optional
 * @param {string} [props.commerceAgentConfiguration.cc_locale] - Optional BCP-47 widget locale. Defaults to the active storefront locale
 * @param {Object} [props.commerceAgentConfiguration.cc_translations] - Optional widget translation catalog. When supplied, the widget skips its locale CDN fetch
 * @param {Object} [props.commerceAgentConfiguration.cc_translationOverrides] - Optional merchant string overrides layered over the active widget translation catalog
 * @returns {JSX.Element} A container element the Commerce Client widget is rendered into
 */
const CommerceClientAgentWindow = ({
    commerceAgentConfiguration,
    lastAuthLinkKeyRef,
    lastCommerceClientJWTRef,
    authLinkGenerationRef,
    authLinkQueueRef,
    lastAttemptedCommerceClientJWTRef,
    prevSlasIdentityRef
}) => {
    const {
        scrt2Url,
        salesforceOrgId,
        cc_esDeveloperName,
        embeddedServiceName,
        cc_capabilitiesVersion = DEFAULT_COMMERCE_CLIENT_CAPABILITIES_VERSION,
        cc_logoUrl,
        cc_headerText,
        cc_disclaimerMarkdown,
        commerceClientElementId = DEFAULT_COMMERCE_CLIENT_ELEMENT_ID,
        cc_dialogFullHeight = 'true',
        cc_dialogWidth = DEFAULT_COMMERCE_CLIENT_PANEL_WIDTH,
        cc_displayType = 'dialog',
        cc_widgetPosition = 'bottom-right',
        cc_showFab = 'false',
        cc_isOpen = 'false',
        cc_isDevelopment = 'false',
        cc_enableEscalationToAgent = 'false',
        cc_enableDownloadTranscript = 'true',
        cc_enableImageUpload = 'false',
        cc_enableFeedback = 'false',
        cc_theme,
        cc_searchConfig,
        cc_cdnVersion,
        commerceClientScriptSourceUrl,
        cc_routingAttributes,
        cc_overridesUrl,
        cc_overrides,
        cc_headerConfig,
        cc_suggestionButtonConfig,
        cc_messageAlignment,
        cc_autoScroll,
        cc_openLinksInNewTab,
        cc_showProductDescription,
        cc_showProductCaptions,
        cc_promptsConfig,
        cc_enableOrderTracking,
        cc_enablePageContext,
        cc_cartTransport,
        cc_storefrontCartPageUrl,
        cc_locale,
        cc_translations,
        cc_translationOverrides
    } = commerceAgentConfiguration

    const navigate = useNavigation()
    const onNavigate = useMemo(
        () => (url, event) => {
            const path = toStorefrontNavigatePath(url)
            if (!path) return
            event.preventDefault()
            navigate(path)
        },
        [navigate]
    )

    // The backend sends product links as SFRA `.html` URLs on the backend origin, which `onNavigate`
    // never sees. Point the widget's product links at the PWA product page instead. When the id is
    // not certain from the URL, Shopper SEO resolves it with the site's own URL rules.
    const {buildUrl} = useMultiSite()
    const shopperSeo = useCommerceApi('shopperSeo')
    const {getTokenWhenReady} = useAccessToken()
    const getTokenWhenReadyRef = useRef(getTokenWhenReady)
    getTokenWhenReadyRef.current = getTokenWhenReady
    useEffect(() => {
        // The id comes from the backend URL, so it is encoded as one path segment. `productUrlBuilder`
        // uses `encodeURI`, which leaves `/`, `?` and `#` in place (`../account` would leave the PDP),
        // and would encode an already encoded id twice.
        const toProductPath = (productId) => `/product/${encodeURIComponent(productId)}`
        return attachAgentProductLinkRouting({
            navigateToProduct: (productId) => navigate(toProductPath(productId)),
            getProductHref: (productId) => buildUrl(toProductPath(productId)),
            lookupProductId: async (urlSegment) => {
                const token = await getTokenWhenReadyRef.current()
                let mapping
                try {
                    mapping = await shopperSeo.getUrlMapping({
                        parameters: {urlSegment},
                        headers: {Authorization: `Bearer ${token}`}
                    })
                } catch (error) {
                    // 404 means the segment maps to nothing; anything else is a failed lookup
                    if (error?.response?.status === 404) return undefined
                    throw error
                }
                return mapping?.resourceType === 'PRODUCT' ? mapping.resourceId : undefined
            }
        })
    }, [navigate, buildUrl, shopperSeo])

    // Loads the Commerce Client messaging UMD bundle, which exposes window.CimulateMessaging.
    const scriptLoadStatus = useScript(resolveCommerceClientScriptUrl(commerceAgentConfiguration))
    const {formatMessage} = useIntl()
    const {locale: storefrontLocale} = useMultiSite()
    const toast = useToast()
    const toastRef = useRef(toast)
    toastRef.current = toast

    // Customer details for Commerce Client session init
    const {organizationId, siteId: configSiteId} = useConfig()

    // Fetch my_domain from the Shopper Configurations API. Auth-linking calls
    // Core (via the Token Bridge), which is only reachable once my_domain has
    // resolved, so we gate performAuthLink on it exactly like the MIAW provider.
    const {data: configurationsData} = useConfigurations({})
    const myDomain = configurationsData?.configurations?.find(
        (config) => config.configurationType === 'globalConfiguration' && config.id === 'my_domain'
    )?.value

    const configRef = useRef({organizationId, configSiteId, myDomain})
    configRef.current = {organizationId, configSiteId, myDomain}

    const formatMessageRef = useRef(formatMessage)
    formatMessageRef.current = formatMessage

    // --- Auth-link triggers ---
    // The SLAS shopper identity. Auth-linking binds the Commerce Client
    // conversation to THIS shopper, so a change on either side (new
    // conversation, or guest<->registered / account switch) must re-link.
    const {usid} = useUsid()
    const {customerType} = useCustomerType()

    // Latest identity values, read from a ref so the (stable, mount-once)
    // window listeners always see current values without re-subscribing.
    const identityRef = useRef({usid, customerType})
    identityRef.current = {usid, customerType}

    const commerceClientStorageScope = `${salesforceOrgId}_${
        cc_esDeveloperName || embeddedServiceName
    }`
    const commerceClientTokenKey = `cim_af_ct_${commerceClientStorageScope}`
    const commerceClientConversationKey = `cim_af_conv_${commerceClientStorageScope}`
    const isCommerceClientReady =
        !scriptLoadStatus?.error &&
        (scriptLoadStatus?.loaded || (onClient && Boolean(window.CimulateMessaging)))
    const effectiveScriptLoadStatus = useMemo(
        () => ({loaded: isCommerceClientReady, error: Boolean(scriptLoadStatus?.error)}),
        [isCommerceClientReady, scriptLoadStatus?.error]
    )

    // The helpers below feed the two re-link triggers (new conversation, SLAS
    // identity change), which both route through the idempotent performAuthLink().

    /**
     * Resolve a stable identifier for the current SLAS shopper. Guests share
     * the sentinel "guest" so a guest re-open does not look like a new identity,
     * while a login/logout/account-switch produces a different value.
     */
    const getSlasIdentity = () => {
        const {usid: currentUsid, customerType: currentType} = identityRef.current
        if (currentType === 'registered') {
            return `registered:${currentUsid || ''}`
        }
        return 'guest'
    }

    /**
     * Read the Commerce Client conversationId from this widget's scoped storage
     * key (value shape: {"conversationId":"...","storedAt":...}). Returns null
     * if not present yet (e.g. conversation still being created).
     *
     * Checks localStorage first, which is where the widget stores the
     * conversation id as of 1.34.0, then falls back to sessionStorage for
     * back-compat with older widget builds (pre-1.34.0) that persisted there.
     */
    const readConversationId = () => {
        try {
            const value =
                window.localStorage.getItem(commerceClientConversationKey) ||
                window.sessionStorage.getItem(commerceClientConversationKey)
            return value ? JSON.parse(value)?.conversationId || null : null
        } catch (err) {
            console.error('[Commerce Client] Failed to read conversationId', err)
            return null
        }
    }

    /**
     * Extract this widget's Commerce Client JWT from its scoped cim_af_ct_* key.
     * Checks sessionStorage first, then localStorage, which is where the widget
     * stores the JWT as of 1.34.0. A store's value is skipped (not just treated
     * as "no token yet") when it equals excludedJWT, so a stale value left behind
     * in one store (e.g. a tab open since before 1.34.0, whose sessionStorage
     * entry no longer gets updated) does not block picking up a genuinely newer
     * token from the other store.
     */
    const extractCommerceClientJWT = (excludedJWT = null) => {
        const stores = [window.sessionStorage, window.localStorage]
        for (const store of stores) {
            try {
                const data = JSON.parse(store.getItem(commerceClientTokenKey) || 'null')
                const accessToken = data?.accessToken
                if (
                    typeof accessToken === 'string' &&
                    accessToken.trim().length > 0 &&
                    accessToken !== excludedJWT
                ) {
                    return accessToken
                }
            } catch (err) {
                console.error('[Commerce Client] Failed to parse storage for JWT', err)
            }
        }
        return null
    }

    /**
     * Poll storage for the Commerce Client JWT with capped exponential backoff.
     * The SDK stores the JWT asynchronously after a conversation is created, so
     * on the `onCimulateWidgetReady` signal the token may not exist yet.
     *
     * The per-attempt delay is capped (`maxDelay`) and we do NOT sleep after the
     * final check, so the worst-case wait is bounded (~4.5s with the defaults)
     * rather than growing unbounded with the retry count. The token normally
     * lands within the first second; the cap only affects the give-up path.
     */
    const waitForCommerceClientJWT = async (
        excludedJWT = null,
        maxRetries = 8,
        initialDelay = 100,
        maxDelay = 1000
    ) => {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
            const jwt = extractCommerceClientJWT(excludedJWT)
            if (jwt) return jwt
            // No point sleeping after the last check — nothing reads the result.
            if (attempt === maxRetries - 1) break
            const delay = Math.min(maxDelay, initialDelay * Math.pow(2, attempt))
            await new Promise((resolve) => setTimeout(resolve, delay))
        }
        return null
    }

    /**
     * Idempotently link the current Commerce Client conversation to the current
     * SLAS shopper. Deduped by `${conversationId}:${slasIdentity}` — a no-op if
     * that exact pair was already linked successfully.
     *
     * @param {Object} opts
     * @param {string} opts.reason - Diagnostic label for the triggering signal.
     */
    const performAuthLink = ({reason, excludedJWT = null}) => {
        const generation = ++authLinkGenerationRef.current
        const scheduledJWT = extractCommerceClientJWT()
        if (scheduledJWT) {
            lastAttemptedCommerceClientJWTRef.current = scheduledJWT
        }
        const run = async () => {
            const {organizationId: orgId, configSiteId: sid, myDomain: domain} = configRef.current
            if (!orgId || !sid) {
                console.error('[Commerce Client] performAuthLink: missing organizationId or siteId')
                return
            }

            // The Token Bridge reaches Core, which needs my_domain resolved. The mount
            // is already gated on !isConfigurationsLoading, so this is a defensive skip
            // rather than a call to the bridge with an unresolved domain.
            if (!domain) {
                console.warn(
                    `[Commerce Client] performAuthLink(${reason}): my_domain not resolved yet`
                )
                return
            }

            const slasIdentity = getSlasIdentity()

            try {
                const commerceClientJWT = await waitForCommerceClientJWT(excludedJWT)
                if (!commerceClientJWT) {
                    console.warn(
                        `[Commerce Client] performAuthLink(${reason}): no JWT after polling`
                    )
                    return
                }
                lastAttemptedCommerceClientJWTRef.current = commerceClientJWT
                if (generation !== authLinkGenerationRef.current) return

                // Dedup on (conversation, shopper). conversationId is read here — after
                // the JWT poll — so a still-creating conversation has time to appear.
                // A new-conversation trigger waits for a different JWT before reaching
                // this guard, so it can bypass a still-stale conversationId safely.
                const conversationId = readConversationId()
                const linkKey = `${conversationId || 'unknown'}:${slasIdentity}`
                if (!excludedJWT && lastAuthLinkKeyRef.current === linkKey) {
                    // Already linked this exact (conversation, shopper) pair.
                    console.warn(
                        `[Commerce Client] performAuthLink(${reason}): already linked, skipping`
                    )
                    return
                }

                const isHttpOnly =
                    typeof window !== 'undefined'
                        ? window.__MRT_ENABLE_HTTPONLY_SESSION_COOKIES__ === 'true'
                        : process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES === 'true'

                const slasAccessToken = isHttpOnly
                    ? undefined
                    : await getTokenWhenReadyRef.current()
                if (generation !== authLinkGenerationRef.current) return

                // Step 1: auth link key from SCRT2. Prefer the widget's getAuthLinkKey();
                // call SCRT2 directly with the stored JWT when the bundle lacks it or when
                // it rejects. It rejects without calling SCRT2 until the chat is opened
                // (a page load that resumes a conversation, or a sign-in, while the chat is
                // closed). The catch is deliberately broad: a genuine SCRT2 error just fails
                // again on the direct call and shows the one error toast.
                let authLinkResponse
                if (typeof window.CimulateMessaging?.getAuthLinkKey === 'function') {
                    try {
                        authLinkResponse = await window.CimulateMessaging.getAuthLinkKey()
                    } catch {
                        if (generation !== authLinkGenerationRef.current) return
                        authLinkResponse = await callAuthLink({commerceClientJWT, scrt2Url})
                    }
                } else {
                    authLinkResponse = await callAuthLink({commerceClientJWT, scrt2Url})
                }
                if (generation !== authLinkGenerationRef.current) return
                const authLinkKey =
                    typeof authLinkResponse === 'string'
                        ? authLinkResponse
                        : authLinkResponse?.auth_link_key || authLinkResponse?.authLinkKey
                if (!authLinkKey || typeof authLinkKey !== 'string') {
                    console.error(
                        `[Commerce Client] performAuthLink(${reason}): no auth link key`,
                        authLinkResponse
                    )
                    return
                }

                // Step 2: token bridge (links conversation to the SLAS shopper).
                // Operations are serialized so the newest identity is the final
                // server-side mutation even when an older request was already sent.
                const result = await callTokenBridge({authLinkKey, slasAccessToken, siteId: sid})
                if (generation !== authLinkGenerationRef.current) return
                if (result.status !== HTTP_OK) {
                    const errorCode = result.body?.error || `HTTP_${result.status}`
                    console.error(
                        `[Commerce Client] performAuthLink(${reason}): token bridge failed`,
                        {
                            status: result.status,
                            error: errorCode
                        }
                    )
                    toastRef.current({
                        title: formatMessageRef.current(SESSION_INIT_ERROR_MESSAGE),
                        status: 'error'
                    })
                    return
                }

                lastAuthLinkKeyRef.current = linkKey
                lastCommerceClientJWTRef.current = commerceClientJWT
            } catch (error) {
                if (generation !== authLinkGenerationRef.current) return
                console.error(`[Commerce Client] performAuthLink(${reason}) threw`, error)
                toastRef.current({
                    title: formatMessageRef.current(SESSION_INIT_ERROR_MESSAGE),
                    status: 'error'
                })
            }
        }

        const queued = authLinkQueueRef.current.then(run, run)
        authLinkQueueRef.current = queued
        return queued
    }

    // Keep a stable ref so window listeners registered once always call the
    // latest performAuthLink closure (which reads current config/identity).
    const performAuthLinkRef = useRef(performAuthLink)
    performAuthLinkRef.current = performAuthLink

    /**
     * Trigger 1 — new Commerce Client conversation.
     * `onCimulateWidgetReady` is a cancelable handshake the widget dispatches
     * ONLY when it creates a NEW conversation (not on sessionStorage resume).
     * Supply the current shopper ID before the widget creates the conversation
     * so typed cart actions use the storefront basket. Auth-link runs asynchronously.
     */
    useEffect(() => {
        if (!isCommerceClientReady) {
            return
        }
        const handleWidgetReady = (event) => {
            const {usid: currentUsid} = identityRef.current
            if (currentUsid) {
                event.detail?.setHiddenPrechatFields?.({UsId: currentUsid})
            }

            // Clear-chat can dispatch this event before storage rotates. Wait for
            // the new token rather than authenticating the previous conversation.
            const excludedJWT =
                lastAttemptedCommerceClientJWTRef.current || lastCommerceClientJWTRef.current
            performAuthLinkRef.current({
                reason: 'widget-ready',
                excludedJWT: excludedJWT || null
            })
        }
        window.addEventListener('onCimulateWidgetReady', handleWidgetReady)
        return () => {
            window.removeEventListener('onCimulateWidgetReady', handleWidgetReady)
        }
    }, [isCommerceClientReady])

    /**
     * Trigger 2 — SLAS shopper identity transition.
     * Login, logout, registration and account switch all rotate the SLAS token
     * (reflected here as a change in customerType/usid). The conversation is
     * unchanged but is now linked to the wrong (or anonymous) shopper, so we
     * re-link. Skips the initial mount; the composite dedup key in
     * performAuthLink prevents a redundant link if nothing effectively changed.
     *
     * Logout (registered -> guest) is the exception: the conversation belongs
     * to the shopper who just signed out, so it is ended (clearing its visible
     * history) rather than re-linked to the guest. The widget starts a fresh
     * conversation on next open, which the widget-ready trigger links. Widgets
     * without endConversation (1.36.0–1.38.x) reset the conversation instead,
     * which starts the replacement immediately; it is linked the same way.
     * An expired registered session (SLAS falls back to a guest login) takes
     * the same path, which is intended.
     */
    useEffect(() => {
        if (!isCommerceClientReady) {
            return
        }
        const identity = getSlasIdentity()
        const prev = prevSlasIdentityRef.current
        prevSlasIdentityRef.current = identity

        // A resumed conversation does not emit widget-ready, so link it here.
        // A genuine cold start still waits for the widget-ready trigger.
        if (prev === undefined) {
            if (readConversationId()) {
                performAuthLinkRef.current({reason: 'resumed-conversation'})
            }
            return
        }
        if (prev === identity) {
            return
        }
        // Fail closed: logout clears customerType to null before the guest login,
        // and that login can fail, so anything other than registered ends the
        // conversation rather than leaving the shopper's history visible.
        const isLogout = prev.startsWith('registered:') && customerType !== 'registered'
        if (isLogout && endCommerceClientConversation()) {
            // Invalidate any in-flight link for the ended conversation.
            authLinkGenerationRef.current++
            lastAuthLinkKeyRef.current = null
            return
        }
        // If the widget can't end or reset (before 1.36.0, or the call failed),
        // re-link so the conversation at least stops acting as the signed-out shopper.
        performAuthLinkRef.current({reason: 'slas-identity-change'})
    }, [customerType, usid, isCommerceClientReady])

    const isDialog = cc_displayType === 'dialog'
    const isFullHeight = isDialog && cc_dialogFullHeight === 'true'
    const showFab = cc_showFab === 'true'

    // Restore open-state after navigation (read once on mount); falls back to
    // cc_isOpen when nothing is persisted (fresh tab).
    const persistedOpenRef = useRef(getPersistedCommerceClientOpenState())
    const initialIsOpen =
        persistedOpenRef.current === undefined ? cc_isOpen === 'true' : persistedOpenRef.current

    // An explicit merchant locale wins; otherwise synchronize the widget with the active
    // storefront locale.
    const widgetLocale =
        normalizeCommerceClientLocale(cc_locale) ??
        normalizeCommerceClientLocale(storefrontLocale?.id)

    // Persist open-state on every change so the panel carries across pages.
    useEffect(() => {
        if (!onClient) return undefined

        const handleUiStateUpdate = (event) => {
            const {property, value} = event?.detail || {}
            if (property === 'isOpen') {
                persistCommerceClientOpenState(Boolean(value))
            }
        }

        window.addEventListener(COMMERCE_CLIENT_UI_STATE_EVENT, handleUiStateUpdate)
        return () => {
            window.removeEventListener(COMMERCE_CLIENT_UI_STATE_EVENT, handleUiStateUpdate)
        }
    }, [])

    const widgetOptions = useMemo(
        () => ({
            elementId: commerceClientElementId,
            scrt2Url,
            orgId: salesforceOrgId,
            esDeveloperName: cc_esDeveloperName || embeddedServiceName,
            capabilitiesVersion: cc_capabilitiesVersion,
            enableEscalationToAgent: cc_enableEscalationToAgent !== 'false',
            enableDownloadTranscript: cc_enableDownloadTranscript !== 'false',
            enableImageUpload: toOptionalWidgetBoolean(cc_enableImageUpload) ?? false,
            enableFeedback: toOptionalWidgetBoolean(cc_enableFeedback) ?? false,
            routingAttributes: resolveCommerceClientRoutingAttributes({
                cc_routingAttributes,
                cc_cdnVersion,
                commerceClientScriptSourceUrl
            }),
            logoUrl: cc_logoUrl,
            headerText: cc_headerText,
            disclaimerMarkdown: cc_disclaimerMarkdown,
            searchConfig: cc_searchConfig,
            globalClassName: COMMERCE_CLIENT_GLOBAL_CLASS,
            isDevelopment: cc_isDevelopment === 'true',
            componentConfig: {
                isOpen: initialIsOpen,
                type: cc_displayType,
                options: {
                    dialogPosition: cc_widgetPosition,
                    ...(isDialog && {
                        dialogFullHeight: isFullHeight,
                        dialogWidth: cc_dialogWidth
                    })
                }
            },
            theme: cc_theme,
            ...(widgetLocale ? {locale: widgetLocale} : {}),
            translations: cc_translations,
            translationOverrides: cc_translationOverrides,
            ...resolveCommerceClientOverrideOptions({cc_overrides, cc_overridesUrl}),
            // Optional widget presentation/behavior configs. Passed through as-is (or
            // string→boolean converted); the injection hook omits any that are unset so
            // the widget applies its own defaults — the storefront sets none of its own.
            headerConfig: cc_headerConfig,
            suggestionButtonConfig: cc_suggestionButtonConfig,
            messageAlignment: cc_messageAlignment,
            autoScroll: toOptionalWidgetBoolean(cc_autoScroll),
            openLinksInNewTab: toOptionalWidgetBoolean(cc_openLinksInNewTab),
            onNavigate,
            showProductDescription: toOptionalWidgetBoolean(cc_showProductDescription),
            showProductCaptions: toOptionalWidgetBoolean(cc_showProductCaptions),
            promptsConfig: cc_promptsConfig,
            enableOrderTracking: toOptionalWidgetBoolean(cc_enableOrderTracking),
            enablePageContext: toOptionalWidgetBoolean(cc_enablePageContext),
            cartTransport: normalizeCartTransport(cc_cartTransport),
            storefrontCartPageUrl:
                normalizeCartTransport(cc_cartTransport) === 'direct'
                    ? normalizeCartPageUrl(cc_storefrontCartPageUrl)
                    : ''
        }),
        [
            commerceClientElementId,
            scrt2Url,
            salesforceOrgId,
            cc_esDeveloperName,
            embeddedServiceName,
            cc_capabilitiesVersion,
            cc_enableEscalationToAgent,
            cc_enableDownloadTranscript,
            cc_enableImageUpload,
            cc_enableFeedback,
            cc_routingAttributes,
            cc_cdnVersion,
            commerceClientScriptSourceUrl,
            cc_logoUrl,
            cc_headerText,
            cc_disclaimerMarkdown,
            cc_searchConfig,
            cc_isDevelopment,
            initialIsOpen,
            isDialog,
            isFullHeight,
            cc_displayType,
            cc_widgetPosition,
            cc_dialogWidth,
            cc_theme,
            widgetLocale,
            cc_translations,
            cc_translationOverrides,
            cc_overridesUrl,
            cc_overrides,
            cc_headerConfig,
            cc_suggestionButtonConfig,
            cc_messageAlignment,
            cc_autoScroll,
            cc_openLinksInNewTab,
            onNavigate,
            cc_showProductDescription,
            cc_showProductCaptions,
            cc_promptsConfig,
            cc_enableOrderTracking,
            cc_enablePageContext,
            cc_cartTransport,
            cc_storefrontCartPageUrl
        ]
    )

    // Inject the widget into the container once the bundle is loaded
    useCommerceClientMessaging(effectiveScriptLoadStatus, widgetOptions)

    return (
        <>
            <CommerceClientCart
                transport={widgetOptions.cartTransport}
                ready={isCommerceClientReady}
            />
            <div id={commerceClientElementId} data-testid="commerce-client-agent-widget" />
            {/* Gate the FAB on bundle load; before injection there is no widget for its click to reach. */}
            {showFab && scriptLoadStatus?.loaded && !scriptLoadStatus?.error && (
                <CommerceClientFab
                    position={cc_widgetPosition}
                    isPanelOpenByDefault={initialIsOpen}
                    fabLabel={cc_theme?.fabIconLabel}
                />
            )}
        </>
    )
}

CommerceClientAgentWindow.propTypes = {
    /**
     * Commerce agent configuration object containing the Commerce Client widget settings.
     *
     * @type {Object}
     * @required
     */
    commerceAgentConfiguration: PropTypes.object.isRequired,
    lastAuthLinkKeyRef: PropTypes.shape({current: PropTypes.string}).isRequired,
    lastCommerceClientJWTRef: PropTypes.shape({current: PropTypes.string}).isRequired,
    authLinkGenerationRef: PropTypes.shape({current: PropTypes.number}).isRequired,
    authLinkQueueRef: PropTypes.shape({current: PropTypes.object}).isRequired,
    lastAttemptedCommerceClientJWTRef: PropTypes.shape({current: PropTypes.string}).isRequired,
    prevSlasIdentityRef: PropTypes.shape({current: PropTypes.string}).isRequired
}

/**
 * Main ShopperAgent component that initializes and manages the embedded messaging service.
 * This component acts as a conditional wrapper that only renders the messaging service
 * when all required conditions are met (enabled, basket loaded, valid configuration).
 *
 * The component integrates with several hooks to provide:
 * - Multi-site support (locale, currency)
 * - Authentication (refresh token)
 * - User session management (USID)
 * - Script loading and MIAW initialization
 *
 * @param {Object} props - Component props
 * @param {Object} props.commerceAgentConfiguration - Commerce agent configuration object
 * @param {string} props.commerceAgentConfiguration.enabled - Whether the agent is enabled
 * @param {string} props.commerceAgentConfiguration.askAgentOnSearch - Show agent on search
 * @param {string} props.commerceAgentConfiguration.embeddedServiceName - Service deployment name
 * @param {string} props.commerceAgentConfiguration.embeddedServiceEndpoint - Service endpoint
 * @param {string} props.commerceAgentConfiguration.scriptSourceUrl - Script source URL
 * @param {string} props.commerceAgentConfiguration.scrt2Url - SCRT2 URL
 * @param {string} props.commerceAgentConfiguration.salesforceOrgId - Salesforce org ID
 * @param {string} props.commerceAgentConfiguration.commerceOrgId - Commerce org ID
 * @param {string} props.commerceAgentConfiguration.siteId - Site identifier
 * @param {string} [props.commerceAgentConfiguration.enableConversationContext] - Enable conversation context feature
 * @param {string[]} [props.commerceAgentConfiguration.conversationContext] - Conversation context data array
 * @param {boolean} props.basketDoneLoading - Whether the basket has finished loading
 * @returns {JSX.Element|null} The ShopperAgent component or null if conditions not met
 *
 * @since 3.12.0
 * @see {@link ShopperAgentWindow} - Internal component that manages the messaging service
 * @see {@link validateCommerceAgentSettings} - Configuration validation function
 * @see {@link isEnabled} - Enabled state checker
 */
const ShopperAgent = ({commerceAgentConfiguration, basketDoneLoading}) => {
    // Preserve successful-link state while the inner widget unmounts during a
    // basket refresh so a same-identity remount stays deduped and login re-links.
    const lastAuthLinkKeyRef = useRef(null)
    const lastCommerceClientJWTRef = useRef(null)
    const authLinkGenerationRef = useRef(0)
    const authLinkQueueRef = useRef(Promise.resolve())
    const lastAttemptedCommerceClientJWTRef = useRef(null)
    // Kept here, not in the inner widget, so the identity transition survives
    // a remount of the inner widget (e.g. invalid settings becoming valid).
    const prevSlasIdentityRef = useRef(undefined)
    const hasMountedCommerceClientRef = useRef(false)

    // Extract enabled state and provider from configuration.
    // `provider` defaults to 'miaw' to preserve backwards compatibility with the
    // existing Salesforce Embedded Messaging (MIAW) integration.
    const {enabled, provider = 'miaw'} = commerceAgentConfiguration

    // Get current location and app origin for domain URL
    const appOrigin = useAppOrigin()
    const {buildUrl} = useMultiSite()

    // Check if agent is enabled and running on client side
    const isShopperAgentEnabled = isEnabled(enabled)

    // Build the current domain URL
    const domainUrl = `${appOrigin}${buildUrl('')}`

    // Fetch configurations to ensure myDomain is resolved before rendering
    const {isLoading: isConfigurationsLoading} = useConfigurations({})

    // Only render when the agent is enabled (client-side), the basket has loaded, and configurations API has completed.
    // Once the Commerce Client widget has mounted, keep it mounted through later
    // basket reloads (login/logout swap the basket query): remounting re-injects
    // the bundle, leaving a second widget instance whose stale client keeps its
    // SSE stream open and double-handles conversation lifecycle calls.
    const isReady = basketDoneLoading && !isConfigurationsLoading
    if (isReady && provider === 'commerce-client') {
        hasMountedCommerceClientRef.current = true
    }
    if (!isShopperAgentEnabled || (!isReady && !hasMountedCommerceClientRef.current)) {
        return null
    }

    // Commerce Client widget provider
    if (provider === 'commerce-client') {
        return validateCommerceClientAgentSettings(commerceAgentConfiguration) ? (
            <div data-testid="shopper-agent">
                <CommerceClientAgentWindow
                    commerceAgentConfiguration={commerceAgentConfiguration}
                    lastAuthLinkKeyRef={lastAuthLinkKeyRef}
                    lastCommerceClientJWTRef={lastCommerceClientJWTRef}
                    authLinkGenerationRef={authLinkGenerationRef}
                    authLinkQueueRef={authLinkQueueRef}
                    lastAttemptedCommerceClientJWTRef={lastAttemptedCommerceClientJWTRef}
                    prevSlasIdentityRef={prevSlasIdentityRef}
                />
            </div>
        ) : null
    }

    // Default: Salesforce Embedded Messaging (MIAW) provider
    return validateCommerceAgentSettings(commerceAgentConfiguration) ? (
        <div data-testid="shopper-agent">
            <ShopperAgentWindow
                commerceAgentConfiguration={commerceAgentConfiguration}
                domainUrl={domainUrl}
            />
        </div>
    ) : null
}

ShopperAgent.propTypes = {
    /**
     * Commerce agent configuration object containing all necessary settings
     * for initializing and managing the embedded messaging service.
     * This object must contain all required fields and pass validation
     * before the component will render.
     *
     * @type {Object}
     * @required
     *
     * @property {string} enabled - Whether the agent is enabled ('true' or 'false')
     * @property {string} askAgentOnSearch - Whether to show agent on search pages
     * @property {string} embeddedServiceName - Name of the embedded service deployment
     * @property {string} embeddedServiceEndpoint - URL of the embedded service deployment
     * @property {string} scriptSourceUrl - URL to load the embedded messaging script
     * @property {string} scrt2Url - SCRT2 URL for the embedded messaging service
     * @property {string} salesforceOrgId - Salesforce organization ID
     * @property {string} commerceOrgId - Commerce Cloud organization ID
     * @property {string} siteId - Site identifier
     * @property {string} [enableConversationContext] - Enable conversation context feature ('true' or 'false')
     * @property {string[]} [conversationContext] - Conversation context data array
     *
     * @see {@link validateCommerceAgentSettings} - For validation rules
     */
    commerceAgentConfiguration: PropTypes.object.isRequired,

    /**
     * Boolean flag indicating whether the basket has finished loading.
     * This prevents the agent from initializing before the shopping cart
     * context is fully available, ensuring proper integration.
     *
     * @type {boolean}
     * @required
     * // Component will render null until basketDoneLoading becomes true
     */
    basketDoneLoading: PropTypes.bool.isRequired
}

export default ShopperAgent
