/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {ShopperExperience} from 'commerce-sdk-isomorphic'
import {createSharePreviewMiddleware} from '@salesforce/pwa-kit-runtime/ssr/server/share-preview'
import {getConfig} from '@salesforce/pwa-kit-runtime/utils/ssr-config'
import {getAppOrigin} from '@salesforce/pwa-kit-react-sdk/utils/url'
import logger from '@salesforce/pwa-kit-runtime/utils/logger-instance'

export const sharePreviewMiddleware = createSharePreviewMiddleware({
    applyPreviewContext: async (req, token) => {
        const appConfig = getConfig()?.app
        const {clientId, organizationId, shortCode, siteId} =
            appConfig?.commerceAPI?.parameters || {}
        const proxy = `${getAppOrigin()}${appConfig?.commerceAPI?.proxyPath || '/mobify/proxy/api'}`

        const client = new ShopperExperience({
            parameters: {clientId, organizationId, shortCode, siteId},
            proxy,
            throwOnBadResponse: true
        })

        await client.applyPreviewContext({
            body: {token}
        })
    },
    getLogger: () => logger
})
