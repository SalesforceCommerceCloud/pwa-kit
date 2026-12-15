/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import Auth from '@salesforce/commerce-sdk-react/auth'

// Observe this experiment's Auth instance. The real authorization URL, popup,
// callback state check, and token exchange remain unchanged.
export const createPocAuth = ({config, record}) => {
    const auth = new Auth({
        ...config,
        logger: console
    })
    const authorize = auth.authorizeTrustedAgent.bind(auth)
    const token = auth.loginTrustedAgent.bind(auth)

    auth.authorizeTrustedAgent = async (credentials) => {
        const result = await authorize(credentials)
        record({phase: 'authorize', expectedState: result.state})
        return result
    }

    auth.loginTrustedAgent = async (credentials) => {
        record({phase: 'token-step'})
        return token(credentials)
    }

    return auth
}
