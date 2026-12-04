/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {ShopperExperience} from 'commerce-sdk-isomorphic'

jest.mock('@salesforce/pwa-kit-runtime/utils/ssr-config', () => ({
    getConfig: jest.fn(() => ({
        app: {
            commerceAPI: {
                proxyPath: '/mobify/proxy/api',
                parameters: {
                    clientId: 'test-client',
                    organizationId: 'f_ecom_test_001',
                    shortCode: 'testshort',
                    siteId: 'RefArch'
                }
            }
        }
    }))
}))

jest.mock('@salesforce/pwa-kit-react-sdk/utils/url', () => ({
    getAppOrigin: jest.fn(() => 'https://test-app.com')
}))

jest.mock('@salesforce/pwa-kit-runtime/utils/logger-instance', () => ({
    __esModule: true,
    default: {warn: jest.fn(), error: jest.fn(), info: jest.fn(), log: jest.fn()}
}))

const mockApplyPreviewContext = jest.fn()
jest.mock('commerce-sdk-isomorphic', () => ({
    ShopperExperience: jest.fn().mockImplementation(() => ({
        applyPreviewContext: mockApplyPreviewContext
    }))
}))

let capturedOptions
jest.mock('@salesforce/pwa-kit-runtime/ssr/server/share-preview', () => ({
    createSharePreviewMiddleware: jest.fn((opts) => {
        capturedOptions = opts
        return jest.fn(async (_req, _res, next) => next())
    })
}))

const JWT_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3NjE5NDI0MDB9.MOCK'

describe('share-preview template wiring', () => {
    beforeEach(async () => {
        jest.clearAllMocks()
        await import('@salesforce/retail-react-app/app/middlewares/share-preview')
    })

    test('should pass applyPreviewContext that calls the wired SCAPI client', async () => {
        expect(capturedOptions).toBeDefined()
        mockApplyPreviewContext.mockResolvedValue({data: undefined, response: {status: 204}})

        const mockReq = {query: {}, headers: {}, originalUrl: '/'}
        await capturedOptions.applyPreviewContext(mockReq, JWT_TOKEN)

        expect(ShopperExperience).toHaveBeenCalledWith(
            expect.objectContaining({
                parameters: expect.objectContaining({
                    organizationId: 'f_ecom_test_001',
                    siteId: 'RefArch'
                }),
                proxy: 'https://test-app.com/mobify/proxy/api',
                throwOnBadResponse: true
            })
        )
        expect(mockApplyPreviewContext).toHaveBeenCalledWith({
            body: {token: JWT_TOKEN}
        })
    })

    test('should pass getLogger that returns the runtime logger', () => {
        expect(capturedOptions.getLogger).toBeDefined()
        const result = capturedOptions.getLogger()
        expect(result).toBeDefined()
        expect(result.info).toBeDefined()
        expect(result.warn).toBeDefined()
    })
})
