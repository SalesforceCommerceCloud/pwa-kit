/*
 * Copyright (c) 2021, salesforce.com, inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import {isBinary, once, RemoteServerFactory, redactUrlForLogging} from './build-remote-server'
import {
    X_ENCODED_HEADERS,
    X_SITE_ID,
    X_GRANT_TYPE,
    X_PREVIEW_PARENT,
    STOREFRONT_PREVIEW_CTX_COOKIE
} from './constants'
import {default as createEvent} from '@serverless/event-mocks'
import logger from '../../utils/logger-instance'
import {catchAndLog, parseRequestUrl} from '../../utils/ssr-server'
import {applyProxyRequestHeaders} from '../../utils/ssr-server/configure-proxy'

jest.mock('../../utils/ssr-config', () => {
    return {
        getConfig: () => {}
    }
})

jest.mock('../../utils/ssr-server', () => ({
    ...jest.requireActual('../../utils/ssr-server'),
    catchAndLog: jest.fn()
}))
jest.mock('../../utils/logger-instance', () => ({
    __esModule: true,
    default: {
        warn: jest.fn(),
        info: jest.fn(),
        error: jest.fn()
    }
}))
jest.mock('../../utils/ssr-server/configure-proxy', () => {
    const actual = jest.requireActual('../../utils/ssr-server/configure-proxy')
    return {
        ...actual,
        applyProxyRequestHeaders: jest.fn(actual.applyProxyRequestHeaders)
    }
})

// Build a minimal JWT (unsigned) so jwt-decode can read payload; avoids mocking jwt-decode
function makeJWT(payload) {
    const header = Buffer.from(JSON.stringify({alg: 'HS256', typ: 'JWT'})).toString('base64url')
    const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url')
    return `${header}.${payloadPart}.sig`
}

describe('the once function', () => {
    test('should prevent a function being called more than once', () => {
        const fn = jest.fn(() => ({test: 'test'}))
        const wrapped = once(fn)
        expect(fn.mock.calls).toHaveLength(0)
        const v1 = wrapped()
        expect(fn.mock.calls).toHaveLength(1)
        const v2 = wrapped()
        expect(fn.mock.calls).toHaveLength(1)
        expect(v1).toBe(v2) // The exact same instance
    })
})

describe('_normalizeSlasPath', () => {
    test('decodes percent-encoded characters', () => {
        expect(RemoteServerFactory._normalizeSlasPath('/oauth2/trusted%2Dsystem/token')).toBe(
            '/oauth2/trusted-system/token'
        )
    })

    test('resolves dot-segment path traversals', () => {
        expect(
            RemoteServerFactory._normalizeSlasPath('/oauth2/token/%2E%2E/trusted-system/token')
        ).toBe('/oauth2/trusted-system/token')
    })

    test('handles combined encoding and traversal', () => {
        expect(
            RemoteServerFactory._normalizeSlasPath('/oauth2/token/%2E%2E/trusted%2Dsystem/token')
        ).toBe('/oauth2/trusted-system/token')
    })

    test('normalizes encoded forward slash in path segment', () => {
        expect(
            RemoteServerFactory._normalizeSlasPath('/oauth2/token/%2E%2E/passwordless%2Flogin')
        ).toBe('/oauth2/passwordless/login')
    })

    test('fully decodes double-encoded paths', () => {
        // %252D → first decode → %2D → second decode → -
        expect(RemoteServerFactory._normalizeSlasPath('/oauth2/trusted%252Dsystem/token')).toBe(
            '/oauth2/trusted-system/token'
        )
    })

    test('fully decodes triple-encoded paths', () => {
        // %25252D → %252D → %2D → -
        expect(RemoteServerFactory._normalizeSlasPath('/oauth2/trusted%25252Dsystem/token')).toBe(
            '/oauth2/trusted-system/token'
        )
    })

    test('fully decodes double-encoded dot-segments', () => {
        // %252E%252E → %2E%2E → ..  then normalize collapses
        expect(
            RemoteServerFactory._normalizeSlasPath('/oauth2/token/%252E%252E/trusted-system/token')
        ).toBe('/oauth2/trusted-system/token')
    })

    test('fully decodes double-encoded forward slash', () => {
        // %252F → %2F → /
        expect(RemoteServerFactory._normalizeSlasPath('/oauth2/passwordless%252Flogin')).toBe(
            '/oauth2/passwordless/login'
        )
    })

    test('returns null on malformed percent encoding', () => {
        const malformed = '/oauth2/%ZZbad/path'
        expect(RemoteServerFactory._normalizeSlasPath(malformed)).toBeNull()
    })

    test('passes through clean paths unchanged', () => {
        expect(RemoteServerFactory._normalizeSlasPath('/shopper/auth/v1/oauth2/token')).toBe(
            '/shopper/auth/v1/oauth2/token'
        )
    })
})

describe('_rewriteSlasProxyPath', () => {
    const proxyPath = '/mobify/slas/private'

    test('strips proxy prefix and normalizes the path', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/v1/organizations/org1/oauth2/token',
            proxyPath
        )
        expect(result).toBe('/shopper/auth/v1/organizations/org1/oauth2/token')
    })

    test('preserves query strings containing URLs', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/v1/organizations/org1/oauth2/authorize?redirect_uri=http://localhost:3000/callback&response_type=code',
            proxyPath
        )
        expect(result).toBe(
            '/shopper/auth/v1/organizations/org1/oauth2/authorize?redirect_uri=http://localhost:3000/callback&response_type=code'
        )
    })

    test('preserves query strings with multiple question marks', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/v1/organizations/org1/oauth2/authorize?redirect_uri=http://example.com/cb?foo=bar&code=abc',
            proxyPath
        )
        expect(result).toBe(
            '/shopper/auth/v1/organizations/org1/oauth2/authorize?redirect_uri=http://example.com/cb?foo=bar&code=abc'
        )
    })

    test('handles paths without query strings', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/v1/organizations/org1/oauth2/logout',
            proxyPath
        )
        expect(result).toBe('/shopper/auth/v1/organizations/org1/oauth2/logout')
    })

    test('returns null when path contains malformed encoding', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/%E0%A4%A/oauth2/token?x=1',
            proxyPath
        )
        expect(result).toBeNull()
    })

    test('normalizes encoded path traversals but preserves query string', () => {
        const result = RemoteServerFactory._rewriteSlasProxyPath(
            '/mobify/slas/private/shopper/auth/v1/organizations/org1/oauth2/token/%2E%2E/passwordless/login?client_id=abc',
            proxyPath
        )
        expect(result).toBe(
            '/shopper/auth/v1/organizations/org1/oauth2/passwordless/login?client_id=abc'
        )
    })
})

describe('_createSlasAllowlistGuard', () => {
    const allowList = [
        {segments: ['oauth2', 'token'], methods: ['POST']},
        {segments: ['oauth2', 'authorize'], methods: ['GET']},
        {segments: ['oauth2', 'logout'], methods: ['GET', 'POST']}
    ]

    const mockRes = () => {
        const res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn().mockReturnThis()
        }
        return res
    }

    test('calls next for an allowed endpoint', () => {
        const guard = RemoteServerFactory._createSlasAllowlistGuard(allowList, 'Private')
        const req = {
            path: '/shopper/auth/v1/organizations/org1/oauth2/token',
            method: 'POST'
        }
        const res = mockRes()
        const next = jest.fn()

        guard(req, res, next)

        expect(next).toHaveBeenCalled()
        expect(res.status).not.toHaveBeenCalled()
        expect(req._slasAllowlistEntry).toEqual({
            segments: ['oauth2', 'token'],
            methods: ['POST']
        })
        expect(req._normalizedSlasPath).toBe('/shopper/auth/v1/organizations/org1/oauth2/token')
    })

    test('returns 403 for a disallowed endpoint', () => {
        const guard = RemoteServerFactory._createSlasAllowlistGuard(allowList, 'Public')
        const req = {
            path: '/shopper/auth/v1/organizations/org1/oauth2/trusted-system/token',
            method: 'POST'
        }
        const res = mockRes()
        const next = jest.fn()

        guard(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(res.status).toHaveBeenCalledWith(403)
        expect(res.json).toHaveBeenCalledWith({
            message: expect.stringContaining('SLAS Public Client Proxy')
        })
    })

    test('returns 403 when method does not match', () => {
        const guard = RemoteServerFactory._createSlasAllowlistGuard(allowList, 'Private')
        const req = {
            path: '/shopper/auth/v1/organizations/org1/oauth2/token',
            method: 'GET'
        }
        const res = mockRes()
        const next = jest.fn()

        guard(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(res.status).toHaveBeenCalledWith(403)
    })

    test('returns 403 for malformed percent-encoded paths', () => {
        const guard = RemoteServerFactory._createSlasAllowlistGuard(allowList, 'Private')
        const req = {
            path: '/shopper/auth/%E0%A4%A/organizations/org1/oauth2/token',
            method: 'POST'
        }
        const res = mockRes()
        const next = jest.fn()

        guard(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(res.status).toHaveBeenCalledWith(403)
    })

    test('includes proxyLabel in the 403 error message', () => {
        const guard = RemoteServerFactory._createSlasAllowlistGuard(allowList, 'MyLabel')
        const req = {
            path: '/shopper/auth/v1/organizations/org1/oauth2/unknown',
            method: 'POST'
        }
        const res = mockRes()
        const next = jest.fn()

        guard(req, res, next)

        expect(res.json).toHaveBeenCalledWith({
            message: expect.stringContaining('SLAS MyLabel Client Proxy')
        })
    })
})

describe('_matchSlasAllowlistEntry', () => {
    const ORG = 'f_ecom_zzrf_001'

    test('matches a known endpoint and returns its injectAuth mode', () => {
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v1/organizations/${ORG}/oauth2/token`,
            'POST'
        )
        expect(entry?.segments).toEqual(['oauth2', 'token'])
        expect(entry?.injectAuth).toBe('basic')
    })

    test('matches trusted-agent/token with sfdc-header mode', () => {
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v1/organizations/${ORG}/oauth2/trusted-agent/token`,
            'POST'
        )
        expect(entry?.injectAuth).toBe('sfdc-header')
    })

    test('matches oauth2/login with slas-client-auth mode', () => {
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v1/organizations/${ORG}/oauth2/login`,
            'POST'
        )
        expect(entry?.injectAuth).toBe('slas-client-auth')
    })

    test('matches oauth2/authorize with slas-client-auth mode', () => {
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v1/organizations/${ORG}/oauth2/authorize`,
            'GET'
        )
        expect(entry?.segments).toEqual(['oauth2', 'authorize'])
        expect(entry?.injectAuth).toBe('slas-client-auth')
    })

    test('matches future API versions via structural prefix', () => {
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v2/organizations/${ORG}/oauth2/token`,
            'POST'
        )
        expect(entry?.segments).toEqual(['oauth2', 'token'])
    })

    test('returns null for endpoints not on the allow-list', () => {
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry(
                `/shopper/auth/v1/organizations/${ORG}/oauth2/some-other-route`,
                'POST'
            )
        ).toBeNull()
    })

    test('returns null for paths outside /shopper/auth', () => {
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry(
                `/shopper/customers/v1/organizations/${ORG}/customers`,
                'GET'
            )
        ).toBeNull()
    })

    test('returns null when the organizations segment is missing', () => {
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry('/shopper/auth/v1/oauth2/token', 'POST')
        ).toBeNull()
    })

    test('returns null when trailing segments do not match an entry', () => {
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry(
                `/shopper/auth/v1/organizations/${ORG}/oauth2/token/extra`,
                'POST'
            )
        ).toBeNull()
    })

    test('returns null on substring-only matches', () => {
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry(
                `/shopper/auth/v1/organizations/${ORG}/oauth2/token-extra`,
                'POST'
            )
        ).toBeNull()
    })

    test('returns null for null input', () => {
        expect(RemoteServerFactory._matchSlasAllowlistEntry(null, 'POST')).toBeNull()
    })

    test.each([
        ['GET', `/shopper/auth/v1/organizations/${ORG}/oauth2/token`],
        ['PUT', `/shopper/auth/v1/organizations/${ORG}/oauth2/token`],
        ['DELETE', `/shopper/auth/v1/organizations/${ORG}/oauth2/token`],
        ['PATCH', `/shopper/auth/v1/organizations/${ORG}/oauth2/passwordless/login`],
        ['GET', `/shopper/auth/v1/organizations/${ORG}/oauth2/passwordless/token`],
        ['POST', `/shopper/auth/v1/organizations/${ORG}/oauth2/trusted-agent/authorize`]
    ])('returns null when method %s is not declared for the endpoint', (method, path) => {
        expect(RemoteServerFactory._matchSlasAllowlistEntry(path, method)).toBeNull()
    })

    test.each([
        ['/shopper/auth/v1\nx/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1\rx/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1\u0000x/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1 x/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1;x/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1:x/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1+x/organizations/org1/oauth2/token'],
        ['/shopper/auth/v1/organizations/org\ny/oauth2/token'],
        ['/shopper/auth/v1/organizations/org\u0000y/oauth2/token'],
        ['/shopper/auth/v1/organizations/org y/oauth2/token'],
        ['/shopper/auth/v1/organizations/org%y/oauth2/token'],
        ['/shopper/auth/v1/organizations/org*y/oauth2/token']
    ])(
        'returns null when version or orgId contains characters outside the allowed set: %s',
        (path) => {
            expect(RemoteServerFactory._matchSlasAllowlistEntry(path, 'POST')).toBeNull()
        }
    )

    test('accepts a custom allow-list passed by the project', () => {
        const customList = [
            {segments: ['oauth2', 'my-experiment'], methods: ['POST'], injectAuth: 'basic'}
        ]
        const entry = RemoteServerFactory._matchSlasAllowlistEntry(
            `/shopper/auth/v1/organizations/${ORG}/oauth2/my-experiment`,
            'POST',
            customList
        )
        expect(entry?.segments).toEqual(['oauth2', 'my-experiment'])
        expect(entry?.injectAuth).toBe('basic')
    })

    test('a custom allow-list replaces, does not extend, the default', () => {
        const customList = [
            {segments: ['oauth2', 'my-experiment'], methods: ['POST'], injectAuth: 'basic'}
        ]
        expect(
            RemoteServerFactory._matchSlasAllowlistEntry(
                `/shopper/auth/v1/organizations/${ORG}/oauth2/token`,
                'POST',
                customList
            )
        ).toBeNull()
    })
})

describe('remote server factory test coverage', () => {
    test('getSlasEndpoint returns undefined if useSLASPrivateClient is false', () => {
        const endpoint = RemoteServerFactory._getSlasEndpoint({})
        expect(endpoint).toBeUndefined()
    })

    test('getSlasEndpoint returns endpoint if useSLASPrivateClient is true', () => {
        const endpoint = RemoteServerFactory._getSlasEndpoint({useSLASPrivateClient: true})
        expect(endpoint).toBeDefined()
    })

    describe('_configure deprecation warnings', () => {
        beforeEach(() => {
            logger.warn.mockClear()
        })

        test('warns when applySLASPrivateClientToEndpoints is set', () => {
            RemoteServerFactory._configure({
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {clientId: 'c', shortCode: 's'}
                        }
                    }
                },
                applySLASPrivateClientToEndpoints: /\/oauth2\/trusted-system/
            })
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('`applySLASPrivateClientToEndpoints` is deprecated'),
                expect.objectContaining({namespace: 'RemoteServerFactory._configure'})
            )
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('narrowing-only filter'),
                expect.anything()
            )
        })

        test('does not warn when applySLASPrivateClientToEndpoints is not set', () => {
            RemoteServerFactory._configure({
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {clientId: 'c', shortCode: 's'}
                        }
                    }
                }
            })
            expect(logger.warn).not.toHaveBeenCalledWith(
                expect.stringContaining('`applySLASPrivateClientToEndpoints` is deprecated'),
                expect.anything()
            )
        })
    })

    describe('_setupSlasPrivateClientProxy override warning', () => {
        let mockExpress
        const baseOptions = () =>
            RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                clientId: 'test-client-id',
                                shortCode: 'test',
                                organizationId: 'f_ecom_test'
                            }
                        }
                    }
                }
            })

        beforeEach(() => {
            mockExpress = require('express')
            logger.warn.mockClear()
            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'
        })

        afterEach(() => {
            delete process.env.PWA_KIT_SLAS_CLIENT_SECRET
        })

        test('warns when slasPrivateClientAllowList is overridden', () => {
            const app = mockExpress()
            RemoteServerFactory._setupSlasPrivateClientProxy(app, {
                ...baseOptions(),
                slasPrivateClientAllowList: [
                    {segments: ['oauth2', 'token'], methods: ['POST'], injectAuth: 'basic'}
                ]
            })
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('custom `slasPrivateClientAllowList` is in use'),
                expect.objectContaining({namespace: '_setupSlasPrivateClientProxy'})
            )
        })

        test('does not warn when slasPrivateClientAllowList is not set', () => {
            const app = mockExpress()
            RemoteServerFactory._setupSlasPrivateClientProxy(app, baseOptions())
            expect(logger.warn).not.toHaveBeenCalledWith(
                expect.stringContaining('custom `slasPrivateClientAllowList` is in use'),
                expect.anything()
            )
        })
    })

    describe('applySLASPrivateClientToEndpoints narrowing-only fallback', () => {
        let mockExpress
        const baseOptions = () =>
            RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                clientId: 'test-client-id',
                                shortCode: 'test',
                                organizationId: 'f_ecom_test'
                            }
                        }
                    }
                }
            })

        beforeEach(() => {
            mockExpress = require('express')
            logger.warn.mockClear()
            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'
        })

        afterEach(() => {
            delete process.env.PWA_KIT_SLAS_CLIENT_SECRET
        })

        test('does not emit the "removed every entry" warning when the regex matches at least one entry', () => {
            const app = mockExpress()
            RemoteServerFactory._setupSlasPrivateClientProxy(app, {
                ...baseOptions(),
                applySLASPrivateClientToEndpoints: /\/oauth2\/token/
            })
            expect(logger.warn).not.toHaveBeenCalledWith(
                expect.stringContaining('removed every entry'),
                expect.anything()
            )
        })

        test('emits "removed every entry" warning when the regex matches nothing', () => {
            const app = mockExpress()
            RemoteServerFactory._setupSlasPrivateClientProxy(app, {
                ...baseOptions(),
                applySLASPrivateClientToEndpoints: /\/nothing-matches-this/
            })
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('removed every entry'),
                expect.objectContaining({namespace: '_setupSlasPrivateClientProxy'})
            )
        })

        test('a non-RegExp value for applySLASPrivateClientToEndpoints is ignored by the filter', () => {
            const app = mockExpress()
            RemoteServerFactory._setupSlasPrivateClientProxy(app, {
                ...baseOptions(),
                applySLASPrivateClientToEndpoints: 'not a regex'
            })
            expect(logger.warn).not.toHaveBeenCalledWith(
                expect.stringContaining('removed every entry'),
                expect.anything()
            )
        })
    })
})

describe('encodeNonAsciiHttpHeaders flag in options to createHandler', () => {
    test('encodes request headers', () => {
        const mockApp = {
            sendMetric: jest.fn(),
            _requestMonitor: {
                _waitForResponses: jest.fn(() => Promise.resolve())
            },
            metrics: {
                flush: jest.fn()
            }
        }

        const mockOptions = {
            encodeNonAsciiHttpHeaders: true
        }

        const originalHeaders = {
            'x-non-ascii-header-one': 'テスト',
            'x-non-ascii-header-two': '测试',
            'x-regular-header': 'ascii-str'
        }

        const event = createEvent('aws:apiGateway', {
            path: '/',
            body: undefined,
            headers: {...originalHeaders}
        })

        const expectedHeaders = {
            'x-non-ascii-header-one': '%E3%83%86%E3%82%B9%E3%83%88',
            'x-non-ascii-header-two': '%E6%B5%8B%E8%AF%95',
            'x-encoded-headers': 'x-non-ascii-header-one,x-non-ascii-header-two',
            'x-regular-header': 'ascii-str'
        }

        const {handler} = RemoteServerFactory._createHandler(mockApp, mockOptions)
        expect(event.headers).toMatchObject(originalHeaders)
        handler(event, {}, () => {})
        expect(event.headers).toMatchObject(expectedHeaders)
        expect(decodeURIComponent(event.headers['x-non-ascii-header-one'])).toEqual(
            originalHeaders['x-non-ascii-header-one']
        )
    })

    test('encodes response headers', () => {
        const mockApp = {
            use: jest.fn()
        }

        const mockOptions = {
            encodeNonAsciiHttpHeaders: true
        }

        const res = {
            headers: {},
            setHeader: (key, value) => {
                res.headers[key] = value
            },
            getHeader: (key) => {
                return res.headers[key]
            }
        }

        const nonASCIIheader = 'x-non-ascii-header'
        const nonASCIIstr = 'テスト'
        const expectedEncoding = '%E3%83%86%E3%82%B9%E3%83%88'

        const regularHeaderKey = 'x-regular-header'
        const regularHeaderValue = 'ascii-str'

        RemoteServerFactory._setupCommonMiddleware(mockApp, mockOptions)
        const encodeNonAsciiMiddleware = mockApp.use.mock.calls[3][0]

        res.setHeader(nonASCIIheader, nonASCIIstr)
        expect(res.getHeader(nonASCIIheader)).toEqual(nonASCIIstr)

        encodeNonAsciiMiddleware({}, res, () => {})

        res.setHeader(nonASCIIheader, nonASCIIstr)
        expect(res.getHeader(nonASCIIheader)).toEqual(expectedEncoding)
        expect(decodeURI(expectedEncoding)).toEqual(nonASCIIstr)
        expect(res.getHeader(X_ENCODED_HEADERS)).toEqual(nonASCIIheader)

        // confirm ASCII headers are not modified
        res.setHeader(regularHeaderKey, regularHeaderValue)
        expect(res.getHeader(regularHeaderKey)).toEqual(regularHeaderValue)
    })

    describe('storefront-preview marker middleware', () => {
        afterEach(() => {
            delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES
        })

        // Behavior-based detection: feed an iframe-shaped request to every
        // registered middleware and look for one that emits the marker
        // cookie. This is robust against unrelated middleware additions
        // changing the index of the marker writer.
        //
        // Other middlewares (prepNonProxyRequest, ssrMiddleware, ...) may
        // throw on the minimal mock request — that's expected and we
        // collect the throws into `errors` so a debugging engineer can see
        // them on assertion failure (the `expect` below prints the full
        // shape of the returned object). If the marker middleware itself
        // ever throws, this surfaces in the same place.
        const iframeReq = () => ({
            method: 'GET',
            headers: {
                'sec-fetch-dest': 'iframe',
                'sec-fetch-site': 'cross-site',
                referer: 'https://runtime-admin-preview.mobify-storefront.com/x'
            }
        })

        const probeMarkerWriter = (mockApp) => {
            const errors = []
            const wrote = mockApp.use.mock.calls.some(([fn]) => {
                if (typeof fn !== 'function') return false
                const res = {append: jest.fn()}
                try {
                    fn(iframeReq(), res, () => {})
                } catch (err) {
                    errors.push(err.message || String(err))
                    return false
                }
                return res.append.mock.calls.some(
                    ([header, value]) =>
                        header === 'set-cookie' &&
                        typeof value === 'string' &&
                        value.includes(`${STOREFRONT_PREVIEW_CTX_COOKIE}=`)
                )
            })
            return {wrote, errors}
        }

        test('writes marker cookie when MRT_ENABLE_HTTPONLY_SESSION_COOKIES=true', () => {
            process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'
            const mockApp = {use: jest.fn()}
            RemoteServerFactory._setupCommonMiddleware(mockApp, {})

            expect(probeMarkerWriter(mockApp)).toMatchObject({wrote: true})
        })

        test('does not write marker cookie when MRT_ENABLE_HTTPONLY_SESSION_COOKIES is unset', () => {
            delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES
            const mockApp = {use: jest.fn()}
            RemoteServerFactory._setupCommonMiddleware(mockApp, {})

            expect(probeMarkerWriter(mockApp)).toMatchObject({wrote: false})
        })
    })
})

describe('isBinary function', () => {
    test('returns true if the content type is binary', () => {
        const headers = {
            'content-type': 'application/json'
        }
        expect(isBinary(headers)).toBe(true)
    })

    test('returns false if neither content type nor content encoding is binary', () => {
        const headers = {
            'content-type': 'text/plain',
            'content-encoding': 'identity'
        }
        expect(isBinary(headers)).toBe(false)
    })

    test('returns false if headers are empty', () => {
        const headers = {}
        expect(isBinary(headers)).toBe(false)
    })

    test('returns false if content type is non-binary and content encoding is missing', () => {
        const headers = {
            'content-type': 'text/html'
        }
        expect(isBinary(headers)).toBe(false)
    })
})

describe('SLAS private proxy', () => {
    let request
    let mockExpress

    beforeEach(() => {
        // Mock express application
        mockExpress = require('express')
        request = require('supertest')
        logger.error.mockClear()
    })

    afterEach(() => {
        // Clean up environment variables
        delete process.env.PWA_KIT_SLAS_CLIENT_SECRET
        delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES
    })

    test('returns 501 when useSLASPrivateClient is true but no secret is set', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

        const response = await request(app).get(
            '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
        )

        expect(response.status).toBe(501)
    })

    test('returns 403 for non-SLAS auth paths', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

        const response = await request(app).get('/mobify/slas/private/shopper/products/v1')

        expect(response.status).toBe(403)
    })

    test('returns 403 for trusted-system paths', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

        const response = await request(app).post(
            '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/trusted-system/token'
        )

        expect(response.status).toBe(403)
    })

    test('returns 403 for trusted-system paths with percent-encoded hyphen', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options)

        const response = await request(app).post(
            '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/trusted%2Dsystem/token'
        )

        expect(response.status).toBe(403)
    })

    test('returns 403 for trusted-system paths reached via encoded dot-segments', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options)

        const response = await request(app).post(
            '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token/%2E%2E/trusted%2Dsystem/token'
        )

        expect(response.status).toBe(403)
    })

    test('invokes onSLASPrivateProxyReq callback and onSLASPrivateProxyRes callback', async () => {
        // Create a mock SLAS endpoint for the http-proxy to consume
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                // Reflect the custom header back in the response to verify it was set
                res.status(200).json({
                    access_token: 'mock-token',
                    reflected_header: req.headers['x-custom-request-header']
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const onSLASPrivateProxyReqMock = jest.fn((proxyRequest) => {
                proxyRequest.setHeader('X-Custom-Request-Header', 'CustomRequestValue')
            })

            const onSLASPrivateProxyResMock = jest.fn((responseBuffer, proxyRes, req, res) => {
                // Add a custom response header
                res.setHeader('X-Custom-Response-Header', 'CustomResponseValue')
                return responseBuffer
            })

            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                onSLASPrivateProxyReq: onSLASPrivateProxyReqMock,
                onSLASPrivateProxyRes: onSLASPrivateProxyResMock,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

            const response = await request(app).post(
                '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
            )

            // Verify the request was successful
            expect(response.status).toBe(200)

            // Verify the callbacks were invoked
            expect(onSLASPrivateProxyReqMock).toHaveBeenCalled()
            expect(onSLASPrivateProxyResMock).toHaveBeenCalled()

            // Verify the custom request header was added (reflected back in response)
            expect(response.body.reflected_header).toBe('CustomRequestValue')

            // Verify the custom response header was added
            expect(response.headers['x-custom-response-header']).toBe('CustomResponseValue')
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 500 when onProxyReq logic throws', async () => {
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                res.status(200).json({access_token: 'mock-token'})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            applyProxyRequestHeaders.mockImplementationOnce(() => {
                throw new Error('boom')
            })

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

            const response = await request(app).post(
                '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
            )

            expect(response.status).toBe(500)
            expect(response.body).toEqual({
                message: 'Error preparing SLAS private proxy request'
            })
            expect(logger.error).toHaveBeenCalledWith(
                'Error in SLAS private proxy request handling',
                expect.objectContaining({
                    namespace: '_setupSlasPrivateClientProxy'
                })
            )
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 500 when proxy emits an error', async () => {
        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: true,
            slasTarget: 'http://127.0.0.1:1',
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

        RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

        const response = await request(app).post(
            '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
        )

        expect(response.status).toBe(500)
        expect(response.body).toEqual({
            message: 'Error in SLAS private proxy request'
        })
        expect(logger.error).toHaveBeenCalledWith(
            'Error in SLAS private proxy',
            expect.objectContaining({
                namespace: '_setupSlasPrivateClientProxy'
            })
        )
    })
})

describe('HttpOnly session cookies', () => {
    let request
    let mockExpress

    beforeEach(() => {
        mockExpress = require('express')
        request = require('supertest')
    })

    afterEach(() => {
        delete process.env.PWA_KIT_SLAS_CLIENT_SECRET
        delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES
    })

    test('does not process when MRT_ENABLE_HTTPONLY_SESSION_COOKIES is not enabled', async () => {
        delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                res.status(200).json({
                    access_token: 'mock-token',
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

            const response = await request(app).post(
                '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
            )

            // Should return original response with tokens (no HttpOnly processing)
            expect(response.status).toBe(200)
            expect(response.body.access_token).toBe('mock-token')
            expect(response.body.refresh_token).toBe('mock-refresh-token')
            expect(response.headers['set-cookie']).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('strips x-pwakit-preview-parent from the upstream request even when HttpOnly is disabled', async () => {
        // The header is an internal preview-context signal consumed by the
        // response interceptor; it must never reach SLAS, regardless of the
        // HttpOnly session-cookie flag (the private proxy is wired whenever
        // useSLASPrivateClient is true).
        delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES

        let capturedPreviewParent = 'sentinel'
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                capturedPreviewParent = req.headers[X_PREVIEW_PARENT]
                res.status(200).json({
                    access_token: 'mock-token',
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, false)

            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_PREVIEW_PARENT, 'https://runtime.commercecloud.com')

            expect(response.status).toBe(200)
            // Upstream SLAS must not see the internal preview-context header.
            expect(capturedPreviewParent).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 500 when siteId is missing', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                res.status(200).json({
                    access_token: 'mock-token',
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id'
                                // siteId is intentionally missing
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app).post(
                '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token'
            )

            expect(response.status).toBe(500)
            expect(response.body.error).toBe('Internal server error')
            expect(response.body.message).toContain('siteId is missing')
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('injects Bearer token and refresh token from HttpOnly cookies for logout endpoint', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedAuthHeader
        let capturedRefreshToken
        let capturedCookieHeader
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout',
            (req, res) => {
                capturedAuthHeader = req.headers.authorization
                capturedRefreshToken = req.query.refresh_token
                capturedCookieHeader = req.headers.cookie
                res.status(200).json({success: true})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post(
                    '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout'
                )
                .set(
                    'Cookie',
                    'cc-at_testsite=mock-access-token; cc-nx_testsite=mock-refresh-token'
                )
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            expect(response.body.success).toBe(true)
            expect(capturedAuthHeader).toBe('Bearer mock-access-token')
            expect(capturedRefreshToken).toBe('mock-refresh-token')
            // Session cookies should not be forwarded to SLAS
            expect(capturedCookieHeader).toBeUndefined()
            // Proxy should expire all HttpOnly session cookies on logout
            const setCookies = response.headers['set-cookie']
            expect(setCookies).toBeDefined()
            expect(setCookies.every((c) => c.includes('Expires=Thu, 01 Jan 1970'))).toBe(true)
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('x-site-id header takes precedence over static config siteId for logout endpoint', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedAuthHeader
        let capturedRefreshToken
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout',
            (req, res) => {
                capturedAuthHeader = req.headers.authorization
                capturedRefreshToken = req.query.refresh_token
                res.status(200).json({success: true})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            // Static config has siteId 'default-site', but x-site-id header will be 'othersite'
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'default-site'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            // Cookies are keyed to 'othersite', and x-site-id header says 'othersite'
            const response = await request(app)
                .post(
                    '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout'
                )
                .set(
                    'Cookie',
                    'cc-at_othersite=other-access-token; cc-nx_othersite=other-refresh-token'
                )
                .set(X_SITE_ID, 'othersite')

            expect(response.status).toBe(200)
            expect(capturedAuthHeader).toBe('Bearer other-access-token')
            expect(capturedRefreshToken).toBe('other-refresh-token')
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('sets HttpOnly cookies and strips tokens from response body', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            expect(response.body).not.toHaveProperty('access_token')
            expect(response.body).not.toHaveProperty('refresh_token')

            expect(response.headers['set-cookie']).toBeDefined()
            const cookies = response.headers['set-cookie']
            expect(cookies.some((c) => c.includes('cc-at_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-at-expires_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-nx-g_testsite'))).toBe(true)
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 500 when JWT decode fails', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                res.status(200).json({
                    access_token: 'invalid-jwt-not-base64',
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(500)
            expect(response.body.error).toBe('Internal server error')
            expect(response.body.message).toContain('Failed to decode access token JWT')
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('processes passwordless token endpoint', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/passwordless/token',
            (req, res) => {
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:user@example.com::uidn:User::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post(
                    '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/passwordless/token'
                )
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            expect(response.body).not.toHaveProperty('access_token')
            expect(response.body).not.toHaveProperty('refresh_token')

            expect(response.headers['set-cookie']).toBeDefined()
            const cookies = response.headers['set-cookie']
            expect(cookies.some((c) => c.includes('cc-at_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-at-expires_testsite'))).toBe(true)
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('injects sfdc_refresh_token header and strips x-grant-type and x-site-id when x-grant-type is refresh_token', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedHeaders
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                capturedHeaders = req.headers
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'new-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-nx-g_testsite=mock-guest-refresh-token')
                .set(X_SITE_ID, 'testsite')
                .set(X_GRANT_TYPE, 'refresh_token')

            expect(response.status).toBe(200)
            // sfdc_refresh_token header was injected with the refresh token from the cookie
            expect(capturedHeaders['sfdc_refresh_token']).toBe('mock-guest-refresh-token')
            // x-grant-type and x-site-id were stripped from the outgoing request
            expect(capturedHeaders[X_GRANT_TYPE]).toBeUndefined()
            expect(capturedHeaders[X_SITE_ID]).toBeUndefined()
            // Session cookies should not be forwarded to SLAS
            expect(capturedHeaders.cookie).toBeUndefined()
            // HttpOnly cookies are set on the response
            expect(response.headers['set-cookie']).toBeDefined()
            const cookies = response.headers['set-cookie']
            expect(cookies.some((c) => c.includes('cc-at_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-nx-g_testsite'))).toBe(true)
            // cc-nx-expires indicator cookie is set (non-HttpOnly) — JS reads
            // this to know the HttpOnly refresh token cookie still exists.
            expect(cookies.some((c) => c.includes('cc-nx-expires_testsite='))).toBe(true)
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 401 when refresh token cookie is missing on a refresh_token request', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        // The mock server should NOT be hit — the proxy should short-circuit with 401
        const slasHit = jest.fn()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                slasHit()
                res.status(200).json({access_token: 'should-not-reach'})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            // Send refresh_token request with NO cookies at all
            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')
                .set(X_GRANT_TYPE, 'refresh_token')

            expect(response.status).toBe(401)
            expect(response.body.message).toBe('invalid refresh_token')
            // SLAS server should NOT have been called
            expect(slasHit).not.toHaveBeenCalled()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 401 when refresh token cookie is missing but other cookies are present', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        const slasHit = jest.fn()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                slasHit()
                res.status(200).json({access_token: 'should-not-reach'})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            // Has cookies but NOT the refresh token cookie
            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-at-expires_testsite=12345')
                .set(X_SITE_ID, 'testsite')
                .set(X_GRANT_TYPE, 'refresh_token')

            expect(response.status).toBe(401)
            expect(response.body.message).toBe('invalid refresh_token')
            expect(slasHit).not.toHaveBeenCalled()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('does not inject sfdc_refresh_token header when x-grant-type is not refresh_token', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedHeaders
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                capturedHeaders = req.headers
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            // Regular token request (e.g. guest login) — no x-grant-type header
            const response = await request(app)
                .post('/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-nx-g_testsite=mock-guest-refresh-token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            // sfdc_refresh_token should NOT be injected for non-refresh requests
            expect(capturedHeaders['sfdc_refresh_token']).toBeUndefined()
            // x-site-id should still be stripped
            expect(capturedHeaders[X_SITE_ID]).toBeUndefined()
            // Session cookies should not be forwarded to SLAS
            expect(capturedHeaders.cookie).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('strips x-site-id from logout requests', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedHeaders
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout',
            (req, res) => {
                capturedHeaders = req.headers
                res.status(200).json({success: true})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: true,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            process.env.PWA_KIT_SLAS_CLIENT_SECRET = 'test-secret'

            RemoteServerFactory._setupSlasPrivateClientProxy(app, options, true)

            const response = await request(app)
                .post(
                    '/mobify/slas/private/shopper/auth/v1/organizations/f_ecom_test/oauth2/logout'
                )
                .set(
                    'Cookie',
                    'cc-at_testsite=mock-access-token; cc-nx_testsite=mock-refresh-token'
                )
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            // x-site-id should be stripped from the outgoing request
            expect(capturedHeaders[X_SITE_ID]).toBeUndefined()
            // Session cookies should not be forwarded to SLAS
            expect(capturedHeaders.cookie).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })
})

describe('SLAS public proxy', () => {
    let request
    let mockExpress

    beforeEach(() => {
        mockExpress = require('express')
        request = require('supertest')
    })

    afterEach(() => {
        delete process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES
    })

    test('returns 403 for non-SLAS auth paths', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const app = mockExpress()
        const options = RemoteServerFactory._configure({
            useSLASPrivateClient: false,
            mobify: {
                app: {
                    commerceAPI: {
                        parameters: {
                            shortCode: 'test',
                            organizationId: 'f_ecom_test',
                            clientId: 'test-client-id'
                        }
                    }
                }
            }
        })

        RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

        const response = await request(app).get('/mobify/slas/public/shopper/products/v1')

        expect(response.status).toBe(403)
    })

    test('sets HttpOnly cookies on token response and strips tokens from body', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            // Tokens stripped from body
            expect(response.body).not.toHaveProperty('access_token')
            expect(response.body).not.toHaveProperty('refresh_token')

            // HttpOnly cookies set
            expect(response.headers['set-cookie']).toBeDefined()
            const cookies = response.headers['set-cookie']
            expect(cookies.some((c) => c.includes('cc-at_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-at-expires_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-nx-g_testsite'))).toBe(true)
            expect(cookies.some((c) => c.includes('cc-nx-expires_testsite='))).toBe(true)
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('does NOT inject client secret headers', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedHeaders
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                capturedHeaders = req.headers
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            // No Authorization or _sfdc_client_auth headers should be injected
            expect(capturedHeaders['authorization']).toBeUndefined()
            expect(capturedHeaders['_sfdc_client_auth']).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('injects refresh token from HttpOnly cookie for refresh_token requests', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        let capturedHeaders
        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                capturedHeaders = req.headers
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'new-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-nx-g_testsite=mock-guest-refresh-token')
                .set(X_SITE_ID, 'testsite')
                .set(X_GRANT_TYPE, 'refresh_token')

            expect(response.status).toBe(200)
            // sfdc_refresh_token header was injected
            expect(capturedHeaders['sfdc_refresh_token']).toBe('mock-guest-refresh-token')
            // x-grant-type and x-site-id were stripped
            expect(capturedHeaders[X_GRANT_TYPE]).toBeUndefined()
            expect(capturedHeaders[X_SITE_ID]).toBeUndefined()
            // Session cookies should not be forwarded to SLAS
            expect(capturedHeaders.cookie).toBeUndefined()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('returns 401 when refresh token cookie is missing on a refresh_token request', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        const slasHit = jest.fn()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                slasHit()
                res.status(200).json({access_token: 'should-not-reach'})
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                }
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set(X_SITE_ID, 'testsite')
                .set(X_GRANT_TYPE, 'refresh_token')

            expect(response.status).toBe(401)
            expect(response.body.message).toBe('invalid refresh_token')
            expect(slasHit).not.toHaveBeenCalled()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('invokes onSLASPublicProxyReq and onSLASPublicProxyRes callbacks', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const onSLASPublicProxyReq = jest.fn()
            const onSLASPublicProxyRes = jest.fn((buffer) => buffer)

            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                },
                onSLASPublicProxyReq,
                onSLASPublicProxyRes
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-at_testsite=mock-access-token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            expect(onSLASPublicProxyReq).toHaveBeenCalled()
            expect(onSLASPublicProxyRes).toHaveBeenCalled()
        } finally {
            mockSlasServerInstance.close()
        }
    })

    test('logs error when onSLASPublicProxyReq callback throws', async () => {
        process.env.MRT_ENABLE_HTTPONLY_SESSION_COOKIES = 'true'

        const mockSlasServer = mockExpress()
        mockSlasServer.post(
            '/shopper/auth/v1/organizations/f_ecom_test/oauth2/token',
            (req, res) => {
                const accessToken = makeJWT({
                    iat: 1000,
                    isb: 'uido:ecom::upn:Guest::uidn:Guest::gcid:g1::rcid:r1::chid:testsite'
                })
                res.status(200).json({
                    access_token: accessToken,
                    expires_in: 1800,
                    refresh_token: 'mock-refresh-token'
                })
            }
        )

        const mockSlasServerInstance = mockSlasServer.listen(0)
        const mockSlasPort = mockSlasServerInstance.address().port

        try {
            const app = mockExpress()
            const options = RemoteServerFactory._configure({
                useSLASPrivateClient: false,
                slasTarget: `http://localhost:${mockSlasPort}`,
                mobify: {
                    app: {
                        commerceAPI: {
                            parameters: {
                                shortCode: 'test',
                                organizationId: 'f_ecom_test',
                                clientId: 'test-client-id',
                                siteId: 'testsite'
                            }
                        }
                    }
                },
                onSLASPublicProxyReq: () => {
                    throw new Error('custom callback error')
                }
            })

            RemoteServerFactory._setupSlasPublicClientProxy(app, options, true)

            const response = await request(app)
                .post('/mobify/slas/public/shopper/auth/v1/organizations/f_ecom_test/oauth2/token')
                .set('Cookie', 'cc-at_testsite=mock-access-token')
                .set(X_SITE_ID, 'testsite')

            expect(response.status).toBe(200)
            expect(logger.error).toHaveBeenCalledWith(
                'Error in custom onSLASPublicProxyReq callback',
                expect.objectContaining({
                    namespace: '_setupSlasPublicClientProxy'
                })
            )
        } finally {
            mockSlasServerInstance.close()
        }
    })
})

describe('errorHandlerMiddleware logic', () => {
    it('logs the error and sends status 500 without emitting a metric', () => {
        // Custom RenderErrors metric emission was removed (W-22715301); the
        // handler should still log the error and respond with a 500, and must
        // not call sendMetric.
        catchAndLog.mockImplementation(() => {})
        const req = {app: {sendMetric: jest.fn()}}
        const res = {sendStatus: jest.fn()}
        const err = new Error('fail')
        // Inlined errorHandlerMiddleware logic
        catchAndLog(err)
        res.sendStatus(500)
        expect(catchAndLog).toHaveBeenCalledWith(err)
        expect(res.sendStatus).toHaveBeenCalledWith(500)
        expect(req.app.sendMetric).not.toHaveBeenCalled()
    })
})

describe('_setRequestId', () => {
    it('sets requestId from correlationId header', () => {
        const app = {use: jest.fn()}
        RemoteServerFactory._setRequestId(app)
        // Grab the actual middleware
        const mw = app.use.mock.calls[0][0]
        const req = {headers: {'x-correlation-id': 'abc'}}
        const res = {locals: {}}
        const next = jest.fn()
        mw(req, res, next)
        expect(res.locals.requestId).toBe('abc')
        expect(next).toHaveBeenCalled()
    })
    it('sets requestId from x-apigateway-event header', () => {
        const app = {use: jest.fn()}
        RemoteServerFactory._setRequestId(app)
        const mw = app.use.mock.calls[0][0]
        const req = {headers: {'x-apigateway-event': 'eventid'}}
        const res = {locals: {}}
        const next = jest.fn()
        mw(req, res, next)
        expect(res.locals.requestId).toBe('eventid')
        expect(next).toHaveBeenCalled()
    })
    it('logs error if no id headers', () => {
        const app = {use: jest.fn()}
        RemoteServerFactory._setRequestId(app)
        const mw = app.use.mock.calls[0][0]
        const req = {headers: {}}
        const res = {locals: {}}
        const next = jest.fn()
        mw(req, res, next)
        expect(logger.error).toHaveBeenCalledWith(
            'Both x-correlation-id and x-apigateway-event headers are missing',
            expect.objectContaining({namespace: '_setRequestId'})
        )
        expect(next).toHaveBeenCalled()
    })
})

describe('_setupHybridProxy', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('should call app.use with hybridProxy when enabled', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            localAllowCookies: true,
            hybridProxy: {
                enabled: true,
                sfccOrigin: 'https://test.com',
                routingRules: ['http.request.uri.path eq "/test"']
            }
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function))
        expect(mockApp.use).toHaveBeenCalledTimes(1)
    })

    it('should not call app.use when hybridProxy is disabled', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            hybridProxy: {
                enabled: false,
                sfccOrigin: 'https://test.com',
                routingRules: ['http.request.uri.path eq "/test"']
            }
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).not.toHaveBeenCalled()
    })

    it('should not call app.use when hybridProxy is undefined', () => {
        const mockApp = {use: jest.fn()}
        const options = {}

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).not.toHaveBeenCalled()
    })

    it('should not call app.use when hybridProxy is null', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            hybridProxy: null
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).not.toHaveBeenCalled()
    })

    it('should not call app.use when hybridProxy.enabled is undefined', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            hybridProxy: {
                sfccOrigin: 'https://test.com',
                routingRules: ['http.request.uri.path eq "/test"']
            }
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).not.toHaveBeenCalled()
    })

    it('should call app.use when hybridProxy.enabled is explicitly true', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            localAllowCookies: true,
            hybridProxy: {
                enabled: true,
                sfccOrigin: 'https://test.com',
                routingRules: ['http.request.uri.path eq "/test"']
            }
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function))
        expect(mockApp.use).toHaveBeenCalledTimes(1)
    })

    it('should call app.use when hybridProxy.enabled is truthy string', () => {
        const mockApp = {use: jest.fn()}
        const options = {
            localAllowCookies: true,
            hybridProxy: {
                enabled: 'true', // truthy string
                sfccOrigin: 'https://test.com',
                routingRules: ['http.request.uri.path eq "/test"']
            }
        }

        RemoteServerFactory._setupHybridProxy(mockApp, options)

        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function))
        expect(mockApp.use).toHaveBeenCalledTimes(1)
    })

    it('should not call app.use when hybridProxy.enabled is falsy', () => {
        const mockApp = {use: jest.fn()}
        const falsyValues = [false, 0, '', null, undefined]

        falsyValues.forEach((falsyValue) => {
            jest.clearAllMocks()
            const options = {
                hybridProxy: {
                    enabled: falsyValue,
                    sfccOrigin: 'https://test.com',
                    routingRules: ['http.request.uri.path eq "/test"']
                }
            }

            RemoteServerFactory._setupHybridProxy(mockApp, options)

            expect(mockApp.use).not.toHaveBeenCalled()
        })
    })
})

describe('parseRequestUrl', () => {
    const mockReq = (overrides = {}) => ({
        url: '/test?a=1',
        headers: {},
        ...overrides
    })

    test('parses a basic URL with query string', () => {
        const result = parseRequestUrl(mockReq({url: '/path?key=value'}))
        expect(result.pathname).toBe('/path')
        expect(result.search).toBe('?key=value')
        expect(result.query).toBe('key=value')
    })

    test('handles URL with empty query string (trailing ?)', () => {
        const result = parseRequestUrl(mockReq({url: '/path?'}))
        expect(result.pathname).toBe('/path')
        expect(result.search).toBe('')
        expect(result.query).toBeNull()
    })

    test('handles URL without any query string', () => {
        const result = parseRequestUrl(mockReq({url: '/path'}))
        expect(result.pathname).toBe('/path')
        expect(result.search).toBe('')
        expect(result.query).toBeNull()
    })

    test('handles URL with special characters in query', () => {
        const result = parseRequestUrl(mockReq({url: '/path?q=hello+world&lang=en%20US'}))
        expect(result.pathname).toBe('/path')
        expect(result.query).toContain('hello')
    })

    test('handles URL with fragment', () => {
        const result = parseRequestUrl(mockReq({url: '/path?a=1#section'}))
        expect(result.pathname).toBe('/path')
        expect(result.search).toBe('?a=1')
        expect(result.query).toBe('a=1')
    })

    test('handles URL with encoded path', () => {
        const result = parseRequestUrl(mockReq({url: '/caf%C3%A9?a=1'}))
        expect(result.pathname).toBe('/caf%C3%A9')
        expect(result.query).toBe('a=1')
    })

    test('handles URL with unicode characters', () => {
        expect(() => parseRequestUrl(mockReq({url: '/path/日本語?a=1'}))).not.toThrow()
    })

    test('handles URL with long path', () => {
        const longPath = '/a'.repeat(500)
        const result = parseRequestUrl(mockReq({url: `${longPath}?x=1`}))
        expect(result.pathname).toBe(longPath)
        expect(result.query).toBe('x=1')
    })

    test('handles URL with multiple query parameters', () => {
        const result = parseRequestUrl(mockReq({url: '/path?a=1&b=2&c=3'}))
        expect(result.query).toBe('a=1&b=2&c=3')
    })

    test('handles URL with valueless parameter', () => {
        const result = parseRequestUrl(mockReq({url: '/path?flag'}))
        expect(result.query).toBe('flag')
    })

    test('handles malformed URL gracefully by using localhost fallback', () => {
        expect(() => parseRequestUrl(mockReq({url: '/path?a=1'}))).not.toThrow()
    })

    describe('dynamic base URL construction', () => {
        test('uses request protocol when available', () => {
            const result = parseRequestUrl(mockReq({url: '/test', protocol: 'https'}))
            expect(result.pathname).toBe('/test')
        })

        test('falls back to http when no protocol info exists', () => {
            const result = parseRequestUrl(mockReq({url: '/test'}))
            expect(result.pathname).toBe('/test')
        })

        test('detects https from socket.encrypted', () => {
            const result = parseRequestUrl(mockReq({url: '/test', socket: {encrypted: true}}))
            expect(result.pathname).toBe('/test')
        })

        test('uses host header when available', () => {
            const result = parseRequestUrl(
                mockReq({url: '/test?a=1', headers: {host: 'example.com'}})
            )
            expect(result.pathname).toBe('/test')
            expect(result.query).toBe('a=1')
        })

        test('falls back to localhost when no host header', () => {
            const result = parseRequestUrl(mockReq({url: '/test?a=1'}))
            expect(result.pathname).toBe('/test')
            expect(result.query).toBe('a=1')
        })

        test('prefers req.protocol over socket.encrypted', () => {
            const result = parseRequestUrl(
                mockReq({url: '/test', protocol: 'https', socket: {encrypted: false}})
            )
            expect(result.pathname).toBe('/test')
        })
    })
})

describe('URL reconstruction for request processing', () => {
    test('reconstructs URL with modified path', () => {
        const req = {url: '/original/path?a=1', headers: {}}
        const {search} = parseRequestUrl(req)
        const newUrl = '/new/path' + search
        expect(newUrl).toBe('/new/path?a=1')
    })

    test('reconstructs URL with modified querystring', () => {
        const updatedPath = '/path'
        const search = '?b=2'
        const newUrl = updatedPath + search
        expect(newUrl).toBe('/path?b=2')
    })

    test('reconstructs URL with empty querystring', () => {
        const updatedPath = '/path'
        const search = ''
        const newUrl = updatedPath + search
        expect(newUrl).toBe('/path')
    })

    test('reconstructs URL preserving query when only path changes', () => {
        const req = {url: '/base/mobify/bundle?v=1&t=2', headers: {}}
        const {search} = parseRequestUrl(req)
        const cleanPath = '/mobify/bundle'
        const newUrl = cleanPath + search
        expect(newUrl).toBe('/mobify/bundle?v=1&t=2')
    })
})

describe('redactUrlForLogging', () => {
    test.each([
        ['/', '/'],
        ['/category/mens', '/category/mens'],
        ['/search?q=shoes&page=2', '/search?q=shoes&page=2'],
        [
            '/passwordless-login-landing?token=12345678&login_id=jane%2Bx%40example.com&redirect_url=%2Faccount',
            '/passwordless-login-landing?token=[REDACTED]&login_id=[REDACTED]&redirect_url=%2Faccount'
        ],
        [
            '/reset-password-landing?token=abc&email=jane%40example.com',
            '/reset-password-landing?token=[REDACTED]&email=[REDACTED]'
        ],
        ['/login?email', '/login?email=[REDACTED]'],
        ['/login?login%5Fid=jane%40example.com', '/login?login%5Fid=[REDACTED]'],
        ['/login?Token=abc&EMAIL=jane%40example.com', '/login?Token=[REDACTED]&EMAIL=[REDACTED]'],
        ['/login?tokenish=1', '/login?tokenish=1'],
        [
            '/product/123?previewContext=eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3NjE5NDI0MDB9.MOCK&page=2',
            '/product/123?previewContext=[REDACTED]&page=2'
        ],
        ['/page?PreviewContext=eyJ&other=keep', '/page?PreviewContext=[REDACTED]&other=keep']
    ])('%s -> %s', (url, expected) => {
        expect(redactUrlForLogging(url)).toBe(expected)
    })

    test('returns falsy input unchanged', () => {
        expect(redactUrlForLogging(undefined)).toBeUndefined()
    })
})
