/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import {
    createSharePreviewMiddleware,
    isPreviewActive,
    getPreviewExpiry,
    serializePreviewCookie,
    serializeClearPreviewCookie,
    SHARE_PREVIEW_QUERY_PARAM,
    SHARE_PREVIEW_COOKIE_NAME
} from './share-preview'

const JWT_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3NjE5NDI0MDB9.MOCK'

const createReq = ({query, originalUrl} = {}) => {
    const url = originalUrl || `/some/path?${SHARE_PREVIEW_QUERY_PARAM}=${JWT_TOKEN}`
    return {
        query: query === undefined ? {[SHARE_PREVIEW_QUERY_PARAM]: JWT_TOKEN} : query,
        originalUrl: url,
        url,
        headers: {}
    }
}

const createRes = () => ({
    redirect: jest.fn(),
    set: jest.fn()
})

describe('createSharePreviewMiddleware', () => {
    let next
    let res

    const middleware = createSharePreviewMiddleware()

    beforeEach(() => {
        jest.clearAllMocks()
        next = jest.fn()
        res = createRes()
    })

    describe('invalid token guards', () => {
        test('should call next() when query param is missing', async () => {
            await middleware(createReq({query: {}, originalUrl: '/product/123'}), res, next)

            expect(next).toHaveBeenCalledTimes(1)
        })

        test('should redirect to strip empty previewContext param', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: '', other: 'keep'},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=&other=keep`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123?other=keep')
        })

        test('should redirect to strip previewContext param with no value', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: ''},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123')
        })
    })

    describe('valid token passthrough', () => {
        test('should call next() when token is valid', async () => {
            await middleware(createReq(), res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(res.redirect).not.toHaveBeenCalled()
        })

        test('should pass through with other query params preserved', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: JWT_TOKEN, other: 'keep'},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=${JWT_TOKEN}&other=keep`
            })

            await middleware(req, res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(res.redirect).not.toHaveBeenCalled()
        })

        test('should not set Cache-Control on valid token passthrough', async () => {
            await middleware(createReq(), res, next)

            expect(res.set).not.toHaveBeenCalled()
        })
    })

    describe('cache control', () => {
        test('should set Cache-Control: no-store on redirect for empty param', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: ''},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=`
            })

            await middleware(req, res, next)

            expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
        })

        test('should not set Cache-Control when no preview param is present', async () => {
            await middleware(createReq({query: {}, originalUrl: '/product/123'}), res, next)

            expect(res.set).not.toHaveBeenCalled()
        })
    })

    describe('error handling', () => {
        test('should call next() gracefully when URL is malformed and no token', async () => {
            const req = {
                query: {[SHARE_PREVIEW_QUERY_PARAM]: ''},
                originalUrl: 'http://[invalid',
                url: 'http://[invalid',
                headers: {}
            }

            await middleware(req, res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(next).toHaveBeenCalledWith()
        })

        test('should not produce a protocol-relative redirect for double-slash paths', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: ''},
                originalUrl: `//attacker.example/?${SHARE_PREVIEW_QUERY_PARAM}=`
            })

            await middleware(req, res, next)

            const [, location] = res.redirect.mock.calls[0]
            expect(location).not.toMatch(/^\/\//)
        })
    })
})

describe('isPreviewActive', () => {
    test('should return true when preview cookie is present', () => {
        expect(isPreviewActive(`${SHARE_PREVIEW_COOKIE_NAME}=1`)).toBe(true)
    })

    test('should return true when preview cookie is among other cookies', () => {
        expect(isPreviewActive(`other=val; ${SHARE_PREVIEW_COOKIE_NAME}=1; another=abc`)).toBe(true)
    })

    test('should return false when preview cookie is absent', () => {
        expect(isPreviewActive(undefined)).toBe(false)
        expect(isPreviewActive('')).toBe(false)
    })

    test('should return false when only other cookies are present', () => {
        expect(isPreviewActive('session=abc; other=123')).toBe(false)
    })
})

describe('serializePreviewCookie', () => {
    test('should return a session cookie when no token is provided', () => {
        expect(serializePreviewCookie()).toBe(
            `${SHARE_PREVIEW_COOKIE_NAME}=1; Path=/; SameSite=Lax; Secure`
        )
    })

    test('should store exp timestamp as cookie value and include Max-Age', () => {
        const futureExp = Math.floor(Date.now() / 1000) + 3600
        const payload = Buffer.from(JSON.stringify({exp: futureExp})).toString('base64url')
        const token = `eyJhbGciOiJIUzI1NiJ9.${payload}.MOCK`
        const cookie = serializePreviewCookie(token)
        expect(cookie).toMatch(
            new RegExp(
                `${SHARE_PREVIEW_COOKIE_NAME}=${futureExp}; Path=/; SameSite=Lax; Secure; Max-Age=\\d+`
            )
        )
    })

    test('should fall back to value "1" when JWT has no exp claim', () => {
        const payload = Buffer.from(JSON.stringify({sub: 'test'})).toString('base64url')
        const token = `eyJhbGciOiJIUzI1NiJ9.${payload}.MOCK`
        expect(serializePreviewCookie(token)).toBe(
            `${SHARE_PREVIEW_COOKIE_NAME}=1; Path=/; SameSite=Lax; Secure`
        )
    })

    test('should set Max-Age=0 when JWT is already expired', () => {
        const pastExp = Math.floor(Date.now() / 1000) - 100
        const payload = Buffer.from(JSON.stringify({exp: pastExp})).toString('base64url')
        const token = `eyJhbGciOiJIUzI1NiJ9.${payload}.MOCK`
        expect(serializePreviewCookie(token)).toContain('Max-Age=0')
    })
})

describe('serializeClearPreviewCookie', () => {
    test('should return a cookie with Max-Age=0', () => {
        expect(serializeClearPreviewCookie()).toBe(
            `${SHARE_PREVIEW_COOKIE_NAME}=; Path=/; SameSite=Lax; Secure; Max-Age=0`
        )
    })
})

describe('getPreviewExpiry', () => {
    test('should return the exp timestamp from the cookie value', () => {
        const exp = Math.floor(Date.now() / 1000) + 86400
        expect(getPreviewExpiry(`${SHARE_PREVIEW_COOKIE_NAME}=${exp}`)).toBe(exp)
    })

    test('should return undefined when cookie is not present', () => {
        expect(getPreviewExpiry(undefined)).toBeUndefined()
        expect(getPreviewExpiry('')).toBeUndefined()
        expect(getPreviewExpiry('other=abc')).toBeUndefined()
    })

    test('should return undefined for non-numeric cookie value', () => {
        expect(getPreviewExpiry(`${SHARE_PREVIEW_COOKIE_NAME}=abc`)).toBeUndefined()
    })

    test('should return undefined for empty cookie value', () => {
        expect(getPreviewExpiry(`${SHARE_PREVIEW_COOKIE_NAME}=`)).toBeUndefined()
    })
})
