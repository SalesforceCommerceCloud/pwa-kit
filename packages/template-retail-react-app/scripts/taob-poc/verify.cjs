/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const assert = require('node:assert/strict')
const path = require('node:path')
const {createRequire} = require('node:module')
const {chromium} = require('@playwright/test')

const appRequire = createRequire(path.resolve(__dirname, '../../package.json'))
const sdkPackagePath = appRequire.resolve('@salesforce/commerce-sdk-react/package.json')
const sdkVersion = appRequire(sdkPackagePath).version
assert.match(sdkVersion, /^6\./, 'Rebuild the current local 6.x SDK before running this POC')
assert.equal(
    sdkPackagePath,
    path.resolve(__dirname, '../../../commerce-sdk-react/dist/package.json'),
    'The POC must use the locally built monorepo SDK'
)

const main = async () => {
    console.log('SDK under test:', sdkVersion, sdkPackagePath)
    const browser = await chromium.launch({headless: false, channel: 'chrome'})
    const context = await browser.newContext()
    const page = await context.newPage()
    let tokenRequests = 0
    context.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/trusted-agent/token')) tokenRequests++
    })

    await page.goto('http://localhost:3000/global/en-GB/taob-poc', {
        waitUntil: 'domcontentloaded',
        timeout: 180000
    })
    // Wait for hydration before clicking the server-rendered button.
    await page.locator('[data-testid="taob-run"]:not([disabled])').waitFor({timeout: 180000})
    assert.equal(await page.getByTestId('taob-sdk-version').textContent(), sdkVersion)

    const popupPromise = page.waitForEvent('popup', {timeout: 30000})
    await page.getByTestId('taob-run').click()
    const popup = await popupPromise
    await popup.bringToFront()
    console.log('Complete Account Manager sign-in and MFA in the visible popup.')
    console.log('The browser will stay open after the result. Close it when finished.')

    // The human can take as long as needed here; the SDK still has its normal
    // popup timeout, after which the page allows another login attempt.
    const timer = setInterval(async () => {
        try {
            const status = await page.getByTestId('taob-status').textContent({timeout: 1000})
            if (status === 'Ready' || status === 'Waiting for popup callback') return
            clearInterval(timer)
            console.log('SDK result:', status)
            console.log(await page.getByTestId('taob-diagnostics').textContent())
            console.log('TAOB token network requests:', tokenRequests)
        } catch {
            // The human may be navigating or closing the browser.
        }
    }, 1000)
    browser.on('disconnected', () => clearInterval(timer))
}

main().catch((error) => {
    console.error(error.message)
    process.exit(1)
})
