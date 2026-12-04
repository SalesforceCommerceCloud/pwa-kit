/*
 * Copyright (c) 2023, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import {ApiOptions, ApiMethod} from './types'
import useAuthContext from './useAuthContext'
import useConfig from './useConfig'
import {handleInvalidToken} from './helpers'
import {onClient} from '../utils'

/**
 * Callers read `usid` during render, but the token is resolved at request time and resolving it
 * can refresh the session and rotate the usid. SCAPI rejects a request whose `usid` path
 * parameter differs from the usid inside the Bearer token. The session usid is stored from the
 * same SLAS response as the token, so it is the one that matches the token.
 *
 * A caller-supplied Authorization header overrides the session token, so the caller owns the
 * pairing between that token and its `usid` and the session usid must not replace it.
 */
const withTokenUsid = <Options extends ApiOptions>(options: Options, tokenUsid?: string) => {
    const requestUsid = options.parameters?.usid
    if (!requestUsid || !tokenUsid || requestUsid === tokenUsid || options.headers?.Authorization) {
        return options
    }
    return {...options, parameters: {...options.parameters, usid: tokenUsid}}
}

/**
 * Creates a method that waits for authentication to complete and automatically includes an
 * Authorization header when making requests.
 *
 * Also keeps a `usid` parameter in step with the token's usid, and inserts a retry if the
 * authentication token was invalidated
 *
 * @param method Bound API method
 * @internal
 */
export const useAuthorizationHeader = <Options extends ApiOptions, Data>(
    method: ApiMethod<Options, Data>
): ApiMethod<Options, Data> => {
    const auth = useAuthContext()
    const config = useConfig()
    const logger = config.logger || console
    return async (options) => {
        const {access_token, usid} = await auth.ready()
        // When HttpOnly session cookies are enabled on the client, the proxy injects the
        // Authorization header from the cookie — skip adding it here.
        const authHeaders =
            config.enableHttpOnlySessionCookies && onClient()
                ? {}
                : {Authorization: `Bearer ${access_token}`}
        return await method({
            ...withTokenUsid(options, usid),
            headers: {
                ...authHeaders,
                ...options.headers
            }
        }).catch(async (error) => {
            const {access_token, usid} = await handleInvalidToken(error, auth, logger)
            const retryAuthHeaders =
                config.enableHttpOnlySessionCookies && onClient()
                    ? {}
                    : {Authorization: `Bearer ${access_token}`}

            // Retry again after resetting auth state
            return await method({
                ...withTokenUsid(options, usid),
                headers: {
                    ...retryAuthHeaders,
                    ...options.headers
                }
            })
        })
    }
}
