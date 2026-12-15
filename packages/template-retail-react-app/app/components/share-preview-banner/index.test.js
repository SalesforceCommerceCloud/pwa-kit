/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {formatTimeRemaining} from './index'

const NOW_SECONDS = 1700000000

describe('formatTimeRemaining', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.setSystemTime(NOW_SECONDS * 1000)
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    test('returns days for >= 2 days', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 5 * 86400)).toBe('5 days')
    })

    test('returns "1 day" for >= 1 day and < 2 days', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 86400)).toBe('1 day')
        expect(formatTimeRemaining(NOW_SECONDS + 86400 + 3600)).toBe('1 day')
    })

    test('returns hours for >= 2 hours', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 7200)).toBe('2 hours')
        expect(formatTimeRemaining(NOW_SECONDS + 10 * 3600)).toBe('10 hours')
    })

    test('returns "1 hour" for >= 1 hour and < 2 hours', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 3600)).toBe('1 hour')
        expect(formatTimeRemaining(NOW_SECONDS + 3600 + 1800)).toBe('1 hour')
    })

    test('returns minutes for >= 2 minutes', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 300)).toBe('5 minutes')
        expect(formatTimeRemaining(NOW_SECONDS + 120)).toBe('2 minutes')
    })

    test('returns "1 minute" for >= 1 minute and < 2 minutes', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 60)).toBe('1 minute')
        expect(formatTimeRemaining(NOW_SECONDS + 90)).toBe('1 minute')
    })

    test('returns "less than a minute" for < 1 minute', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 30)).toBe('less than a minute')
        expect(formatTimeRemaining(NOW_SECONDS + 1)).toBe('less than a minute')
    })

    test('returns "less than a minute" for already expired', () => {
        expect(formatTimeRemaining(NOW_SECONDS - 100)).toBe('less than a minute')
    })
})
