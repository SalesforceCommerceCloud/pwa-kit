/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React, {createContext, useContext, useEffect, useState} from 'react'
import PropTypes from 'prop-types'
import {useLocation} from 'react-router-dom'
import {useApplyPreviewContext as useApplyPreviewContextQuery} from '@salesforce/commerce-sdk-react'
import {useQueryClient} from '@tanstack/react-query'
import {
    SHARE_PREVIEW_COOKIE_NAME,
    serializePreviewCookie
} from '@salesforce/pwa-kit-runtime/ssr/server/share-preview'

const PREVIEW_CONTEXT_PARAM = 'previewContext'

const PreviewContext = createContext({isApplyingPreviewContext: false, isPreviewActive: false})

/**
 * Reads the previewContext query param from the URL, applies the preview context
 * via the ShopperExperience API on the client, then invalidates all queries so
 * page data refetches with the preview context applied. Strips the param from
 * the URL after mount.
 */
export const useApplyPreviewContext = ({enabled = true} = {}) => {
    const {search} = useLocation()
    const queryClient = useQueryClient()
    const [hasInvalidated, setHasInvalidated] = useState(false)

    // Capture the token in local state so it survives the URL strip but can be
    // cleared after apply succeeds to prevent re-application on query invalidation.
    const [previewToken, setPreviewToken] = useState(() =>
        enabled ? new URLSearchParams(search).get(PREVIEW_CONTEXT_PARAM) : null
    )

    const {isSuccess, isError} = useApplyPreviewContextQuery(previewToken)

    // After preview context is applied, set the preview cookie, clear the token
    // state so the query can never re-run, and invalidate all queries to refetch
    // with preview data.
    useEffect(() => {
        if (isSuccess && !hasInvalidated) {
            if (typeof document !== 'undefined' && previewToken) {
                document.cookie = serializePreviewCookie(previewToken)
            }
            setPreviewToken(null)
            queryClient
                .invalidateQueries({
                    predicate: (query) => !query.queryKey.includes(PREVIEW_CONTEXT_PARAM)
                })
                .then(() => setHasInvalidated(true))
        }
    }, [isSuccess, hasInvalidated])

    // Strip the preview token from the URL after mount (cosmetic only).
    useEffect(() => {
        if (typeof window === 'undefined') return
        const url = new URL(window.location.href)
        if (!url.searchParams.has(PREVIEW_CONTEXT_PARAM)) return

        url.searchParams.delete(PREVIEW_CONTEXT_PARAM)
        window.history.replaceState({}, '', url.pathname + (url.search || ''))
    }, [])

    const isApplyingPreviewContext = !!previewToken && !hasInvalidated && !isError

    // Check if preview cookie is present (set after successful apply)
    const isPreviewActive =
        typeof document !== 'undefined' &&
        document.cookie.split(';').some((c) => c.trim().startsWith(`${SHARE_PREVIEW_COOKIE_NAME}=`))

    return {
        isApplyingPreviewContext,
        isPreviewActive: isPreviewActive || (isSuccess && hasInvalidated)
    }
}

/**
 * Provider that exposes preview context state to child components.
 */
export const PreviewContextProvider = ({children, value}) => {
    return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>
}

PreviewContextProvider.propTypes = {
    children: PropTypes.node,
    value: PropTypes.object
}

/**
 * Returns whether the preview context is currently being applied.
 * Page components use this to show a loading skeleton over PD content.
 */
export const useIsApplyingPreviewContext = () => {
    return useContext(PreviewContext).isApplyingPreviewContext
}

/**
 * Returns whether a share-preview session is active (context was applied
 * and the preview cookie is still present).
 */
export const useIsPreviewActive = () => {
    return useContext(PreviewContext).isPreviewActive
}
