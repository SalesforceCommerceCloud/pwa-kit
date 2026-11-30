/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {useEffect, useRef} from 'react'
import {useShopperBasketsV2Mutation as useShopperBasketsMutation} from '@salesforce/commerce-sdk-react'

import {useCurrentBasket} from '@salesforce/retail-react-app/app/hooks/use-current-basket'
import {useCurrency} from '@salesforce/retail-react-app/app/hooks/use-currency'
import {
    isCouponApplied,
    wasCouponApplied
} from '@salesforce/retail-react-app/app/utils/coupon-utils'

export const COMMERCE_CLIENT_CART_ACTION_EVENT = 'cimulate:cart-action'

const finiteNumberOr = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback

const toPromotionLabels = (adjustments = []) =>
    adjustments.map((adjustment) => adjustment?.promotionId || adjustment?.itemText).filter(Boolean)

const toVariants = (item = {}) => {
    if (Array.isArray(item.variationAttributes)) {
        return item.variationAttributes
            .map((attribute) => ({
                lbl: attribute?.name || attribute?.id || '',
                type: attribute?.id || '',
                value:
                    attribute?.values?.find((value) => value?.selected)?.name ||
                    attribute?.value ||
                    ''
            }))
            .filter((attribute) => attribute.value)
    }

    return Object.entries(item.variationValues || {}).map(([type, value]) => ({
        lbl: type,
        type,
        value: String(value)
    }))
}

const toCoupon = (coupon) => ({
    code: coupon?.code || '',
    ...(coupon?.couponItemId ? {id: coupon.couponItemId} : {}),
    ...(coupon?.statusCode ? {status: coupon.statusCode} : {})
})

/**
 * Convert the SCAPI basket into the cart contract consumed by Cimulate direct-cart mode.
 */
export const mapBasketToCommerceClientCart = (
    basket,
    {currency = 'USD', checkoutButtonUrl = null, expressPaymentUrl = null} = {}
) => {
    const productSubtotal = finiteNumberOr(basket?.productSubTotal, 0)
    const productTotal = finiteNumberOr(basket?.productTotal, productSubtotal)
    const merchandiseDiscount = Math.max(0, productSubtotal - productTotal)
    const couponItems = basket?.couponItems || []

    return {
        id: basket?.basketId || '',
        currencyCode: basket?.currency || currency,
        items: (basket?.productItems || []).map((item) => ({
            itemId: item.itemId,
            productId: item.productId || '',
            name: item.productName || item.itemText || item.productId || '',
            imageUrl: item.image?.link || item.imageUrl || '',
            quantity: finiteNumberOr(item.quantity, 0),
            itemSubtotal: finiteNumberOr(
                item.priceAfterOrderDiscount,
                finiteNumberOr(item.priceAfterItemDiscount, finiteNumberOr(item.price, 0))
            ),
            originalSubtotal: finiteNumberOr(item.price, finiteNumberOr(item.basePrice, 0)),
            variants: toVariants(item),
            promotions: toPromotionLabels(item.priceAdjustments),
            coupons: []
        })),
        subtotal: productSubtotal,
        total: finiteNumberOr(basket?.orderTotal, 0),
        taxes:
            typeof basket?.taxTotal === 'number' && Number.isFinite(basket.taxTotal)
                ? basket.taxTotal
                : null,
        taxationMode: ['gross', 'net'].includes(basket?.taxation) ? basket.taxation : null,
        shippingCost:
            typeof basket?.shippingTotal === 'number' && Number.isFinite(basket.shippingTotal)
                ? basket.shippingTotal
                : null,
        shippingDiscount: null,
        shippingPromotions: toPromotionLabels(
            (basket?.shippingItems || []).flatMap((item) => item?.priceAdjustments || [])
        ),
        promotionsDiscount: merchandiseDiscount || null,
        promotions: toPromotionLabels(basket?.orderPriceAdjustments),
        couponsDiscount: null,
        couponsApplied: couponItems.filter(isCouponApplied).map(toCoupon),
        coupons: couponItems.map(toCoupon),
        headerMessage: null,
        bodyMessage: null,
        footerMessage: null,
        checkoutButtonUrl,
        expressPaymentUrl
    }
}

const getErrorMessage = (error) =>
    error instanceof Error && error.message ? error.message : 'Unable to update the cart'

/**
 * Handles Cimulate's direct-cart event contract. Cimulate supplies `respond`; this
 * adapter performs the SCAPI operation and returns the complete updated basket.
 */
export const createCommerceClientCartActionHandler = ({
    getBasket,
    refreshBasket,
    setBasket,
    updateItemInBasket,
    removeItemFromBasket,
    addCouponToBasket,
    mapBasket
}) =>
    async function handleCommerceClientCartAction(event) {
        const detail = event?.detail
        if (!detail || typeof detail.respond !== 'function') return

        const respond = detail.respond
        const currentBasket = getBasket()

        try {
            let updatedBasket = currentBasket

            switch (detail.action) {
                case 'get': {
                    updatedBasket = refreshBasket ? await refreshBasket() : currentBasket
                    break
                }
                case 'quantity': {
                    const item = currentBasket?.productItems?.find(
                        (productItem) => productItem.itemId === detail.itemId
                    )
                    if (!currentBasket?.basketId || !item) {
                        throw new Error('The cart item is no longer available')
                    }
                    if (!Number.isSafeInteger(detail.quantity) || detail.quantity < 1) {
                        throw new Error('The requested quantity is invalid')
                    }
                    updatedBasket = await updateItemInBasket({
                        parameters: {
                            basketId: currentBasket.basketId,
                            itemId: item.itemId
                        },
                        body: {
                            productId: item.productId,
                            quantity: detail.quantity
                        }
                    })
                    break
                }
                case 'remove':
                    if (!currentBasket?.basketId || !detail.itemId) {
                        throw new Error('The cart item is no longer available')
                    }
                    updatedBasket = await removeItemFromBasket({
                        parameters: {
                            basketId: currentBasket.basketId,
                            itemId: detail.itemId
                        }
                    })
                    break
                case 'coupon':
                    if (!currentBasket?.basketId || !detail.code?.trim()) {
                        throw new Error('A coupon code is required')
                    }
                    updatedBasket = await addCouponToBasket({
                        parameters: {basketId: currentBasket.basketId},
                        body: {code: detail.code.trim()}
                    })
                    if (!wasCouponApplied(currentBasket, updatedBasket)) {
                        setBasket(updatedBasket)
                        respond({
                            ok: false,
                            error: 'The coupon could not be applied to this cart',
                            cart: mapBasket(updatedBasket)
                        })
                        return
                    }
                    break
                default:
                    throw new Error(`Unsupported cart action: ${detail.action || 'unknown'}`)
            }

            if (updatedBasket) setBasket(updatedBasket)
            respond({ok: true, cart: mapBasket(updatedBasket)})
        } catch (error) {
            respond({
                ok: false,
                error: getErrorMessage(error),
                ...(getBasket() ? {cart: mapBasket(getBasket())} : {})
            })
        }
    }

const useCommerceClientCartActions = ({
    enabled = false,
    checkoutButtonUrl = null,
    expressPaymentUrl = null
} = {}) => {
    const {data: basket, refetch: refetchBaskets} = useCurrentBasket()
    const {currency} = useCurrency()
    const basketRef = useRef(basket)
    basketRef.current = basket

    const {mutateAsync: updateItemInBasket} = useShopperBasketsMutation('updateItemInBasket')
    const {mutateAsync: removeItemFromBasket} = useShopperBasketsMutation('removeItemFromBasket')
    const {mutateAsync: addCouponToBasket} = useShopperBasketsMutation('addCouponToBasket')

    const dependenciesRef = useRef({})
    dependenciesRef.current = {
        updateItemInBasket,
        removeItemFromBasket,
        addCouponToBasket,
        refetchBaskets,
        currency,
        checkoutButtonUrl,
        expressPaymentUrl
    }

    useEffect(() => {
        if (!enabled || typeof window === 'undefined') return undefined

        const handler = createCommerceClientCartActionHandler({
            getBasket: () => basketRef.current,
            refreshBasket: async () => {
                const {data} = await dependenciesRef.current.refetchBaskets()
                const currentBasketId = basketRef.current?.basketId
                return (
                    data?.baskets?.find((candidate) => candidate?.basketId === currentBasketId) ||
                    data?.baskets?.find((candidate) => !candidate?.temporaryBasket) ||
                    basketRef.current
                )
            },
            setBasket: (updatedBasket) => {
                basketRef.current = updatedBasket
            },
            updateItemInBasket: (request) => dependenciesRef.current.updateItemInBasket(request),
            removeItemFromBasket: (request) =>
                dependenciesRef.current.removeItemFromBasket(request),
            addCouponToBasket: (request) => dependenciesRef.current.addCouponToBasket(request),
            mapBasket: (updatedBasket) =>
                mapBasketToCommerceClientCart(updatedBasket, {
                    currency: dependenciesRef.current.currency,
                    checkoutButtonUrl: dependenciesRef.current.checkoutButtonUrl,
                    expressPaymentUrl: dependenciesRef.current.expressPaymentUrl
                })
        })

        window.addEventListener(COMMERCE_CLIENT_CART_ACTION_EVENT, handler)
        return () => window.removeEventListener(COMMERCE_CLIENT_CART_ACTION_EVENT, handler)
    }, [enabled])
}

export default useCommerceClientCartActions
