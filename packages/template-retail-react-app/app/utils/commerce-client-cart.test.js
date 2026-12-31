/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
    createCommerceClientCart,
    CART_PRODUCTS,
    mapBasketToWidgetCart,
    normalizeCartTransport,
    normalizeCartPageUrl
} from '@salesforce/retail-react-app/app/utils/commerce-client-cart'

const deferred = () => {
    let resolve, reject
    const promise = new Promise((yes, no) => {
        resolve = yes
        reject = no
    })
    return {promise, resolve, reject}
}
const basket = (quantity = 1) => ({
    basketId: 'basket',
    currency: 'USD',
    productSubTotal: 10 * quantity,
    orderTotal: 10 * quantity,
    productItems: quantity
        ? [
              {
                  itemId: 'line',
                  productId: 'variant-blue-small',
                  productName: 'Shirt',
                  quantity,
                  basePrice: 10,
                  price: 10 * quantity
              }
          ]
        : []
})
const add = {action: 'add', productId: 'variant-blue-small', quantity: 3}
const appliedCoupon = {code: 'save', couponItemId: 'coupon-save', statusCode: 'applied'}
const ineligibleCoupon = {
    code: 'shoes',
    couponItemId: 'coupon-shoes',
    statusCode: 'no_applicable_promotion',
    valid: true
}
const setup = () => {
    let identity = 'shopper-a'
    const readBasket = jest.fn().mockResolvedValue(basket())
    const writeBasket = jest.fn().mockResolvedValue(basket(3))
    const publish = jest.fn((value) => mapBasketToWidgetCart(value))
    const pushCart = jest.fn()
    const clear = jest.fn()
    const adapter = createCommerceClientCart({
        getIdentity: () => identity,
        readBasket,
        writeBasket: (request, basket, identity, beforeMutation) => {
            beforeMutation()
            return writeBasket(request, basket, identity)
        },
        publish,
        pushCart,
        clear,
        timeoutMs: 50
    })
    return {
        adapter,
        readBasket,
        writeBasket,
        publish,
        pushCart,
        clear,
        changeShopper: () => {
            identity = 'shopper-b'
            adapter.reset()
        }
    }
}

it('adds the selected variant and quantity once and returns an authoritative read', async () => {
    const state = setup()
    state.readBasket.mockResolvedValueOnce(basket()).mockResolvedValueOnce(basket(3))
    const result = await state.adapter.action(add)
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
    expect(state.writeBasket).toHaveBeenCalledWith(add, basket(), 'shopper-a')
    expect(state.readBasket).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({
        ok: true,
        cart: {items: [{productId: add.productId, quantity: 3}]}
    })
})

it.each([
    {action: 'quantity', itemId: 'line', productId: 'variant-blue-small', quantity: 2},
    {action: 'remove', itemId: 'line', productId: 'variant-blue-small'}
])('re-reads the basket after $action', async (request) => {
    const state = setup()
    expect(await state.adapter.action(request)).toMatchObject({ok: true})
    expect(state.writeBasket).toHaveBeenCalledWith(request, basket(), 'shopper-a')
    expect(state.readBasket).toHaveBeenCalledTimes(2)
})

it.each(['applied', 'adhoc'])(
    'accepts a newly added %s coupon with a normalized code',
    async (statusCode) => {
        const state = setup()
        const updated = {...basket(), couponItems: [{...appliedCoupon, statusCode}]}
        state.readBasket.mockResolvedValueOnce(basket()).mockResolvedValueOnce(updated)
        expect(await state.adapter.action({action: 'coupon', code: ' SAVE '})).toMatchObject({
            ok: true,
            cart: {couponsApplied: [{code: 'save', status: 'applied'}]}
        })
        expect(state.publish).toHaveBeenCalledWith(updated, 'shopper-a')
    }
)

it('publishes a retained ineligible coupon from a successful API call and permits a retry', async () => {
    const state = setup()
    const retained = {...basket(), couponItems: [ineligibleCoupon]}
    const discounted = {...basket(), couponItems: [ineligibleCoupon, appliedCoupon]}
    state.readBasket
        .mockResolvedValueOnce(basket())
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(discounted)
    state.writeBasket.mockResolvedValueOnce(retained).mockResolvedValueOnce(discounted)

    expect(await state.adapter.action({action: 'coupon', code: 'SHOES'})).toEqual({
        ok: false,
        cart: mapBasketToWidgetCart(retained),
        error: expect.stringContaining('does not apply to your current basket')
    })
    expect(state.publish).toHaveBeenLastCalledWith(retained, 'shopper-a')
    expect(await state.adapter.action({action: 'coupon', code: 'SAVE'})).toMatchObject({
        ok: true,
        cart: {couponsApplied: [{code: 'save'}]}
    })
    expect(state.writeBasket).toHaveBeenCalledTimes(2)
})

it.each([
    {coupon: appliedCoupon, message: 'already applied'},
    {coupon: ineligibleCoupon, message: 'does not apply to your current basket'}
])('reports a $coupon.statusCode coupon already on the basket', async ({coupon, message}) => {
    const state = setup()
    const existing = {...basket(), couponItems: [coupon]}
    state.readBasket.mockResolvedValue(existing)
    expect(
        await state.adapter.action({action: 'coupon', code: ` ${coupon.code.toUpperCase()} `})
    ).toEqual({
        ok: false,
        cart: mapBasketToWidgetCart(existing),
        error: expect.stringContaining(message)
    })
    expect(state.writeBasket).not.toHaveBeenCalled()
    expect(state.publish).toHaveBeenCalledWith(existing, 'shopper-a')
})

it('does not report success when the read contains a newly added but unrelated coupon', async () => {
    const state = setup()
    state.readBasket
        .mockResolvedValueOnce(basket())
        .mockResolvedValueOnce({...basket(), couponItems: [appliedCoupon]})
    expect(await state.adapter.action({action: 'coupon', code: 'OTHER'})).toEqual({
        ok: false,
        cart: mapBasketToWidgetCart({...basket(), couponItems: [appliedCoupon]}),
        error: expect.stringContaining('could not be applied')
    })
})

it('View Cart reads live state without creating a basket or writing', async () => {
    const state = setup()
    state.readBasket.mockResolvedValue(null)
    expect(await state.adapter.action({action: 'get'})).toMatchObject({
        ok: true,
        cart: {items: [], expressPaymentUrl: null}
    })
    expect(state.writeBasket).not.toHaveBeenCalled()
})

it.each([0, -1, 1.2, NaN, '2'])(
    'rejects invalid add quantity %s before a write',
    async (quantity) => {
        const state = setup()
        expect(await state.adapter.action({...add, quantity})).toMatchObject({ok: false})
        expect(state.writeBasket).not.toHaveBeenCalled()
    }
)

it('rejects old or mismatched line ids', async () => {
    const state = setup()
    expect(
        await state.adapter.action({
            action: 'remove',
            itemId: 'old-line',
            productId: 'variant-blue-small'
        })
    ).toMatchObject({ok: false})
    expect(state.writeBasket).not.toHaveBeenCalled()
})

const scapiError = (status) => Object.assign(new Error('SCAPI error'), {response: {status}})

it.each([
    [400, 'This coupon code could not be applied'],
    [401, 'Your shopper session could not be verified'],
    [403, 'Your shopper session could not be verified'],
    [404, 'The basket or item is no longer available'],
    [422, 'This coupon code could not be applied']
])('leaves edits enabled after SCAPI rejects a write with %s', async (status, message) => {
    const state = setup()
    state.readBasket
        .mockResolvedValueOnce(basket())
        .mockResolvedValueOnce(basket())
        .mockResolvedValueOnce({...basket(), couponItems: [appliedCoupon]})
    state.writeBasket.mockRejectedValueOnce(scapiError(status))
    expect(await state.adapter.action({action: 'coupon', code: 'INVALID'})).toMatchObject({
        ok: false,
        error: expect.stringContaining(message)
    })
    expect(await state.adapter.action({action: 'coupon', code: 'SAVE'})).toMatchObject({
        ok: true
    })
    expect(state.writeBasket).toHaveBeenCalledTimes(2)
})

it.each([408, 500])('keeps edits locked after an uncertain write response (%s)', async (status) => {
    const state = setup()
    state.writeBasket.mockRejectedValueOnce(scapiError(status))
    expect(await state.adapter.action(add)).toMatchObject({
        ok: false,
        error: expect.stringContaining('View Cart')
    })
    expect(await state.adapter.action(add)).toMatchObject({ok: false})
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
})

it('never retries a write after a failed follow-up read; requires explicit View Cart recovery', async () => {
    const state = setup()
    state.readBasket.mockResolvedValueOnce(basket()).mockRejectedValueOnce(scapiError(400))
    expect(await state.adapter.action(add)).toMatchObject({
        ok: false,
        error: expect.stringContaining('View Cart')
    })
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
    await state.adapter.refresh() // Background sync does not unlock edits.
    expect(await state.adapter.action(add)).toMatchObject({ok: false})
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
    await state.adapter.action({action: 'get'})
    expect(await state.adapter.action(add)).toMatchObject({ok: true})
    expect(state.writeBasket).toHaveBeenCalledTimes(2)
})

it('blocks further writes when a mutation response is lost, even after a failed View Cart', async () => {
    const state = setup()
    state.writeBasket.mockRejectedValueOnce(new Error('connection lost'))
    await state.adapter.action(add)
    state.readBasket.mockRejectedValueOnce(new Error('offline'))
    expect(await state.adapter.action({action: 'get'})).toMatchObject({ok: false})
    expect(await state.adapter.action(add)).toMatchObject({ok: false})
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
})

it('counts queue time toward the deadline and permits one fresh add after an unsent add expires', async () => {
    jest.useFakeTimers()
    try {
        const state = setup()
        const refreshRead = deferred()
        const actionRead = deferred()
        state.readBasket
            .mockReturnValueOnce(refreshRead.promise)
            .mockReturnValueOnce(actionRead.promise)
        const refresh = state.adapter.refresh()
        const first = state.adapter.action(add)
        await jest.advanceTimersByTimeAsync(35)
        refreshRead.resolve(basket())
        await refresh
        await jest.advanceTimersByTimeAsync(16)
        expect(await first).toMatchObject({ok: false, error: expect.stringContaining('timed out')})
        const retry = state.adapter.action(add)
        actionRead.resolve(basket())
        expect(await retry).toMatchObject({ok: true})
        expect(state.writeBasket).toHaveBeenCalledTimes(1)
    } finally {
        jest.useRealTimers()
    }
})

it('never starts a basket read for an action that expired while still queued', async () => {
    jest.useFakeTimers()
    try {
        const state = setup()
        const refreshRead = deferred()
        state.readBasket.mockReturnValueOnce(refreshRead.promise)
        const refresh = state.adapter.refresh().catch(() => {})
        const first = state.adapter.action(add)
        await jest.advanceTimersByTimeAsync(51)
        expect(await first).toMatchObject({ok: false, error: expect.stringContaining('timed out')})
        refreshRead.resolve(basket())
        await refresh
        expect(state.readBasket).toHaveBeenCalledTimes(1)
        expect(state.writeBasket).not.toHaveBeenCalled()
    } finally {
        jest.useRealTimers()
    }
})

it('expires an in-flight write and ignores its late response without replaying it', async () => {
    jest.useFakeTimers()
    const state = setup()
    const write = deferred()
    state.writeBasket.mockReturnValueOnce(write.promise)
    const action = state.adapter.action(add)
    await jest.advanceTimersByTimeAsync(51)
    expect(await action).toMatchObject({ok: false})
    expect(await state.adapter.action(add)).toMatchObject({ok: false})
    // A read while the write is still in flight cannot lift the barrier.
    expect(await state.adapter.action({action: 'get'})).toMatchObject({ok: false})
    write.resolve(basket(3))
    await Promise.resolve()
    await Promise.resolve()
    expect(state.publish).not.toHaveBeenCalled()
    expect(state.writeBasket).toHaveBeenCalledTimes(1)
    expect(await state.adapter.action({action: 'get'})).toMatchObject({ok: true})
    jest.useRealTimers()
})

it('clears the widget and discards reads and queued writes from the previous shopper', async () => {
    const state = setup()
    const read = deferred()
    state.readBasket.mockReturnValueOnce(read.promise)
    const first = state.adapter.action({action: 'get'})
    await Promise.resolve()
    const queued = state.adapter.action(add)
    state.changeShopper()
    read.resolve(basket())
    expect(await first).toMatchObject({ok: false})
    expect(await queued).toMatchObject({ok: false})
    expect(state.clear).toHaveBeenCalled()
    expect(state.publish).not.toHaveBeenCalled()
    expect(state.writeBasket).not.toHaveBeenCalled()
    expect(await state.adapter.action({action: 'get'})).toMatchObject({ok: true})
})

it.each(['write', 'read'])(
    'accepts the next quantity edit without pushing the refresh already handled during the %s',
    async (overlap) => {
        const state = setup()
        const started = deferred()
        const release = deferred()
        let quantity = 1
        let holdRead = overlap === 'read'
        const action = (quantity) =>
            state.adapter.action({
                action: 'quantity',
                productId: add.productId,
                itemId: 'line',
                quantity
            })

        state.readBasket.mockImplementation(async () => {
            const snapshot = basket(quantity)
            if (quantity === 2 && holdRead) {
                holdRead = false
                started.resolve()
                await release.promise
            }
            return snapshot
        })
        state.writeBasket.mockImplementation(async (request) => {
            quantity = request.quantity
            if (quantity === 2 && overlap === 'write') {
                started.resolve()
                await release.promise
            }
        })

        const first = action(2)
        await started.promise
        quantity = 3
        const refresh = state.adapter.refresh()
        release.resolve()

        expect(await first).toMatchObject({ok: true, cart: {items: [{quantity: 3}]}})
        const next = action(4)
        await refresh
        expect(await next).toMatchObject({ok: true, cart: {items: [{quantity: 4}]}})
        expect(state.pushCart).not.toHaveBeenCalled()
        expect(state.writeBasket.mock.calls.map(([request]) => request.quantity)).toEqual([2, 4])

        quantity = 5
        await state.adapter.refresh()
        expect(state.pushCart).toHaveBeenCalledTimes(1)
        expect(state.pushCart.mock.calls[0][0].items[0].quantity).toBe(5)
    }
)

it('returns the ineligible coupon cart and accepts an immediate edit during an overlapping refresh', async () => {
    const state = setup()
    const retained = {...basket(), couponItems: [ineligibleCoupon]}
    const discounted = {...basket(), couponItems: [ineligibleCoupon, appliedCoupon]}
    state.readBasket
        .mockResolvedValueOnce(basket())
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(discounted)
    let refresh
    state.writeBasket.mockImplementationOnce(async () => {
        refresh = state.adapter.refresh()
    })

    expect(await state.adapter.action({action: 'coupon', code: 'SHOES'})).toMatchObject({
        ok: false,
        error: expect.stringContaining('does not apply'),
        cart: mapBasketToWidgetCart(retained)
    })
    const replacement = state.adapter.action({action: 'coupon', code: 'SAVE'})
    await refresh
    expect(await replacement).toMatchObject({ok: true, cart: mapBasketToWidgetCart(discounted)})
    expect(state.pushCart).not.toHaveBeenCalled()
})

it.each(['success', 'failed preread'])(
    'delivers an overlapping background read through the pending edit (%s)',
    async (outcome) => {
        const state = setup()
        const snapshot = deferred()
        state.readBasket.mockReturnValueOnce(snapshot.promise)
        const refresh = state.adapter.refresh()
        await Promise.resolve()
        if (outcome === 'success')
            state.readBasket.mockResolvedValueOnce(basket()).mockResolvedValueOnce(basket(3))
        else state.readBasket.mockRejectedValueOnce(new Error('offline'))
        const edit = state.adapter.action({
            action: 'quantity',
            itemId: 'line',
            productId: add.productId,
            quantity: 3
        })
        snapshot.resolve(basket(2))
        await refresh
        expect(await edit).toMatchObject({
            ok: outcome === 'success',
            cart: {items: [{quantity: outcome === 'success' ? 3 : 2}]}
        })
        expect(state.pushCart).not.toHaveBeenCalled()
    }
)

it.each(['write rejection', 'failed preread'])(
    'does not push an old quantity during the edit immediately after a %s',
    async (failure) => {
        const state = setup()
        let refresh
        const oldSnapshot = deferred()
        const started = deferred()
        const fail = async () => {
            refresh = state.adapter.refresh()
            throw scapiError(400)
        }
        if (failure === 'write rejection') {
            state.readBasket.mockResolvedValueOnce(basket())
            state.writeBasket.mockImplementationOnce(fail)
        } else {
            state.readBasket.mockImplementationOnce(fail)
        }
        state.readBasket
            .mockImplementationOnce(() => {
                started.resolve()
                return oldSnapshot.promise
            })
            .mockResolvedValueOnce(basket())
            .mockResolvedValueOnce(basket(3))

        expect(await state.adapter.action(add)).toMatchObject({ok: false})
        await started.promise
        const edit = state.adapter.action({
            action: 'quantity',
            itemId: 'line',
            productId: add.productId,
            quantity: 3
        })
        oldSnapshot.resolve(basket())
        await refresh
        expect(await edit).toMatchObject({ok: true, cart: {items: [{quantity: 3}]}})
        expect(state.pushCart).not.toHaveBeenCalled()
    }
)

it('discards a stale read after a storefront change and publishes the new authoritative cart', async () => {
    const state = setup()
    const old = deferred()
    state.readBasket.mockReturnValueOnce(old.promise).mockResolvedValueOnce(basket(5))
    const initial = state.adapter.action({action: 'get'})
    await Promise.resolve()
    const refresh = state.adapter.refresh()
    old.resolve(basket())
    expect(await initial).toMatchObject({ok: false})
    await refresh
    expect(state.publish).toHaveBeenCalledTimes(1)
    expect(state.publish).toHaveBeenCalledWith(basket(5), 'shopper-a')
})

it('does not publish a read that finishes after its deadline', async () => {
    jest.useFakeTimers()
    const state = setup()
    const read = deferred()
    state.readBasket.mockReturnValueOnce(read.promise)
    const result = state.adapter.action({action: 'get'})
    await jest.advanceTimersByTimeAsync(51)
    expect(await result).toMatchObject({ok: false})
    read.resolve(basket())
    await Promise.resolve()
    expect(state.publish).not.toHaveBeenCalled()
    jest.useRealTimers()
})

it.each(['direct', 'DIRECT', ' Direct '])('uses direct cart transport for %j', (value) => {
    expect(normalizeCartTransport(value)).toBe('direct')
})

it.each([undefined, null, true, 'invalid', '   '])(
    'falls back to agent cart transport for %j',
    (value) => {
        expect(normalizeCartTransport(value)).toBe('agent')
    }
)

it('validates optional iframe URLs', () => {
    expect(normalizeCartPageUrl('/cart?embedded=true')).toBe('/cart?embedded=true')
    expect(normalizeCartPageUrl('https://merchant.example/cart')).toBe(
        'https://merchant.example/cart'
    )
    for (const url of [
        'javascript:alert(1)',
        '//other.example',
        '/\\other.example',
        'https://user:pass@example.com',
        'http://other.example/cart'
    ])
        expect(normalizeCartPageUrl(url)).toBe('')
})

it.each([
    [95, 90, 95],
    [null, 90, 90],
    [null, 0, 0],
    [null, undefined, 100],
    [0, 90, 0]
])('maps order total %s and product total %s to %s', (orderTotal, productTotal, expected) => {
    expect(mapBasketToWidgetCart({orderTotal, productTotal, productSubTotal: 100})).toMatchObject({
        subtotal: 100,
        total: expected
    })
})

it('maps product images, selected variant labels, discounts and unformatted amounts', () => {
    const value = {
        ...basket(2),
        orderTotal: 18,
        taxTotal: 0,
        taxation: 'gross',
        couponItems: [
            {code: 'SAVE', couponItemId: 'coupon-1', statusCode: 'applied', valid: true},
            {code: 'MANUAL', couponItemId: 'coupon-2', statusCode: 'adhoc', valid: true},
            {
                code: 'LATER',
                couponItemId: 'coupon-3',
                statusCode: 'no_applicable_promotion',
                valid: true
            }
        ],
        orderPriceAdjustments: [{price: -2, itemText: 'Save two'}],
        [CART_PRODUCTS]: {
            'variant-blue-small': {
                imageGroups: [{viewType: 'small', images: [{link: '/shirt.jpg'}]}],
                variationValues: {color: 'blue'},
                variationAttributes: [
                    {id: 'color', name: 'Color', values: [{value: 'blue', name: 'Blue'}]}
                ]
            }
        }
    }
    expect(mapBasketToWidgetCart(value)).toMatchObject({
        total: 18,
        subtotal: 20,
        taxes: 0,
        taxationMode: 'gross',
        promotionsDiscount: 2,
        coupons: [
            {code: 'SAVE', id: 'coupon-1', status: 'applied'},
            {code: 'MANUAL', id: 'coupon-2', status: 'applied'},
            {code: 'LATER', id: 'coupon-3', status: 'no_applicable_promotion'}
        ],
        couponsApplied: [
            {code: 'SAVE', id: 'coupon-1', status: 'applied'},
            {code: 'MANUAL', id: 'coupon-2', status: 'applied'}
        ],
        items: [
            {
                imageUrl: '/shirt.jpg',
                itemSubtotal: 20,
                originalSubtotal: 20,
                variants: [{lbl: 'Color', type: 'color', value: 'Blue'}]
            }
        ]
    })
})

it('counts the shirt coupon in its item price and the shoe coupon once at order level', () => {
    const cart = mapBasketToWidgetCart({
        currency: 'USD',
        productItems: [
            {
                productId: 'shoes',
                quantity: 2,
                basePrice: 130,
                price: 260,
                priceAfterItemDiscount: 260,
                priceAfterOrderDiscount: 210
            },
            {
                productId: 'shirt',
                quantity: 1,
                basePrice: 55,
                price: 55,
                priceAfterItemDiscount: 44,
                priceAfterOrderDiscount: 44,
                priceAdjustments: [{couponCode: 'shirt20', price: -11, itemText: 'Shirt sale'}]
            }
        ],
        couponItems: [
            {code: 'SHIRT20', couponItemId: 'shirt-coupon', statusCode: 'applied'},
            {code: 'SHOES50', couponItemId: 'shoe-coupon', statusCode: 'applied'}
        ],
        productSubTotal: 304,
        productTotal: 254,
        orderPriceAdjustments: [{couponCode: 'shoes50', price: -50}],
        shippingTotal: 9.99,
        taxTotal: 13.2,
        taxation: 'net',
        orderTotal: 277.19
    })
    expect(cart).toMatchObject({
        items: [
            {quantity: 2, itemSubtotal: 260, originalSubtotal: 260, coupons: []},
            {
                quantity: 1,
                itemSubtotal: 44,
                originalSubtotal: 55,
                coupons: [{code: 'SHIRT20', id: 'shirt-coupon', status: 'applied'}],
                promotions: []
            }
        ],
        subtotal: 304,
        couponsDiscount: 50,
        promotionsDiscount: null,
        shippingCost: 9.99,
        shippingDiscount: null,
        taxes: 13.2,
        taxationMode: 'net',
        total: 277.19
    })
})

it('separates coupon-backed, automatic, and shipping adjustments in a gross-tax basket', () => {
    expect(
        mapBasketToWidgetCart({
            productSubTotal: 100,
            orderPriceAdjustments: [
                {couponCode: 'SAVE', promotionId: 'coupon-promotion', price: -10},
                {promotionId: 'automatic-promotion', price: -5}
            ],
            shippingItems: [
                {priceAdjustments: [{promotionId: 'shipping-promotion', price: -3}]},
                {priceAdjustments: [{couponCode: 'SHIP', price: -2}]}
            ],
            shippingTotal: 4.99,
            taxTotal: 14,
            taxation: 'gross',
            orderTotal: 89.99
        })
    ).toMatchObject({
        couponsDiscount: 10,
        promotionsDiscount: 5,
        promotions: ['automatic-promotion'],
        shippingCost: 9.99,
        shippingDiscount: 5,
        shippingPromotions: ['shipping-promotion'],
        taxes: 14,
        taxationMode: 'gross',
        total: 89.99
    })
})

it('maps item adjustments when the discounted line amount and coupon item are omitted', () => {
    expect(
        mapBasketToWidgetCart({
            productItems: [
                {
                    productId: 'shirt',
                    quantity: 1,
                    price: 55,
                    priceAfterOrderDiscount: 39,
                    priceAdjustments: [
                        {priceAdjustmentId: 'a1', couponCode: 'SHIRT20', price: -6},
                        {priceAdjustmentId: 'a2', couponCode: 'SHIRT20', price: -5}
                    ]
                }
            ]
        }).items
    ).toMatchObject([{itemSubtotal: 44, originalSubtotal: 55, coupons: [{code: 'SHIRT20'}]}])
})
