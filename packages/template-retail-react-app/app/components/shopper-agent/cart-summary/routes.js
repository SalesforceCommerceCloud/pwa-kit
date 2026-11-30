/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

export const SHOPPER_AGENT_CART_SUMMARY_PATH_RE = /\/Shopper-Agent-Cart-Summary\/?(?:\?|$)/

export const isShopperAgentCartSummaryPath = (path = '') =>
    SHOPPER_AGENT_CART_SUMMARY_PATH_RE.test(path)
