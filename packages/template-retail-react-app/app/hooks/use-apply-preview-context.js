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

const PREVIEW_CONTEXT_PARAM = 'previewContext'

const PreviewContext = createContext({isApplyingPreviewContext: false})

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

    const previewToken = enabled ? new URLSearchParams(search).get(PREVIEW_CONTEXT_PARAM) : null

    const {isSuccess, isError} = useApplyPreviewContextQuery(previewToken)

    // After preview context is applied, invalidate all queries to refetch with preview data.
    // Keep isApplyingPreviewContext true until invalidation completes to avoid a flash.
    useEffect(() => {
        if (isSuccess && !hasInvalidated) {
            queryClient
                .invalidateQueries({
                    predicate: (query) => {
                        const key = query.queryKey?.[1]
                        return key !== PREVIEW_CONTEXT_PARAM
                    }
                })
                .then(() => setHasInvalidated(true))
        }
    }, [isSuccess, hasInvalidated])

    // Strip the preview token from the URL after mount.
    useEffect(() => {
        if (typeof window === 'undefined') return
        const url = new URL(window.location.href)
        if (!url.searchParams.has(PREVIEW_CONTEXT_PARAM)) return

        url.searchParams.delete(PREVIEW_CONTEXT_PARAM)
        window.history.replaceState({}, '', url.pathname + (url.search || ''))
    }, [])

    const isApplyingPreviewContext = !!previewToken && !hasInvalidated && !isError

    return {isApplyingPreviewContext}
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
