/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const defaults = require('./default')

// Copy this file to config/local.js to enable the investigation page locally.
// No SDK patch is needed: the current locally built SDK reproduces the failure.
module.exports = {
    ...defaults,
    app: {
        ...defaults.app,
        taobPoc: {
            enabled: true
        }
    }
}
