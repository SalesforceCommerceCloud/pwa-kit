/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
    SHOPPER_AGENT_CART_UPDATED_MESSAGE,
    notifyCartSummaryParent
} from '@salesforce/retail-react-app/app/components/shopper-agent/cart-summary/messages'

describe('notifyCartSummaryParent', () => {
    test('notifies the parent using the supplied origin', () => {
        const targetWindow = {postMessage: jest.fn()}
        const cart = {id: 'basket-1', items: []}

        notifyCartSummaryParent(targetWindow, 'https://store.example.com', cart)

        expect(targetWindow.postMessage).toHaveBeenCalledWith(
            {type: SHOPPER_AGENT_CART_UPDATED_MESSAGE, cart},
            'https://store.example.com'
        )
    })
})
