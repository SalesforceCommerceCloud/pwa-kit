/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
    createCommerceClientCartActionHandler,
    mapBasketToCommerceClientCart
} from '@salesforce/retail-react-app/app/hooks/use-commerce-client-cart-actions'

const basket = {
    basketId: 'basket-1',
    currency: 'GBP',
    productSubTotal: 30,
    productTotal: 25,
    orderTotal: 32,
    taxTotal: 2,
    taxation: 'net',
    shippingTotal: 5,
    productItems: [
        {
            itemId: 'line-1',
            productId: 'sku-1',
            productName: 'Running Shoe',
            quantity: 2,
            price: 30,
            priceAfterItemDiscount: 25,
            variationValues: {color: 'Blue'}
        }
    ],
    couponItems: [
        {couponItemId: 'coupon-1', code: 'SAVE5', statusCode: 'applied'},
        {couponItemId: 'coupon-2', code: 'LATER', statusCode: 'no_applicable_promotion'}
    ]
}

describe('Commerce Client direct cart actions', () => {
    test('maps a SCAPI basket to the Cimulate cart contract', () => {
        const result = mapBasketToCommerceClientCart(basket, {
            checkoutButtonUrl: 'https://store.example.com/checkout',
            expressPaymentUrl: 'https://store.example.com/Payments-Express'
        })

        expect(result).toMatchObject({
            id: 'basket-1',
            currencyCode: 'GBP',
            subtotal: 30,
            total: 32,
            taxes: 2,
            taxationMode: 'net',
            shippingCost: 5,
            promotionsDiscount: 5,
            checkoutButtonUrl: 'https://store.example.com/checkout',
            expressPaymentUrl: 'https://store.example.com/Payments-Express'
        })
        expect(result.items[0]).toMatchObject({
            itemId: 'line-1',
            productId: 'sku-1',
            name: 'Running Shoe',
            quantity: 2,
            itemSubtotal: 25,
            originalSubtotal: 30,
            variants: [{lbl: 'color', type: 'color', value: 'Blue'}]
        })
        expect(result.couponsApplied).toEqual([{code: 'SAVE5', id: 'coupon-1', status: 'applied'}])
        expect(result.coupons).toHaveLength(2)
    })

    test('updates quantity and responds with the complete updated cart', async () => {
        let currentBasket = basket
        const updatedBasket = {
            ...basket,
            productItems: [{...basket.productItems[0], quantity: 3}]
        }
        const updateItemInBasket = jest.fn().mockResolvedValue(updatedBasket)
        const respond = jest.fn()
        const handler = createCommerceClientCartActionHandler({
            getBasket: () => currentBasket,
            setBasket: (nextBasket) => {
                currentBasket = nextBasket
            },
            updateItemInBasket,
            removeItemFromBasket: jest.fn(),
            addCouponToBasket: jest.fn(),
            mapBasket: (value) => mapBasketToCommerceClientCart(value)
        })

        await handler({
            detail: {action: 'quantity', itemId: 'line-1', quantity: 3, respond}
        })

        expect(updateItemInBasket).toHaveBeenCalledWith({
            parameters: {basketId: 'basket-1', itemId: 'line-1'},
            body: {productId: 'sku-1', quantity: 3}
        })
        expect(respond).toHaveBeenCalledWith(
            expect.objectContaining({
                ok: true,
                cart: expect.objectContaining({id: 'basket-1'})
            })
        )
        expect(currentBasket).toBe(updatedBasket)
    })

    test('refreshes the basket before responding to a get action', async () => {
        const refreshedBasket = {
            ...basket,
            productItems: [{...basket.productItems[0], quantity: 3}]
        }
        const respond = jest.fn()
        const setBasket = jest.fn()
        const refreshBasket = jest.fn().mockResolvedValue(refreshedBasket)
        const handler = createCommerceClientCartActionHandler({
            getBasket: () => basket,
            refreshBasket,
            setBasket,
            updateItemInBasket: jest.fn(),
            removeItemFromBasket: jest.fn(),
            addCouponToBasket: jest.fn(),
            mapBasket: (value) => mapBasketToCommerceClientCart(value)
        })

        await handler({detail: {action: 'get', respond}})

        expect(refreshBasket).toHaveBeenCalledTimes(1)
        expect(setBasket).toHaveBeenCalledWith(refreshedBasket)
        expect(respond).toHaveBeenCalledWith({
            ok: true,
            cart: expect.objectContaining({
                id: 'basket-1',
                items: [expect.objectContaining({quantity: 3})]
            })
        })
    })

    test('returns the current cart when the action fails', async () => {
        const respond = jest.fn()
        const handler = createCommerceClientCartActionHandler({
            getBasket: () => basket,
            setBasket: jest.fn(),
            updateItemInBasket: jest.fn().mockRejectedValue(new Error('SCAPI failed')),
            removeItemFromBasket: jest.fn(),
            addCouponToBasket: jest.fn(),
            mapBasket: (value) => mapBasketToCommerceClientCart(value)
        })

        await handler({
            detail: {action: 'quantity', itemId: 'line-1', quantity: 3, respond}
        })

        expect(respond).toHaveBeenCalledWith({
            ok: false,
            error: 'SCAPI failed',
            cart: expect.objectContaining({id: 'basket-1'})
        })
    })
})
