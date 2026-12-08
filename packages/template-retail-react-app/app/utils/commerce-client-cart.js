/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {findAddedCoupon, isCouponApplied} from '@salesforce/retail-react-app/app/utils/coupon-utils'

export const CART_ACTION_EVENT = 'cimulate:cart-action'
export const CART_UPDATE_EVENT = 'cimulate:cart-update'
export const CART_CHANGED_EVENT = 'commerceclient:cart-changed'
// Catalog decoration is excluded from serialized basket/version state.
export const CART_PRODUCTS = Symbol('commerce-client-products')

export const normalizeCartTransport = (value) =>
    typeof value === 'string' && value.trim().toLowerCase() === 'direct' ? 'direct' : 'agent'

export const normalizeCartPageUrl = (value) => {
    if (typeof value !== 'string' || !value.trim()) return ''
    const url = value.trim()
    // Backslashes and control characters can change the URL's parsed origin.
    if (url.includes('\\') || [...url].some((character) => character.charCodeAt(0) <= 32)) return ''
    if (url.startsWith('/') && !url.startsWith('//')) return url
    try {
        const parsed = new URL(url)
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? url : ''
    } catch (error) {
        return ''
    }
}

// Compare storefront basket data with the last basket published to the widget.
export const basketVersion = (basket) => JSON.stringify(basket || null)

const normalizeCouponCode = (code) => code?.trim().toLowerCase()
const adjustmentLabels = (adjustments) =>
    adjustments.map((entry) => entry.itemText || entry.promotionId).filter(Boolean)
const discountAmount = (adjustments) =>
    adjustments.length
        ? -adjustments.reduce((sum, adjustment) => sum + (adjustment.price ?? 0), 0)
        : null

export const mapBasketToWidgetCart = (basket, {checkoutUrl = '/checkout'} = {}) => {
    const coupons = (basket?.couponItems || []).map((item) => ({
        code: item.code,
        id: item.couponItemId,
        status: isCouponApplied(item) ? 'applied' : item.statusCode
    }))
    const couponsByCode = new Map(
        coupons.map((coupon) => [normalizeCouponCode(coupon.code), coupon])
    )
    const orderAdjustments = basket?.orderPriceAdjustments || []
    const orderPromotions = orderAdjustments.filter(
        (entry) => !normalizeCouponCode(entry.couponCode)
    )
    const orderCoupons = orderAdjustments.filter((entry) => normalizeCouponCode(entry.couponCode))
    const shippingAdjustments = (basket?.shippingItems || []).flatMap(
        (item) => item.priceAdjustments || []
    )
    const shippingDiscount = discountAmount(shippingAdjustments)
    const shippingTotal = basket?.shippingTotal ?? null
    return {
        id: basket?.basketId || '',
        currencyCode: basket?.currency || '',
        items: (basket?.productItems || []).map((item) => {
            const product = basket[CART_PRODUCTS]?.[item.productId]
            const image =
                product?.imageGroups?.find((group) => group.viewType === 'small') ||
                product?.imageGroups?.[0]
            const variants =
                product?.variationAttributes
                    ?.map((attribute) => {
                        const value = product.variationValues?.[attribute.id]
                        return {
                            lbl: attribute.name || attribute.id,
                            type: attribute.id,
                            value:
                                attribute.values?.find((entry) => entry.value === value)?.name ||
                                value
                        }
                    })
                    .filter((entry) => entry.value) || []
            const adjustments = item.priceAdjustments || []
            const subtotalBeforeOrderDiscount =
                item.price == null ? undefined : item.price - (discountAmount(adjustments) ?? 0)
            const itemCoupons = new Map()
            for (const {couponCode} of adjustments) {
                const code = normalizeCouponCode(couponCode)
                if (code) {
                    itemCoupons.set(code, couponsByCode.get(code) ?? {code: couponCode})
                }
            }
            return {
                itemId: item.itemId,
                productId: item.productId,
                name: item.productName || item.productId,
                imageUrl: item.image?.link || image?.images?.[0]?.link || '',
                ...(product?.minOrderQuantity ? {minQuantity: product.minOrderQuantity} : {}),
                quantity: item.quantity,
                // Order discounts are displayed separately from merchandise prices.
                itemSubtotal:
                    item.priceAfterItemDiscount ??
                    subtotalBeforeOrderDiscount ??
                    item.priceAfterOrderDiscount ??
                    0,
                originalSubtotal:
                    item.basePrice == null ? item.price ?? 0 : item.basePrice * item.quantity,
                variants: variants.length
                    ? variants
                    : (item.variationValues || []).map(({name, key, value}) => ({
                          lbl: name || key,
                          type: key,
                          value
                      })),
                promotions: adjustmentLabels(
                    adjustments.filter((entry) => !normalizeCouponCode(entry.couponCode))
                ),
                coupons: [...itemCoupons.values()]
            }
        }),
        subtotal: basket?.productSubTotal ?? 0,
        total: basket?.orderTotal ?? basket?.productTotal ?? basket?.productSubTotal ?? 0,
        taxes: basket?.taxTotal ?? null,
        taxationMode: basket?.taxation || null,
        // SCAPI shippingTotal already includes shipping adjustments.
        shippingCost: shippingTotal == null ? null : shippingTotal + (shippingDiscount ?? 0),
        shippingDiscount:
            shippingDiscount ??
            (shippingTotal != null && basket?.adjustedShippingTotal != null
                ? shippingTotal - basket.adjustedShippingTotal
                : null),
        shippingPromotions: adjustmentLabels(
            shippingAdjustments.filter((entry) => !normalizeCouponCode(entry.couponCode))
        ),
        promotionsDiscount: discountAmount(orderPromotions),
        promotions: adjustmentLabels(orderPromotions),
        couponsDiscount: discountAmount(orderCoupons),
        couponsApplied: coupons.filter((coupon) => coupon.status === 'applied'),
        coupons,
        headerMessage: null,
        bodyMessage: null,
        footerMessage: null,
        checkoutButtonUrl: checkoutUrl,
        expressPaymentUrl: null
    }
}

const CHECK_CART = 'Open View Cart to check the basket before making another change.'
const TIMED_OUT = 'The cart request timed out. Try again.'
const SHOPPER_CHANGED = 'Your shopper session changed. Open View Cart before trying again.'
const COUPON_REJECTED = 'This coupon code could not be applied. Check the code and try again.'
const COUPON_INELIGIBLE = 'This coupon does not apply to your current basket. Try a different code.'

// Only explicit rejections from the write itself can bypass the recovery barrier.
const getWriteRejectionMessage = (error, action) => {
    switch (error?.response?.status) {
        case 400:
        case 422:
            if (action === 'coupon') return COUPON_REJECTED
            if (action === 'quantity')
                return 'This quantity could not be applied. Check the quantity and try again.'
            return 'The cart change was rejected. Check your selection and try again.'
        case 401:
        case 403:
            return 'Your shopper session could not be verified. Refresh the page and try again.'
        case 404:
            return 'The basket or item is no longer available. Open View Cart to refresh it.'
        default:
            return undefined
    }
}

/** Serialized, single-attempt adapter. Neither a timeout nor a failed follow-up
 * read resends a write. Only an explicit successful View Cart read clears an
 * uncertain-write barrier, after the original request has settled. */
export const createCommerceClientCart = ({
    getIdentity,
    readBasket,
    writeBasket,
    publish,
    pushCart,
    clear,
    timeoutMs = 8000
}) => {
    let generation = 0
    let revision = 0
    let lastActionCartRevision
    let queue = Promise.resolve()
    let uncertain = false
    let pendingActions = 0
    let deferredSnapshot
    let pendingWrites = 0
    const valid = (identity, epoch, version) =>
        identity === getIdentity() && epoch === generation && version === revision
    const deadline = async (operation) => {
        let timer
        try {
            return await Promise.race([
                operation,
                new Promise((resolve, reject) => {
                    timer = setTimeout(() => reject(new Error(TIMED_OUT)), timeoutMs)
                })
            ])
        } finally {
            clearTimeout(timer)
        }
    }
    // The widget gives an external push precedence over an action from the moment of dispatch.
    // Keep the latest snapshot for the response, including when the action fails.
    const publishSnapshot = (basket, identity, version) => {
        const cart = publish(basket, identity)
        if (pendingActions) deferredSnapshot = {version, cart}
        return cart
    }
    const read = async (identity, epoch, version) => {
        const basket = await readBasket(identity)
        if (!valid(identity, epoch, version)) throw new Error(SHOPPER_CHANGED)
        const cart = publishSnapshot(basket, identity, version)
        if (!pendingActions) pushCart(cart)
        return {ok: true, cart}
    }
    const refresh = () => {
        const identity = getIdentity()
        const epoch = generation
        const version = ++revision
        const result = queue.then(async () => {
            // An action may already have returned this refresh's basket to the widget.
            // Pushing it again can supersede the shopper's next edit.
            if (!valid(identity, epoch, version) || version === lastActionCartRevision) return
            try {
                // Only background reads push. Widget actions receive their cart through respond().
                return await deadline(read(identity, epoch, version))
            } catch (error) {
                if (valid(identity, epoch, version)) revision++
                throw error
            }
        })
        queue = result.catch(() => {})
        return result
    }
    const action = (request) => {
        const identity = getIdentity()
        const epoch = generation
        pendingActions++
        const expiresAt = performance.now() + timeoutMs
        let active = true
        let sent = false

        const run = async () => {
            let version = revision
            const checkActive = () => {
                if (!active || performance.now() >= expiresAt) throw new Error(TIMED_OUT)
                if (!valid(identity, epoch, version)) throw new Error(SHOPPER_CHANGED)
            }
            checkActive()
            const isWrite = request.action !== 'get'
            if (isWrite ? uncertain : pendingWrites) throw new Error(CHECK_CART)

            let basket = await readBasket(identity)
            checkActive()
            let couponError
            if (isWrite) {
                validateCartAction(request, basket)
                const priorBasket = basket
                const couponCode =
                    request.action === 'coupon' ? normalizeCouponCode(request.code) : null
                const matchesCode = (item) => normalizeCouponCode(item.code) === couponCode
                if (couponCode) {
                    const existing = basket?.couponItems?.find(matchesCode)
                    if (existing) {
                        lastActionCartRevision = version
                        return {
                            cart: publishSnapshot(basket, identity, version),
                            ok: false,
                            error: isCouponApplied(existing)
                                ? 'This coupon code is already applied.'
                                : COUPON_INELIGIBLE
                        }
                    }
                }
                const beforeMutation = () => {
                    checkActive()
                    if (!sent) {
                        sent = true
                        pendingWrites++
                    }
                }
                try {
                    await writeBasket(request, basket, identity, beforeMutation)
                } catch (error) {
                    const message = getWriteRejectionMessage(error, request.action)
                    if (!sent || !message) throw error
                    const sameShopper = identity === getIdentity() && epoch === generation
                    return {ok: false, error: sameShopper ? message : SHOPPER_CHANGED}
                } finally {
                    if (sent) pendingWrites--
                }
                // A storefront refresh can supersede the basket read after a confirmed write.
                // Read the latest revision without resending the mutation.
                do {
                    version = revision
                    checkActive()
                    basket = await readBasket(identity)
                } while (version !== revision)
                checkActive()
                if (couponCode) {
                    const added = findAddedCoupon(priorBasket, {
                        couponItems: basket?.couponItems?.filter(matchesCode)
                    })
                    if (!isCouponApplied(added)) {
                        couponError = added ? COUPON_INELIGIBLE : COUPON_REJECTED
                    }
                }
            }
            const cart = publishSnapshot(basket, identity, version)
            if (!isWrite) uncertain = false
            lastActionCartRevision = version
            return couponError ? {ok: false, cart, error: couponError} : {ok: true, cart}
        }

        const previous = queue
        const result = deadline(previous.then(run))
            .catch((error) => {
                active = false
                if (sent && epoch === generation) uncertain = true
                return {ok: false, error: sent ? CHECK_CART : error.message || CHECK_CART}
            })
            .then((response) => {
                if (epoch !== generation) return response
                pendingActions--
                const snapshot = deferredSnapshot
                if (!pendingActions) deferredSnapshot = undefined
                if (!response.cart && snapshot && valid(identity, epoch, snapshot.version)) {
                    return {...response, cart: snapshot.cart}
                }
                return response
            })
        // A queued action can expire before its turn. Its successor must still wait for the
        // previous turn, and any write already in flight stays behind the recovery barrier.
        queue = previous.then(() => result)
        return result
    }
    return {
        action,
        refresh,
        // A late image/variant update is optional. Drop it if newer cart work starts.
        presentWhenIdle: (present) => {
            const scheduled = queue
            scheduled.then((result) => {
                // Keep a failed action's error visible. A cart-set event would dismiss it.
                if (result?.ok === false) return
                // Let the widget consume its action response before any cosmetic push.
                setTimeout(() => {
                    if (scheduled === queue && !pendingActions && !uncertain) present()
                }, 0)
            })
        },
        reset: () => {
            generation++
            revision++
            uncertain = false
            pendingActions = 0
            deferredSnapshot = undefined
            clear()
        }
    }
}

export const validateCartAction = (request, basket) => {
    if (!['add', 'quantity', 'remove', 'coupon'].includes(request.action))
        throw new Error('Unsupported cart action.')
    if (
        ['add', 'quantity'].includes(request.action) &&
        (!Number.isSafeInteger(request.quantity) || request.quantity < 1)
    )
        throw new Error('Choose a positive whole-number quantity.')
    if (
        request.action === 'add' &&
        (typeof request.productId !== 'string' || !request.productId.trim())
    )
        throw new Error('Select a product variant first.')
    if (request.action === 'coupon' && (typeof request.code !== 'string' || !request.code.trim()))
        throw new Error('Enter a coupon code.')
    if (
        ['quantity', 'remove'].includes(request.action) &&
        !basket?.productItems?.some(
            (item) => item.itemId === request.itemId && item.productId === request.productId
        )
    )
        throw new Error('This item changed. Open View Cart to refresh it.')
}
