/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import nock from 'nock'
import jwt from 'jsonwebtoken'
import {waitFor} from '@testing-library/react'
import Auth from '../auth'
import useUsid from './useUsid'
import {useAuthorizationHeader} from './useAuthorizationHeader'
import {useShopperContext} from './ShopperContexts'
import {ApiOptions} from './types'
import {DEFAULT_TEST_CONFIG, DEFAULT_TEST_HOST, renderHookWithProviders} from '../test-utils'

const USID_RENDERED = 'usid-rendered'
const USID_ROTATED = 'usid-rotated'
const USID_RETRY = 'usid-after-401'

const tokenFor = (usid: string, secondsUntilExpiry: number) =>
    jwt.sign(
        {
            exp: Math.floor(Date.now() / 1000) + secondsUntilExpiry,
            sub: `cc-slas::zzrf_001::scid:xxxxxx::usid:${usid}`,
            isb: 'uido:ecom::upn:Guest::uidn:Guest User::gcid:guestuserid::rcid:rcid::chid:siteId'
        },
        'secret'
    )

const usidInBearer = (authorization: string) => {
    const {sub} = jwt.decode(authorization.replace('Bearer ', '')) as {sub: string}
    return sub.match(/::usid:([^:]+)/)?.[1]
}

const seedStorage = ({accessTokenExpired}: {accessTokenExpired: boolean}) => {
    const seeder = new Auth({...DEFAULT_TEST_CONFIG, logger: console})
    const stored = {
        refresh_token_guest: 'refresh_token_guest',
        access_token: tokenFor(USID_RENDERED, accessTokenExpired ? -1000 : 1800),
        customer_id: 'customer_id',
        enc_user_id: 'enc_user_id',
        expires_in: 1800,
        id_token: 'id_token',
        idp_access_token: 'idp_access_token',
        token_type: 'Bearer',
        usid: USID_RENDERED,
        customer_type: 'guest',
        refresh_token_expires_in: 7776000
    }
    Object.entries(stored).forEach(([key, value]) =>
        // `set` is protected on Auth; the provider's own Auth reads this shared storage.
        (seeder as unknown as {set: (k: string, v: string) => void}).set(key, String(value))
    )
}

const mockTokenRefresh = (usid: string) =>
    nock(DEFAULT_TEST_HOST)
        .post((uri) => uri.includes('/oauth2/token'))
        .reply(200, {
            access_token: tokenFor(usid, 1800),
            customer_id: 'customer_id',
            enc_user_id: 'enc_user_id',
            expires_in: 1800,
            id_token: 'id_token',
            refresh_token: 'refresh_token',
            token_type: 'Bearer',
            usid,
            idp_access_token: 'idp_access_token',
            refresh_token_expires_in: 7776000
        })

type TestOptions = ApiOptions<{usid?: string; siteId?: string}>

const renderAuthorizedMethod = (method: jest.Mock) => {
    const {result} = renderHookWithProviders(
        () => useAuthorizationHeader<TestOptions, unknown>(method),
        {fetchedToken: ''}
    )
    return result
}

describe('useAuthorizationHeader usid reconciliation', () => {
    afterEach(() => {
        nock.cleanAll()
    })

    beforeEach(() => {
        nock.cleanAll()
        window.localStorage.clear()
        document.cookie.split(';').forEach((cookie) => {
            document.cookie = `${cookie
                .split('=')[0]
                .trim()}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`
        })
    })

    describe('over the wire, through a real query hook', () => {
        const captureShopperContextRequest = () => {
            const sent: {path?: string; authorization?: string} = {}
            nock(DEFAULT_TEST_HOST)
                .get((uri) => uri.includes('/shopper/shopper-context/'))
                .times(2)
                .reply(function (uri) {
                    // A rotated usid re-renders the hook and fires a second, consistent request;
                    // the first one is the request that carried the stale usid.
                    if (sent.path === undefined) {
                        sent.path = uri
                        sent.authorization = [this.req.headers.authorization ?? ''].flat().join('')
                    }
                    return [200, {customQualifiers: {}}]
                })
            return sent
        }

        test.each([
            ['rotates the usid', true, USID_ROTATED],
            ['keeps the usid when no refresh is needed', false, USID_RENDERED]
        ])(
            'sends the usid from the token when the token refresh %s',
            async (_name, accessTokenExpired, expectedUsid) => {
                seedStorage({accessTokenExpired})
                if (accessTokenExpired) mockTokenRefresh(USID_ROTATED)
                const sent = captureShopperContextRequest()

                renderHookWithProviders(
                    () => {
                        const {usid} = useUsid()
                        return useShopperContext({parameters: {usid, siteId: 'RefArchGlobal'}})
                    },
                    {fetchedToken: ''}
                )
                await waitFor(() => expect(sent.path).toBeDefined())

                expect(sent.path).toContain(`/shopper-context/${expectedUsid}?`)
                expect(usidInBearer(sent.authorization ?? '')).toBe(expectedUsid)
            }
        )
    })

    test('replaces a stale usid parameter and leaves other parameters alone', async () => {
        seedStorage({accessTokenExpired: true})
        mockTokenRefresh(USID_ROTATED)
        const method = jest.fn().mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)

        await authorized.current({parameters: {usid: USID_RENDERED, siteId: 'siteA'}})

        expect(method).toHaveBeenCalledTimes(1)
        expect(method.mock.calls[0][0].parameters).toEqual({usid: USID_ROTATED, siteId: 'siteA'})
    })

    test('passes options through untouched when the usid already matches the token', async () => {
        seedStorage({accessTokenExpired: false})
        const method = jest.fn().mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)
        const options = {parameters: {usid: USID_RENDERED, siteId: 'siteA'}}

        await authorized.current(options)

        expect(method.mock.calls[0][0].parameters).toBe(options.parameters)
    })

    test('does not add a usid to endpoints that do not take one', async () => {
        seedStorage({accessTokenExpired: true})
        mockTokenRefresh(USID_ROTATED)
        const method = jest.fn().mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)

        await authorized.current({parameters: {siteId: 'siteA'}})

        expect(method.mock.calls[0][0].parameters).toEqual({siteId: 'siteA'})
    })

    test('keeps the usid paired with an explicit Authorization token', async () => {
        seedStorage({accessTokenExpired: false})
        const method = jest.fn().mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)
        const explicitToken = tokenFor('explicit-token-usid', 1800)

        await authorized.current({
            parameters: {usid: 'explicit-token-usid'},
            headers: {Authorization: `Bearer ${explicitToken}`}
        })

        const sent = method.mock.calls[0][0]
        expect(sent.parameters.usid).toBe(usidInBearer(sent.headers.Authorization))
    })

    test('keeps the usid paired with an explicit Authorization token on the 401 retry', async () => {
        seedStorage({accessTokenExpired: false})
        mockTokenRefresh(USID_RETRY)
        const unauthorized = {
            response: new Response(JSON.stringify({detail: 'token rejected'}), {status: 401})
        }
        const method = jest.fn().mockRejectedValueOnce(unauthorized).mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)
        const explicitToken = tokenFor('explicit-token-usid', 1800)

        await authorized.current({
            parameters: {usid: 'explicit-token-usid'},
            headers: {Authorization: `Bearer ${explicitToken}`}
        })

        expect(method).toHaveBeenCalledTimes(2)
        method.mock.calls.forEach(([sent]) => {
            expect(sent.parameters.usid).toBe(usidInBearer(sent.headers.Authorization))
        })
    })

    test('reconciles the usid again when the 401 retry refreshes into a new identity', async () => {
        seedStorage({accessTokenExpired: true})
        mockTokenRefresh(USID_ROTATED)
        mockTokenRefresh(USID_RETRY)
        const unauthorized = {
            response: new Response(JSON.stringify({detail: 'token rejected'}), {status: 401})
        }
        const method = jest.fn().mockRejectedValueOnce(unauthorized).mockResolvedValue('ok')
        const authorized = renderAuthorizedMethod(method)

        await authorized.current({parameters: {usid: USID_RENDERED}})

        expect(method).toHaveBeenCalledTimes(2)
        expect(method.mock.calls[0][0].parameters.usid).toBe(USID_ROTATED)
        expect(method.mock.calls[1][0].parameters.usid).toBe(USID_RETRY)
    })
})
