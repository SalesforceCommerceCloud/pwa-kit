/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {parseRequestUrl} from '../../utils/ssr-server/utils'

export const SHARE_PREVIEW_QUERY_PARAM = 'previewContext'

function buildCleanUrl(pathname, params) {
    params.delete(SHARE_PREVIEW_QUERY_PARAM)
    const cleanSearch = params.toString()
    const safePath = pathname.replace(/^\/\/+/, '/')
    return cleanSearch ? `${safePath}?${cleanSearch}` : safePath
}

/**
 * Express middleware that guards the previewContext query param.
 * - Strips empty/invalid tokens via redirect
 * - Valid tokens pass through to the React layer for client-side processing
 */
export function createSharePreviewMiddleware() {
    return (req, res, next) => {
        try {
            const {pathname, search} = parseRequestUrl(req)
            const params = new URLSearchParams(search)

            if (!params.has(SHARE_PREVIEW_QUERY_PARAM)) return next()

            const token = params.get(SHARE_PREVIEW_QUERY_PARAM)
            if (!token) {
                res.set('Cache-Control', 'no-store')
                return res.redirect(302, buildCleanUrl(pathname, params))
            }

            return next()
        } catch {
            return next()
        }
    }
}
