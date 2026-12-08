/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {useEffect} from 'react'
import {useLocation, useHistory} from 'react-router-dom'
import {useApplyPreviewContext as useApplyPreviewContextQuery} from '@salesforce/commerce-sdk-react'
import {useQueryClient} from '@tanstack/react-query'

const PREVIEW_CONTEXT_PARAM = 'previewContext'

/**
 * Reads the previewContext query param from the URL, applies the preview context
 * via the ShopperExperience API (using Suspense to block SSR until complete),
 * then strips the param from the URL and invalidates queries.
 */
export const useApplyPreviewContext = () => {
    const {search} = useLocation()
    const history = useHistory()
    const queryClient = useQueryClient()

    const previewToken = new URLSearchParams(search).get(PREVIEW_CONTEXT_PARAM)

    // Suspense query — during SSR prepass it blocks child rendering
    // until applyPreviewContext completes, ensuring usePage fetches see the applied context.
    const {error} = useApplyPreviewContextQuery(previewToken)

    useEffect(() => {
        if (error) {
            console.error('SharePreview: applyPreviewContext failed', error?.message || error)
        }
    }, [error])

    // Client-side: strip the param from the URL and invalidate queries after context is applied
    useEffect(() => {
        if (!previewToken) return

        queryClient.invalidateQueries()

        const params = new URLSearchParams(search)
        params.delete(PREVIEW_CONTEXT_PARAM)
        const cleanSearch = params.toString()
        history.replace({
            search: cleanSearch ? `?${cleanSearch}` : ''
        })
    }, [previewToken])
}
