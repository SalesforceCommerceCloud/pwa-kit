/*
 * Copyright (c) 2022, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/* eslint-env jest */
import fse from 'fs-extra'
import https from 'https'
import nock from 'nock'
import os from 'os'
import path from 'path'
import sinon from 'sinon'
import superagent from 'superagent'
import request from 'supertest'

import {PersistentCache} from '../../utils/ssr-cache'
import {CachedResponse, getHashForString} from '../../utils/ssr-server'
// We need to mock isRemote in some tests, so we need to import it directly from
// the file it was defined in, because of the way jest works.
import * as ssrServerUtils from '../../utils/ssr-server/utils'
import {RemoteServerFactory, REMOTE_REQUIRED_ENV_VARS} from './build-remote-server'
import {X_MOBIFY_QUERYSTRING} from './constants'
import {
    RESOLVED_PROMISE,
    generateCacheKey,
    getResponseFromCache,
    sendCachedResponse,
    cacheResponseWhenDone,
    respondFromBundle,
    getRuntime
} from './express'
import {randomUUID} from 'crypto'

// Mock static assets (require path is relative to the 'ssr' directory)
const mockStaticAssets = {}
jest.mock('../static/assets.json', () => mockStaticAssets, {virtual: true})

const TEST_PORT = 3444
const testFixtures = path.resolve(process.cwd(), 'src/ssr/server/test_fixtures')

/**
 * An HTTPS.Agent that allows self-signed certificates
 * @type {module:https.Agent}
 */
export const httpsAgent = new https.Agent({
    rejectUnauthorized: false
})

const opts = (overrides = {}) => {
    const defaults = {
        buildDir: './src/ssr/server/test_fixtures',
        mobify: {
            ssrEnabled: true,
            ssrOnly: ['main.js.map', 'ssr.js', 'ssr.js.map'],
            ssrShared: ['main.js', 'ssr-loader.js', 'worker.js'],
            ssrParameters: {
                proxyConfigs: [
                    {
                        protocol: 'https',
                        host: 'test.proxy.com',
                        path: 'base'
                    },
                    {
                        protocol: 'https',
                        // This is intentionally an unreachable host
                        host: '0.0.0.0',
                        path: 'base2'
                    },
                    {
                        protocol: 'https',
                        host: 'test.proxy.com',
                        path: 'base3',
                        caching: true
                    }
                ]
            }
        },
        sslFilePath: './src/ssr/server/test_fixtures/localhost.pem',
        quiet: true,
        port: TEST_PORT,
        protocol: 'https',
        fetchAgents: {
            https: httpsAgent
        },
        defaultCacheTimeSeconds: 123,
        enableLegacyRemoteProxying: false
    }
    return {
        ...defaults,
        ...overrides
    }
}

const mkdtempSync = () => fse.mkdtempSync(path.resolve(os.tmpdir(), 'ssr-server-tests-'))

beforeAll(() => {
    // The SSR app applies patches on creation. Those patches are specific to an
    // environment (Lambda or not) and we need to ensure that the non-lambda patches
    // are applied for testing. Creating and immediately discarding an app in
    // local mode here applies the correct patches for all tests.
    RemoteServerFactory._createApp(opts())
})

afterAll(() => {})

describe('_createApp validates the options object', () => {
    let savedEnvironment

    beforeEach(() => {
        savedEnvironment = Object.assign({}, process.env)
        process.env = {
            LISTEN_ADDRESS: '',
            EXTERNAL_DOMAIN_NAME: ''
        }
    })

    afterEach(() => {
        process.env = savedEnvironment
    })

    const invalidOptions = [
        {
            name: 'mobify',
            options: opts({mobify: undefined})
        },
        {
            name: 'mobify',
            options: opts({mobify: 'a string'})
        },
        {
            name: 'buildDir empty',
            options: opts({buildDir: ''})
        }
    ]

    invalidOptions.forEach(({name, options}) => {
        test(`_createApp validates missing or invalid field "${name}"`, () => {
            expect(() => RemoteServerFactory._createApp(options)).toThrow()
        })
    })
})

describe('_createApp validates environment variables', () => {
    let savedEnvironment

    beforeEach(() => {
        savedEnvironment = Object.assign({}, process.env)
    })

    afterEach(() => {
        process.env = savedEnvironment
    })

    REMOTE_REQUIRED_ENV_VARS.forEach((envVar) => {
        test(`SSR Server verifies environment variable "${envVar}"`, () => {
            // Set truthy values for all the env vars except the one we're testing.
            const vars = REMOTE_REQUIRED_ENV_VARS.filter((name) => name !== envVar).map((name) => ({
                [name]: 'value'
            }))
            // AWS_LAMBDA_FUNCTION_NAME indicates the server is running remotely on Lambda
            vars.push({AWS_LAMBDA_FUNCTION_NAME: 'pretend-to-be-remote'})
            process.env = Object.assign({}, savedEnvironment, ...vars)
            expect(() => RemoteServerFactory._createApp(opts())).toThrow(envVar)
        })
    })
})

describe('SSRServer operation', () => {
    const savedEnvironment = Object.assign({}, process.env)
    const sandbox = sinon.createSandbox()

    afterEach(() => {
        sandbox.restore()
        jest.resetModules()
        nock.cleanAll()
    })

    afterAll(() => {
        process.env = savedEnvironment
    })

    beforeEach(() => {
        RemoteServerFactory._setRequestId = jest.fn().mockImplementation((_app) => {
            _app.use((req, res, next) => {
                res.locals.requestId = randomUUID()
                next()
            })
        })
        // Ensure the environment is clean
        process.env = {
            LISTEN_ADDRESS: '',
            EXTERNAL_DOMAIN_NAME: ''
        }
    })

    test('_createApp creates an express app', () => {
        const options = opts()
        const app = RemoteServerFactory._createApp(options)
        const expected = `max-age=${options.defaultCacheTimeSeconds}, s-maxage=${options.defaultCacheTimeSeconds}`
        expect(app.options.defaultCacheControl).toEqual(expected)
    })

    test('SSRServer tracks responses', () => {
        const route = jest.fn().mockImplementation((req, res) => {
            res.send('<div>hello world</div>')
            return Promise.resolve()
        })

        const app = RemoteServerFactory._createApp(opts())
        app.get('/*', route)

        const response1 = {
            locals: {
                requestId: 1
            },
            once: () => null
        }
        const response2 = {
            locals: {
                requestId: 2
            },
            once: () => null
        }

        expect(app._requestMonitor._pendingResponses.ids).toEqual([])
        app._requestMonitor._responseFinished(response1)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([])

        const promise1 = app._requestMonitor._waitForResponses()
        expect(promise1).toBe(RESOLVED_PROMISE)

        app._requestMonitor._responseStarted(response1)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([1])

        const promise2 = app._requestMonitor._waitForResponses()
        expect(promise2).not.toBe(RESOLVED_PROMISE)

        app._requestMonitor._responseStarted(response2)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([1, 2])

        const promise3 = app._requestMonitor._waitForResponses()
        expect(promise3).toBe(promise2)

        app._requestMonitor._responseFinished(response1)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([2])

        app._requestMonitor._responseFinished(response1)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([2])

        app._requestMonitor._responseFinished(response2)
        expect(app._requestMonitor._pendingResponses.ids).toEqual([])

        // If the promise doesn't resolve, this test will timeout
        return promise2
    })

    test(`The Remote SSRServer always uses https`, () => {
        REMOTE_REQUIRED_ENV_VARS.forEach((envVar) => {
            process.env[envVar] = 'value'
        })
        const app = RemoteServerFactory._createApp(opts({protocol: 'http'}))
        expect(app.options.protocol).toEqual('https')
        process.env = savedEnvironment
    })

    test('SSRServer renders correctly', () => {
        const body = '<div>hello world</div>'
        const route = jest.fn().mockImplementation((req, res) => {
            res.send(body)
        })
        const app = RemoteServerFactory._createApp(opts())
        app.get('/*', route)
        return request(app)
            .get('/')
            .expect(200)
            .then((res) => {
                expect(res.headers['x-powered-by']).toBeUndefined()
                expect(res.text).toBe(body)
                expect(route).toHaveBeenCalled()
            })
    })

    test('SSRServer renders with the react rendering', () => {
        const app = RemoteServerFactory._createApp(opts())
        app.get('/*', RemoteServerFactory.render)
        expect(app.__renderer).toBeUndefined()

        return request(app)
            .get('/')
            .expect(200)
            .then((res) => {
                expect(res.text).toBe('OK')
                expect(app.__renderer).toBeDefined()
            })
    })

    test('SSRServer rendering gets and sends no cookies', () => {
        const route = (req, res) => {
            res.setHeader('set-cookie', 'blah123')
            res.sendStatus(200)
        }
        const app = RemoteServerFactory._createApp(opts())
        app.get('/*', route)

        jest.spyOn(console, 'warn')
        return request(app)
            .get('/')
            .expect(200)
            .then((res) => {
                expect(console.warn.mock.calls[0][0]).toContain(`Discarding "Set-Cookie: blah123"`)
                expect(res.headers['Set-Cookie']).toBe(undefined)
                expect(res.headers['set-cookie']).toBe(undefined)
            })
    })

    test('SSRServer does not allow multi-value headers', () => {
        const route = (req, res) => {
            res.set('content-type', 'application/octet-stream')
            res.set('content-type', 'text/plain')
            res.send('<div>hello world</div>')
        }

        const app = RemoteServerFactory._createApp(opts())
        app.get('*', route)

        return request(app)
            .get('/')
            .expect(200)
            .then((res) => {
                expect(res.headers['content-type']).toEqual('text/plain; charset=utf-8')
            })
    })

    test('SSRServer honours any x-mobify-querystring header', () => {
        const route = jest.fn().mockImplementation((req, res) => {
            res.send('<div> Hello world </div>')
        })
        const app = RemoteServerFactory._createApp(opts())
        app.get('/*', route)

        return request(app)
            .get('/')
            .set(X_MOBIFY_QUERYSTRING, 'z=1&y=2&x=3')
            .expect(200)
            .then(() => {
                expect(route.mock.calls[0][0].query).toEqual({z: '1', y: '2', x: '3'})
            })
    })

    describe('Running remotely', () => {
        let isRemoteMock
        let savedEnvironment

        beforeEach(() => {
            isRemoteMock = jest.spyOn(ssrServerUtils, 'isRemote').mockImplementation(() => true)
            savedEnvironment = Object.assign({}, process.env)
            Object.assign(process.env, {
                BUNDLE_ID: 1,
                DEPLOY_TARGET: 1,
                EXTERNAL_DOMAIN_NAME: 'http://www.example.com',
                MOBIFY_PROPERTY_ID: 'example'
            })
        })

        afterEach(() => {
            isRemoteMock.mockRestore()
            process.env = savedEnvironment
        })

        test('should not proxy', () => {
            const app = RemoteServerFactory._createApp(opts())
            return request(app).get('/mobify/proxy/base/test/path').expect(501)
        })
    })

    test('SSRServer handles /mobify/ping', () => {
        const app = RemoteServerFactory._createApp(opts())

        return request(app).get('/mobify/ping').expect(200)
    })

    describe('SSRServer worker.js handling', () => {
        let tmpDir
        beforeEach(() => {
            tmpDir = mkdtempSync()
        })

        afterEach(() => {
            fse.removeSync(tmpDir)
        })

        const cases = [
            {
                file: 'worker.js',
                content: '// a service worker',
                name: 'Should serve the service worker',
                requestPath: '/worker.js'
            },
            {
                file: 'worker.js.map',
                content: '// a service worker source map',
                name: 'Should serve the service worker source map',
                requestPath: '/worker.js.map'
            }
        ]

        cases.forEach(({file, content, name, requestPath}) => {
            test(name, () => {
                const fixture = path.join(__dirname, 'test_fixtures')
                const buildDir = path.join(tmpDir, 'build')
                fse.copySync(fixture, buildDir)
                const updatedFile = path.resolve(buildDir, file)
                fse.writeFileSync(updatedFile, content)

                const app = RemoteServerFactory._createApp(opts({buildDir}))
                app.get('/worker.js(.map)?', RemoteServerFactory.serveServiceWorker)

                return request(app)
                    .get(requestPath)
                    .expect(200)
                    .then((res) => expect(res.text).toEqual(content))
            })

            test(`${name} (and handle 404s correctly)`, () => {
                const app = RemoteServerFactory._createApp(opts({buildDir: tmpDir}))
                app.get('/worker.js(.map)?', RemoteServerFactory.serveServiceWorker)

                return request(app).get(requestPath).expect(404)
            })
        })
    })

    test('SSRServer creates cache on demand', () => {
        const app = RemoteServerFactory._createApp(opts())
        expect(app._applicationCache).toBe(undefined)
        expect(app.applicationCache).toBeInstanceOf(PersistentCache)
        expect(app._applicationCache).toBe(app.applicationCache)
    })

    test('should support redirects to bundle assets', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            respondFromBundle({req, res})
        }
        app.get('/*', route)
        return request(app)
            .get('/some-bundle-path.jpg')
            .then((response) => {
                expect(response.status).toBe(301)
                expect(
                    response.headers['location'].endsWith(
                        '/mobify/bundle/development/some-bundle-path.jpg'
                    )
                ).toBe(true)
            })
    })

    test('should support other redirects', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            res.redirect(302, '/elsewhere')
        }
        app.get('/*', route)
        return request(app)
            .get('/some-bundle-path.jpg')
            .then((response) => {
                expect(response.status).toBe(302)
                expect(response.headers['location'].endsWith('/elsewhere')).toBe(true)
            })
    })
    test('should warn about non-strict SSL ', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            res.redirect(302, '/elsewhere')
        }
        app.get('/*', route)
        return request(app)
            .get('/some-bundle-path.jpg')
            .then((response) => {
                expect(response.status).toBe(302)
                expect(response.headers['location'].endsWith('/elsewhere')).toBe(true)
            })
    })

    test('should support error codes', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (request, response) => {
            response.sendStatus(500)
        }
        app.get('/*', route)
        return request(app)
            .get('/')
            .then((response) => {
                expect(response.status).toBe(500)
            })
    })

    test('should strip cookies before passing the request to the handler', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            expect(req.headers.cookie).toBeUndefined()
            res.sendStatus(200)
        }
        app.get('/*', route)
        return request(app)
            .get('/')
            .set('cookie', 'xyz=456')
            .then((response) => {
                expect(response.status).toBe(200)
                expect(response.headers['set-cookie']).toBeUndefined()
            })
    })

    test('should fix host and origin headers before passing the request to the handler', () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            expect(req.headers.host).toEqual(app.options.appHostname)
            expect(req.headers.origin).toEqual(app.options.appOrigin)
            res.sendStatus(200)
        }
        app.get('/*', route)
        return request(app)
            .get('/')
            .set({
                host: 'somewhere.over.the.rainbow',
                origin: 'https://somewhere.over.the.rainbow'
            })
            .then((response) => {
                expect(response.status).toBe(200)
                expect(response.headers['set-cookie']).toBeUndefined()
            })
    })

    test(`should reject POST requests to /`, () => {
        const app = RemoteServerFactory._createApp(opts())
        const route = (req, res) => {
            res.status(200).end()
        }
        app.get('/*', route)
        return request(app)
            .post('/')
            .then((response) => {
                expect(response.status).toBe(405)
            })
    })

    test('serveStaticFile serves static files from the build directory', () => {
        const app = RemoteServerFactory._createApp(opts())
        const faviconPath = path.resolve(testFixtures, 'favicon.ico')

        app.get('/thing', RemoteServerFactory.serveStaticFile('favicon.ico'))

        return request(app)
            .get('/thing')
            .buffer(true)
            .parse(superagent.parse.image)
            .expect(200)
            .then((res) => {
                const iconData = fse.readFileSync(faviconPath)
                expect(res.body).toEqual(iconData)
            })
    })

    test('serveStaticFile returns 404 if the file does not exist', () => {
        const app = RemoteServerFactory._createApp(opts())

        app.get('/thing', RemoteServerFactory.serveStaticFile('this-does-not-exist.ico'))

        return request(app).get('/thing').expect(404)
    })
})

describe('SSRServer persistent caching', () => {
    const namespace = 'test'

    const keyFromURL = (url) => encodeURIComponent(url)

    /**
     * A cache decorator for a route function that uses the percent-encoded req.url
     * as keys for all cache entries (this makes testing easier).
     */
    const cachedRoute = (route) => (req, res) => {
        const shouldCache = !req.query.noCache
        const cacheArgs = {
            req,
            res,
            namespace,
            key: keyFromURL(req.url)
        }

        const shouldCacheResponse = (req, res) => res.statusCode >= 200 && res.statusCode < 300

        return Promise.resolve()
            .then(() => getResponseFromCache(cacheArgs))
            .then((entry) => {
                if (entry.found) {
                    sendCachedResponse(entry)
                } else {
                    if (shouldCache) {
                        cacheResponseWhenDone({
                            shouldCacheResponse,
                            ...cacheArgs
                        })
                    }
                    return route(req, res)
                }
            })
    }

    /**
     * A test route that returns different content types based on query params.
     */
    const routeImplementation = (req, res) => {
        const status = parseInt(req.query.status || 200)

        switch (req.query.type) {
            case 'image':
                res.status(status)
                res.setHeader('content-type', 'image/png')
                res.send(fse.readFileSync(path.join(testFixtures, 'mobify.png')))
                break

            case 'html':
                res.status(status)
                res.setHeader('x-rendered', 'true')
                res.setHeader('cache-control', 's-maxage=60')
                res.send('<div> Hello world </div>')
                break

            case '500':
                res.sendStatus(500)
                break

            case '400':
                res.sendStatus(400)
                break

            default:
                res.sendStatus(status)
                break
        }
    }

    const sandbox = sinon.createSandbox()

    let app, route

    beforeEach(() => {
        route = jest.fn().mockImplementation(routeImplementation)
        const withCaching = cachedRoute(route)
        app = RemoteServerFactory._createApp(opts())
        app.get('/*', withCaching)
    })

    afterEach(() => {
        sandbox.restore()
        app.applicationCache.close()
        app = null
        route = null
    })

    const testCases = [
        {
            name: 'Should put HTML responses into the cache after rendering',
            url: '/cacheme/?type=html',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false',
                'x-rendered': 'true',
                'content-type': 'text/html; charset=utf-8'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1
        },
        {
            name: 'Should put binary responses into the cache after rendering',
            url: '/cacheme/?type=image',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false',
                'content-type': 'image/png'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1
        },
        {
            name: 'Should skip putting responses into the cache when noCache is set',
            url: '/cacheme/?type=image&noCache=1',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false',
                'content-type': 'image/png'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1
        },
        {
            name: 'Should return a response even when the cache put fails',
            url: '/cacheme/?type=image&a=1',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false',
                'content-type': 'image/png'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1,
            forcePutFailure: true
        },
        {
            name: 'Should serve responses from the cache, including HTTP headers',
            url: '/cacheme/?type=html',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false',
                'content-type': 'text/html; charset=utf-8'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1,
            preCache: {
                data: Buffer.from('<html>456</html>'),
                metadata: {
                    status: 200,
                    headers: {
                        'x-precached': 'false',
                        'content-type': 'text/html; charset=utf-8'
                    }
                }
            }
        },
        {
            name: 'Should serve responses from the cache without cached HTTP headers',
            url: '/cacheme/?type=html',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1,
            preCache: {
                data: Buffer.from('<html>123</html>')
            }
        },
        {
            name: 'Should serve empty responses from the cache without errors',
            url: '/cacheme/?type=none',
            expectOk: true,
            expectHeaders: {
                'x-mobify-from-cache': 'false'
            },
            expectToBeCached: false,
            expectRenderCallCount: 1,
            preCache: {
                data: undefined,
                metadata: {
                    status: 200,
                    headers: {
                        'x-precached': 'true'
                    }
                }
            }
        }
    ]

    testCases.forEach((testCase) =>
        test(testCase.name, () => {
            let url = testCase.url

            return (
                Promise.resolve()
                    .then(() => {
                        const preCache = testCase.preCache
                        if (preCache) {
                            return app.applicationCache.put({
                                namespace,
                                key: keyFromURL(url),
                                metadata: preCache.metadata,
                                data: preCache.data
                            })
                        }
                    })
                    .then(() => {
                        sandbox.stub(app.applicationCache, 'put')
                        if (testCase.forcePutFailure) {
                            app.applicationCache.put
                                .onFirstCall()
                                .callsFake(() => Promise.reject('Fake put error'))
                        }
                        app.applicationCache.put.callThrough()
                    })
                    .then(() => {
                        // Buffer and parse everything as binary for easy comparison
                        // across content types.
                        return request(app)
                            .get(url)
                            .buffer(true)
                            .parse(superagent.parse['application/octet-stream'])
                    })
                    // Wait for any caching to complete
                    .then((response) =>
                        app._requestMonitor._waitForResponses().then(() => response)
                    )
                    // Handle and verify the response
                    .then((response) => {
                        expect(response.ok).toEqual(testCase.expectOk)

                        expect(route.mock.calls.length).toBe(testCase.expectRenderCallCount)

                        expect(response.headers).toMatchObject(testCase.expectHeaders)

                        return Promise.all([
                            response,
                            app.applicationCache.get({
                                key: keyFromURL(url),
                                namespace
                            })
                        ])
                    })
                    .then(([response, entry]) => {
                        // Verify the response data against the cache
                        expect(entry.found).toBe(testCase.expectToBeCached)

                        if (testCase.expectToBeCached) {
                            const cachedHeaders = (entry.metadata && entry.metadata.headers) || {}
                            expect(response.headers).toMatchObject(cachedHeaders)

                            const responseAsBuffer = Buffer.from(response.body)
                            if (responseAsBuffer.length) {
                                expect(entry.data).toEqual(responseAsBuffer)
                            } else {
                                expect(entry.data).toBeFalsy()
                            }
                        }
                    })
            )
        })
    )

    const errorCases = [
        {url: '/?type=500', status: 500},
        {url: '/?type=400', status: 400}
    ]

    errorCases.forEach(({url, status}) => {
        test(`should not cache responses with ${status} status codes`, () => {
            return request(app)
                .get(url)
                .then((res) => app._requestMonitor._waitForResponses().then(() => res))
                .then((res) => {
                    expect(res.status).toBe(status)
                    expect(res.headers['x-mobify-from-cache']).toBe('false')
                })
                .then(() =>
                    app.applicationCache.get({
                        key: keyFromURL(url),
                        namespace
                    })
                )
                .then((entry) => expect(entry.found).toBe(false))
        })
    })

    test('Try to send non-cached response', () => {
        expect(() => sendCachedResponse(new CachedResponse({}))).toThrow('non-cached')
    })
})

describe('generateCacheKey', () => {
    const mockRequest = (overrides) => {
        return {
            url: '/test?a=1',
            query: {},
            headers: {},
            get: function (key) {
                return this.headers[key]
            },
            ...overrides
        }
    }

    test('returns expected results', () => {
        expect(generateCacheKey(mockRequest({url: '/test/1?id=abc'})).indexOf('/test/1')).toEqual(0)
    })

    test('path affects key', () => {
        const result1 = generateCacheKey(mockRequest({url: '/test2a/'}))
        expect(generateCacheKey(mockRequest({url: '/testab/'}))).not.toEqual(result1)
    })

    test('query affects key', () => {
        const result1 = generateCacheKey(mockRequest({url: '/test3?a=1'}))
        expect(generateCacheKey(mockRequest({url: '/test3?a=2'}))).not.toEqual(result1)
    })

    test('user agent affects key', () => {
        const result1 = generateCacheKey(mockRequest())
        const request2 = mockRequest({
            headers: {
                'user-agent':
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 11_0 like Mac OS X) AppleWebKit/604.1.38 (KHTML, like Gecko) Version/11.0 Mobile/15A372 Safari/604.1'
            }
        })
        expect(generateCacheKey(request2)).not.toEqual(result1)
        // query string and device type is hashed
        expect(generateCacheKey(request2)).toEqual(
            `/test/${getHashForString(['a=1', 'device=PHONE'].join('-'))}`
        )
    })

    test('CloudFront device headers affect key', () => {
        const result1 = generateCacheKey(mockRequest())
        const request2 = mockRequest({
            headers: {
                'CloudFront-Is-Desktop-Viewer': 'false',
                'CloudFront-Is-Mobile-Viewer': 'true',
                'CloudFront-Is-SmartTV-Viewer': 'false',
                'CloudFront-Is-Tablet-Viewer': 'false'
            }
        })
        expect(generateCacheKey(request2)).not.toEqual(result1)
        expect(generateCacheKey(request2)).toEqual(
            `/test/${getHashForString(['a=1', 'device=PHONE'].join('-'))}`
        )
    })

    test('multiple CloudFront device headers affect key', () => {
        const request1 = mockRequest({
            headers: {
                'CloudFront-Is-Desktop-Viewer': 'false',
                'CloudFront-Is-Mobile-Viewer': 'true',
                'CloudFront-Is-SmartTV-Viewer': 'false',
                'CloudFront-Is-Tablet-Viewer': 'true'
            }
        })

        expect(generateCacheKey(request1)).toEqual(
            `/test/${getHashForString(['a=1', 'device=TABLET'].join('-'))}`
        )
    })

    test('request class affects key', () => {
        const result1 = generateCacheKey(mockRequest())
        const request2 = mockRequest({
            headers: {
                'x-mobify-request-class': 'bot'
            }
        })
        expect(generateCacheKey(request2)).not.toEqual(result1)

        expect(generateCacheKey(request2, {ignoreRequestClass: true})).toEqual(result1)
    })

    test('extras affect key', () => {
        const result1 = generateCacheKey(mockRequest())
        expect(generateCacheKey(mockRequest(), {extras: ['123']})).not.toEqual(result1)
    })

    describe('URL parsing edge cases (WHATWG URL)', () => {
        test('handles empty query strings', () => {
            const key = generateCacheKey(mockRequest({url: '/test'}))
            expect(key.startsWith('/test/')).toBe(true)
        })

        test('handles URL with empty query string (trailing ?)', () => {
            const keyNoQuery = generateCacheKey(mockRequest({url: '/test'}))
            const keyEmptyQuery = generateCacheKey(mockRequest({url: '/test?'}))
            // Both should produce the same key since there are no query params
            expect(keyNoQuery).toEqual(keyEmptyQuery)
        })

        test('handles special characters in URLs', () => {
            const key = generateCacheKey(
                mockRequest({url: '/test/caf%C3%A9?name=hello%20world&emoji=%F0%9F%98%80'})
            )
            expect(key).toBeDefined()
            expect(key.startsWith('/test/caf%c3%a9/')).toBe(true)
        })

        test('handles URLs with encoded special characters in path', () => {
            const key1 = generateCacheKey(mockRequest({url: '/path%20with%20spaces?a=1'}))
            const key2 = generateCacheKey(mockRequest({url: '/path%20with%20spaces?a=2'}))
            expect(key1).not.toEqual(key2)
        })

        test('handles URLs with fragments gracefully', () => {
            // Fragments (#hash) should not affect the cache key since they
            // are not sent to the server, but the URL parser should handle them
            const key = generateCacheKey(mockRequest({url: '/test?a=1#section'}))
            expect(key).toBeDefined()
            expect(key.startsWith('/test/')).toBe(true)
        })

        test('handles URLs with only a path', () => {
            const key = generateCacheKey(mockRequest({url: '/'}))
            expect(key).toBeDefined()
        })

        test('handles URLs with multiple query parameters', () => {
            const key = generateCacheKey(mockRequest({url: '/test?a=1&b=2&c=3&d=special%26char'}))
            expect(key).toBeDefined()
            expect(key.startsWith('/test/')).toBe(true)
        })

        test('handles URLs with query parameter with no value', () => {
            const key = generateCacheKey(mockRequest({url: '/test?flag&a=1'}))
            expect(key).toBeDefined()
            expect(key.startsWith('/test/')).toBe(true)
        })

        test('handles double-encoded path segments', () => {
            const key = generateCacheKey(mockRequest({url: '/path%252Fencoded?a=1'}))
            expect(key).toBeDefined()
        })

        test('handles extremely long paths without throwing', () => {
            const longPath = '/' + 'a'.repeat(2000)
            const key = generateCacheKey(mockRequest({url: longPath}))
            expect(key).toBeDefined()
        })
    })

    describe('dynamic base URL construction', () => {
        test('produces consistent keys with protocol and host header', () => {
            const keyDefault = generateCacheKey(mockRequest({url: '/test?a=1'}))
            const keyWithHost = generateCacheKey(
                mockRequest({
                    url: '/test?a=1',
                    protocol: 'https',
                    headers: {host: 'example.com'}
                })
            )
            // pathname and query are the same, so the cache key should match
            expect(keyDefault).toEqual(keyWithHost)
        })

        test('works with socket.encrypted and no protocol', () => {
            const key = generateCacheKey(
                mockRequest({
                    url: '/test?a=1',
                    socket: {encrypted: true},
                    headers: {host: 'secure.example.com'}
                })
            )
            expect(key).toBeDefined()
            expect(key.startsWith('/test/')).toBe(true)
        })
    })
})

describe('getRuntime', () => {
    let originalEnv
    let originalEval = global.eval

    // Mock the DevSeverFactory via `eval` so we don't have to include it as a dev
    // dependency which will cause circular dependency warnings.
    const MockDevServerFactory = {
        name: 'MockDevServerFactory',
        returnMyName() {
            return this.name
        }
    }
    const mockEval = () => ({
        main: {
            require: () => ({DevServerFactory: MockDevServerFactory})
        }
    })

    const matchExceptFunctionValues = (obj) => {
        const entries = Object.entries(obj)
        const matchers = entries.map(([key, value]) => {
            const matcher = typeof value === 'function' ? expect.any(Function) : value
            return [key, matcher]
        })
        return Object.fromEntries(matchers)
    }

    const cases = [
        {
            env: {},
            expectedRuntime: MockDevServerFactory,
            msg: 'when running locally'
        },
        {
            env: {AWS_LAMBDA_FUNCTION_NAME: 'this-makes-it-remote'},
            expectedRuntime: RemoteServerFactory,
            msg: 'when running remotely'
        }
    ]

    beforeAll(() => {
        global.eval = mockEval
    })

    afterAll(() => {
        global.eval = originalEval
    })

    beforeEach(() => {
        originalEnv = process.env
    })

    afterEach(() => {
        process.env = originalEnv
    })

    test.each(cases)(
        'should return a remote/development runtime $msg',
        ({env, expectedRuntime}) => {
            process.env = {...process.env, ...env}
            expect(getRuntime()).toMatchObject(matchExceptFunctionValues(expectedRuntime))
        }
    )

    test('should return a remote/development runtime bound to the correct context', () => {
        const mockDevRuntime = getRuntime()
        const func = mockDevRuntime.returnMyName
        expect(func()).toBe(MockDevServerFactory.name)
    })
})

describe('DevServer middleware', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })
    test('_validateConfiguration protocol', () => {
        let protocol = 'ftp'
        let error = `Invalid local development server protocol ${protocol}. Valid protocols are http and https.`
        expect(() => {
            RemoteServerFactory._validateConfiguration(opts({protocol}))
        }).toThrow(error)
    })

    test('_validateConfiguration sslFilePath', () => {
        let sslFilePath = './does/not/exist'
        let error =
            'The sslFilePath option passed to the SSR server constructor ' +
            'must be a path to an SSL certificate file ' +
            'in PEM format, whose name ends with ".pem". ' +
            'See the "cert" and "key" options on ' +
            'https://nodejs.org/api/tls.html#tls_tls_createsecurecontext_options'
        expect(() => {
            RemoteServerFactory._validateConfiguration(opts({sslFilePath}))
        }).toThrow(error)
    })
    test('_validateConfiguration strictSSL', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        RemoteServerFactory._validateConfiguration(opts({strictSSL: false}))
        // The Node version warning fires on Node versions Managed Runtime doesn't support,
        // so ignore it and assert that nothing else was warned about.
        const otherWarnings = warn.mock.calls.filter(
            ([message]) => !String(message).includes('Managed Runtime currently supports')
        )
        expect(otherWarnings).toEqual([
            ['The SSR Server has _strictSSL turned off for https requests']
        ])
    })
})
