/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {parseRequestUrl} from '../../utils/ssr-server/utils'

export const SHARE_PREVIEW_QUERY_PARAM = 'previewContext'
export const SHARE_PREVIEW_COOKIE_NAME = 'cc-share-preview'

function buildCleanUrl(pathname, params) {
    params.delete(SHARE_PREVIEW_QUERY_PARAM)
    const cleanSearch = params.toString()
    const safePath = pathname.replace(/^\/\/+/, '/')
    return cleanSearch ? `${safePath}?${cleanSearch}` : safePath
}

function getJwtExpiry(token) {
    try {
        const payload = token.split('.')[1]
        if (!payload) return undefined
        const padded = payload
            .replace(/-/g, '+')
            .replace(/_/g, '/')
            .padEnd(payload.length + ((4 - (payload.length % 4)) % 4), '=')
        const json =
            typeof atob === 'function' ? atob(padded) : Buffer.from(payload, 'base64url').toString()
        const decoded = JSON.parse(json)
        return typeof decoded.exp === 'number' ? decoded.exp : undefined
    } catch {
        return undefined
    }
}

/**
 * Returns true if the share-preview cookie is present in the given cookie header string.
 */
export function isPreviewActive(cookieHeader) {
    if (!cookieHeader) return false
    return cookieHeader.split(';').some((c) => c.trim().startsWith(`${SHARE_PREVIEW_COOKIE_NAME}=`))
}

/**
 * Returns a Set-Cookie value to mark the session as a share-preview session.
 * If a JWT token is provided, the cookie Max-Age is derived from the token's exp claim.
 */
export function serializePreviewCookie(token) {
    let maxAge = ''
    let cookieValue = '1'
    if (token) {
        const exp = getJwtExpiry(token)
        if (exp) {
            const seconds = Math.max(0, exp - Math.floor(Date.now() / 1000))
            maxAge = `; Max-Age=${seconds}`
            cookieValue = String(exp)
        }
    }
    return `${SHARE_PREVIEW_COOKIE_NAME}=${cookieValue}; Path=/; SameSite=Lax; Secure${maxAge}`
}

/**
 * Returns the JWT exp timestamp from the share-preview cookie, or undefined.
 */
export function getPreviewExpiry(cookieHeader) {
    if (!cookieHeader) return undefined
    for (const c of cookieHeader.split(';')) {
        const trimmed = c.trim()
        if (trimmed.startsWith(`${SHARE_PREVIEW_COOKIE_NAME}=`)) {
            const value = Number(trimmed.split('=')[1])
            return Number.isFinite(value) && value > 0 ? value : undefined
        }
    }
    return undefined
}

/**
 * Returns a Set-Cookie value that clears the share-preview cookie.
 */
export function serializeClearPreviewCookie() {
    return `${SHARE_PREVIEW_COOKIE_NAME}=; Path=/; SameSite=Lax; Secure; Max-Age=0`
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
