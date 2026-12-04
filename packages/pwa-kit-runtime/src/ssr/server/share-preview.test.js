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
    const mockLogger = {info: jest.fn(), warn: jest.fn()}
    const mockApplyPreviewContext = jest.fn()
    let next
    let res
    const originalDeployTarget = process.env.DEPLOY_TARGET

    const middleware = createSharePreviewMiddleware({
        applyPreviewContext: mockApplyPreviewContext,
        getLogger: () => mockLogger
    })

    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.DEPLOY_TARGET
        next = jest.fn()
        res = createRes()
        mockApplyPreviewContext.mockResolvedValue(undefined)
    })

    afterEach(() => {
        if (originalDeployTarget === undefined) {
            delete process.env.DEPLOY_TARGET
        } else {
            process.env.DEPLOY_TARGET = originalDeployTarget
        }
    })

    describe('guards', () => {
        test('should call next() in production without calling apply', async () => {
            process.env.DEPLOY_TARGET = 'production'
            await middleware(createReq(), res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(mockApplyPreviewContext).not.toHaveBeenCalled()
            expect(res.redirect).not.toHaveBeenCalled()
        })

        test('should call next() when query param is missing', async () => {
            await middleware(createReq({query: {}, originalUrl: '/product/123'}), res, next)

            expect(next).toHaveBeenCalledTimes(1)
            expect(mockApplyPreviewContext).not.toHaveBeenCalled()
        })

        test('should redirect to strip empty previewContext param', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: '', other: 'keep'},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=&other=keep`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(mockApplyPreviewContext).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123?other=keep')
        })

        test('should redirect to strip previewContext param with no value', async () => {
            const req = createReq({
                query: {[SHARE_PREVIEW_QUERY_PARAM]: ''},
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(mockApplyPreviewContext).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123')
        })
    })

    describe('apply call', () => {
        test('should call applyPreviewContext with req and token', async () => {
            await middleware(createReq(), res, next)

            expect(mockApplyPreviewContext).toHaveBeenCalledTimes(1)
            expect(mockApplyPreviewContext).toHaveBeenCalledWith(expect.anything(), JWT_TOKEN)
        })

        test('should log success when apply succeeds', async () => {
            await middleware(createReq(), res, next)

            expect(mockLogger.info).toHaveBeenCalledWith('SharePreview: applied successfully')
        })

        test('should log warning when apply throws', async () => {
            const error = new Error('API error')
            mockApplyPreviewContext.mockRejectedValueOnce(error)

            await middleware(createReq(), res, next)

            expect(mockLogger.warn).toHaveBeenCalledWith(
                'SharePreview: apply failed, redirecting to strip invalid token',
                expect.objectContaining({error: {message: 'API error', stack: expect.any(String)}})
            )
        })

        test('should redirect without previewContext param after successful apply', async () => {
            const req = createReq({
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=${JWT_TOKEN}&other=keep`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123?other=keep')
        })

        test('should redirect without previewContext param when apply throws', async () => {
            mockApplyPreviewContext.mockRejectedValueOnce(new Error('API error'))
            const req = createReq({
                originalUrl: `/product/123?${SHARE_PREVIEW_QUERY_PARAM}=${JWT_TOKEN}&other=keep`
            })

            await middleware(req, res, next)

            expect(next).not.toHaveBeenCalled()
            expect(res.redirect).toHaveBeenCalledWith(302, '/product/123?other=keep')
        })

        test('should not produce a protocol-relative redirect for double-slash paths', async () => {
            const req = createReq({
                originalUrl: `//attacker.example/?${SHARE_PREVIEW_QUERY_PARAM}=${JWT_TOKEN}`
            })

            await middleware(req, res, next)

            const [, location] = res.redirect.mock.calls[0]
            expect(location).not.toMatch(/^\/\//)
        })
    })

    describe('cache control', () => {
        test('should set Cache-Control: no-store on redirect after apply', async () => {
            await middleware(createReq(), res, next)

            expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
        })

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
        test('should call next() gracefully when URL is malformed', async () => {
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

        test('should redirect to / when URL is malformed but token is present', async () => {
            const req = {
                query: {[SHARE_PREVIEW_QUERY_PARAM]: JWT_TOKEN},
                originalUrl: 'http://[invalid',
                url: 'http://[invalid',
                headers: {}
            }

            await middleware(req, res, next)

            expect(res.redirect).toHaveBeenCalledWith(302, '/')
        })
    })

    describe('fallback logger', () => {
        test('should use console.warn when no logger is provided', async () => {
            const consoleSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
            const error = new Error('API error')
            mockApplyPreviewContext.mockRejectedValueOnce(error)
            const noLoggerMiddleware = createSharePreviewMiddleware({
                applyPreviewContext: mockApplyPreviewContext
            })

            await noLoggerMiddleware(createReq(), res, next)

            expect(consoleSpy).toHaveBeenCalledWith(
                'SharePreview: apply failed, redirecting to strip invalid token',
                expect.objectContaining({error: {message: 'API error', stack: expect.any(String)}})
            )
            consoleSpy.mockRestore()
        })
    })
})
