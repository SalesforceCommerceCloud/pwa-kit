/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {parseRequestUrl} from '../../utils/ssr-server/utils'

export const SHARE_PREVIEW_QUERY_PARAM = 'previewContext'

function buildCleanUrl(req) {
    try {
        const {pathname, search} = parseRequestUrl(req)
        const params = new URLSearchParams(search)
        params.delete(SHARE_PREVIEW_QUERY_PARAM)
        const cleanSearch = params.toString()
        const safePath = pathname.replace(/^\/\/+/, '/')
        return cleanSearch ? `${safePath}?${cleanSearch}` : safePath
    } catch {
        return '/'
    }
}

function hasParam(req) {
    try {
        const {search} = parseRequestUrl(req)
        return new URLSearchParams(search).has(SHARE_PREVIEW_QUERY_PARAM)
    } catch {
        return false
    }
}

/**
 * Express middleware that guards the previewContext query param.
 * - Disabled in production
 * - Strips empty/invalid tokens via redirect
 * - Valid tokens pass through to the React layer for processing
 */
export function createSharePreviewMiddleware() {
    return (req, res, next) => {
        try {
            if (process.env.DEPLOY_TARGET === 'production') {
                if (hasParam(req)) {
                    res.set('Cache-Control', 'no-store')
                    return res.redirect(302, buildCleanUrl(req))
                }
                return next()
            }

            const token = req.query?.[SHARE_PREVIEW_QUERY_PARAM]
            if (!token || typeof token !== 'string') {
                if (hasParam(req)) {
                    res.set('Cache-Control', 'no-store')
                    return res.redirect(302, buildCleanUrl(req))
                }
                return next()
            }

            return next()
        } catch (error) {
            return next(error)
        }
    }
}
