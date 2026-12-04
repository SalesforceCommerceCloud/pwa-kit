/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {parseRequestUrl} from '../../utils/ssr-server/utils'

export const SHARE_PREVIEW_QUERY_PARAM = 'previewContext'

const fallbackLogger = {
    info: (msg, meta) => console.info(msg, meta),
    warn: (msg, meta) => console.warn(msg, meta)
}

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

export function createSharePreviewMiddleware(options) {
    return async (req, res, next) => {
        try {
            if (process.env.DEPLOY_TARGET === 'production') {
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

            const logger = options.getLogger?.(req) ?? fallbackLogger

            try {
                await options.applyPreviewContext(req, token)
                logger.info('SharePreview: applied successfully')
            } catch (error) {
                const normalized =
                    error instanceof Error
                        ? {message: error.message, stack: error.stack}
                        : {value: error}
                logger.warn('SharePreview: apply failed, redirecting to strip invalid token', {
                    error: normalized
                })
            }

            res.set('Cache-Control', 'no-store')
            return res.redirect(302, buildCleanUrl(req))
        } catch (error) {
            return next(error)
        }
    }
}
