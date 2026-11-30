/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

export const SHOPPER_AGENT_CART_UPDATED_MESSAGE = 'cimulate:cart-updated'

export const notifyCartSummaryParent = (targetWindow, targetOrigin, cart) => {
    if (!targetWindow || !targetOrigin || !cart) return
    targetWindow.postMessage({type: SHOPPER_AGENT_CART_UPDATED_MESSAGE, cart}, targetOrigin)
}
