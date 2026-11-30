/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {isShopperAgentCartSummaryPath} from '@salesforce/retail-react-app/app/components/shopper-agent/cart-summary/routes'

describe('isShopperAgentCartSummaryPath', () => {
    test.each([
        '/Shopper-Agent-Cart-Summary',
        '/Shopper-Agent-Cart-Summary/',
        '/RefArchGlobal/en-GB/Shopper-Agent-Cart-Summary',
        '/Shopper-Agent-Cart-Summary?embedded=true'
    ])('accepts %s', (path) => {
        expect(isShopperAgentCartSummaryPath(path)).toBe(true)
    })

    test.each([
        '/cart',
        '/Cart-Summary',
        '/Shopper-Agent-Cart-Summary-Other',
        '/Shopper-Agent-Cart-Summary/details'
    ])('rejects %s', (path) => {
        expect(isShopperAgentCartSummaryPath(path)).toBe(false)
    })
})
