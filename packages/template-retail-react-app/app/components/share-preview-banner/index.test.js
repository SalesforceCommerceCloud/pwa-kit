/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {formatTimeRemaining} from '@salesforce/retail-react-app/app/components/share-preview-banner/index'

const NOW_SECONDS = 1700000000

describe('formatTimeRemaining', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.setSystemTime(NOW_SECONDS * 1000)
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    test('returns days and hours', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 5 * 86400 + 3 * 3600)).toBe('5 days and 3 hours')
    })

    test('returns days only when hours are 0', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 5 * 86400)).toBe('5 days')
    })

    test('returns "1 day" singular', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 86400)).toBe('1 day')
    })

    test('returns "1 day, 1 hour" singular', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 86400 + 3600)).toBe('1 day and 1 hour')
    })

    test('returns "2 days, 1 hour" with singular hour', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 2 * 86400 + 3600)).toBe('2 days and 1 hour')
    })

    test('returns hours and minutes', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 3600 + 1800)).toBe('1 hour and 30 minutes')
    })

    test('returns hours only when minutes are 0', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 7200)).toBe('2 hours')
    })

    test('returns "3 hours, 1 minute" with singular minute', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 3 * 3600 + 60)).toBe('3 hours and 1 minute')
    })

    test('returns "23 hours, 45 minutes"', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 23 * 3600 + 45 * 60)).toBe(
            '23 hours and 45 minutes'
        )
    })

    test('returns minutes only', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 300)).toBe('5 minutes')
        expect(formatTimeRemaining(NOW_SECONDS + 60)).toBe('1 minute')
    })

    test('returns "less than a minute" for < 60 seconds', () => {
        expect(formatTimeRemaining(NOW_SECONDS + 30)).toBe('less than a minute')
        expect(formatTimeRemaining(NOW_SECONDS + 1)).toBe('less than a minute')
    })

    test('returns "less than a minute" for already expired', () => {
        expect(formatTimeRemaining(NOW_SECONDS - 100)).toBe('less than a minute')
    })
})
