/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import {createSharePreviewMiddleware, SHARE_PREVIEW_QUERY_PARAM} from './share-preview'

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
    const originalDeployTarget = process.env.DEPLOY_TARGET

    const middleware = createSharePreviewMiddleware()

    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.DEPLOY_TARGET
        next = jest.fn()
        res = createRes()
    })

    afterEach(() => {
        if (originalDeployTarget === undefined) {
            delete process.env.DEPLOY_TARGET
        } else {
            process.env.DEPLOY_TARGET = originalDeployTarget
        }
    })

    describe('production guard', () => {
        test('should call next() in production when no param present', async () => {
            process.env.DEPLOY_TARGET = 'production'
            await middleware(createReq({query: {}, originalUrl: '/product/123'}), res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(res.redirect).not.toHaveBeenCalled()
        })

        test('should strip param and redirect in production when param is present', async () => {
            process.env.DEPLOY_TARGET = 'production'
            await middleware(createReq(), res, next)

            expect(next).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/some/path')
            expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
        })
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
