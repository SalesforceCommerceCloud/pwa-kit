/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {useEffect} from 'react'
import {useLocation} from 'react-router-dom'
import {useApplyPreviewContext as useApplyPreviewContextQuery} from '@salesforce/commerce-sdk-react'

const PREVIEW_CONTEXT_PARAM = 'previewContext'

/**
 * Reads the previewContext query param from the URL, applies the preview context
 * via the ShopperExperience API during SSR prepass, then strips the param from
 * the URL on the client. The dehydrated result is reused on the client without
 * re-calling the API.
 */
export const useApplyPreviewContext = () => {
    const {search} = useLocation()

    const previewToken = new URLSearchParams(search).get(PREVIEW_CONTEXT_PARAM)

    useApplyPreviewContextQuery(previewToken)

    // Strip the preview token from the URL after mount.
    useEffect(() => {
        if (typeof window === 'undefined') return
        const url = new URL(window.location.href)
        if (!url.searchParams.has(PREVIEW_CONTEXT_PARAM)) return

        url.searchParams.delete(PREVIEW_CONTEXT_PARAM)
        window.history.replaceState({}, '', url.pathname + (url.search || ''))
    }, [])
}
