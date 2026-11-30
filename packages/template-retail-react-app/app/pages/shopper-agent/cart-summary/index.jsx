/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React, {useEffect, useMemo, useState} from 'react'
import PropTypes from 'prop-types'
import {FormattedMessage, FormattedNumber, useIntl} from 'react-intl'
import {
    Box,
    Button,
    Divider,
    Flex,
    IconButton,
    Image,
    Input,
    Spinner,
    Stack,
    Text
} from '@salesforce/retail-react-app/app/components/shared/ui'
import {CloseIcon} from '@salesforce/retail-react-app/app/components/icons'
import {
    useCustomerId,
    useProducts,
    useShopperBasketsV2Mutation as useShopperBasketsMutation
} from '@salesforce/commerce-sdk-react'
import {useCurrentBasket} from '@salesforce/retail-react-app/app/hooks/use-current-basket'
import useMultiSite from '@salesforce/retail-react-app/app/hooks/use-multi-site'
import {useAppOrigin} from '@salesforce/retail-react-app/app/hooks/use-app-origin'
import {wasCouponApplied} from '@salesforce/retail-react-app/app/utils/coupon-utils'
import {notifyCartSummaryParent} from '@salesforce/retail-react-app/app/components/shopper-agent/cart-summary/messages'
import {mapBasketToCommerceClientCart} from '@salesforce/retail-react-app/app/hooks/use-commerce-client-cart-actions'

const notifyParent = (cart) => {
    if (typeof window === 'undefined' || window.parent === window) return
    notifyCartSummaryParent(window.parent, window.location.origin, cart)
}

const CartSummaryItem = ({item, product, currency, disabled, onQuantityChange, onRemove}) => {
    const [quantity, setQuantity] = useState(item.quantity)
    const image = product?.imageGroups?.[0]?.images?.[0]?.link
    const attributes = product?.variationAttributes || []

    useEffect(() => {
        setQuantity(item.quantity)
    }, [item.quantity])

    const commitQuantity = () => {
        const nextQuantity = Number(quantity)
        if (
            Number.isSafeInteger(nextQuantity) &&
            nextQuantity > 0 &&
            nextQuantity !== item.quantity
        ) {
            onQuantityChange(item, nextQuantity)
        } else {
            setQuantity(item.quantity)
        }
    }

    return (
        <Flex gap={4} align="flex-start" py={4}>
            <Image
                src={image}
                alt=""
                boxSize="96px"
                flexShrink={0}
                borderRadius="md"
                objectFit="cover"
                bg="gray.100"
            />
            <Stack spacing={2} flex="1" minWidth={0}>
                <Text fontWeight="bold" fontSize="lg" noOfLines={2}>
                    {item.productName || product?.name || item.productId}
                </Text>
                {attributes.map((attribute) => {
                    const selected = attribute.values?.find((value) => value.selected)
                    return selected ? (
                        <Text key={attribute.id} color="gray.700">
                            {attribute.name}: {selected.name}
                        </Text>
                    ) : null
                })}
                <Text fontSize="lg">
                    <FormattedNumber
                        style="currency"
                        currency={currency}
                        value={item.priceAfterItemDiscount ?? item.price ?? 0}
                    />
                </Text>
            </Stack>
            <Flex align="center" gap={2}>
                <Input
                    aria-label={`Quantity for ${item.productName || item.productId}`}
                    type="number"
                    min={1}
                    value={quantity}
                    disabled={disabled}
                    width="72px"
                    textAlign="center"
                    onChange={(event) => setQuantity(event.target.value)}
                    onBlur={commitQuantity}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.currentTarget.blur()
                        }
                    }}
                />
                <IconButton
                    aria-label={`Remove ${item.productName || item.productId}`}
                    icon={<CloseIcon boxSize={3} />}
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => onRemove(item)}
                />
            </Flex>
        </Flex>
    )
}

CartSummaryItem.propTypes = {
    item: PropTypes.object.isRequired,
    product: PropTypes.object,
    currency: PropTypes.string.isRequired,
    disabled: PropTypes.bool,
    onQuantityChange: PropTypes.func.isRequired,
    onRemove: PropTypes.func.isRequired
}

const ShopperAgentCartSummaryPage = () => {
    const customerId = useCustomerId()
    const {data: basket, isLoading, refetch: refetchBaskets} = useCurrentBasket()
    const appOrigin = useAppOrigin()
    const {buildUrl} = useMultiSite()
    const {formatMessage} = useIntl()
    const [coupon, setCoupon] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        if (customerId) refetchBaskets()
    }, [customerId, refetchBaskets])

    const updateItem = useShopperBasketsMutation('updateItemInBasket')
    const removeItem = useShopperBasketsMutation('removeItemFromBasket')
    const addCoupon = useShopperBasketsMutation('addCouponToBasket')
    const busy = updateItem.isLoading || removeItem.isLoading || addCoupon.isLoading

    const productIds = useMemo(
        () =>
            basket?.productItems
                ?.map((item) => item.productId)
                .filter(Boolean)
                .join(',') || '',
        [basket?.productItems]
    )
    const {data: productData} = useProducts(
        {parameters: {ids: productIds, allImages: true}},
        {enabled: Boolean(productIds)}
    )
    const products = useMemo(
        () =>
            (productData?.data || []).reduce((byId, product) => {
                byId[product.id] = product
                return byId
            }, {}),
        [productData]
    )

    const runMutation = async (operation) => {
        setError('')
        try {
            const updatedBasket = await operation()
            notifyParent(
                mapBasketToCommerceClientCart(updatedBasket, {
                    currency: updatedBasket?.currency,
                    checkoutButtonUrl: `${appOrigin}${buildUrl('/checkout')}`,
                    expressPaymentUrl: `${appOrigin}${buildUrl(
                        '/Payments-Express'
                    )}?parentOrigin=${encodeURIComponent(appOrigin)}`
                })
            )
            return updatedBasket
        } catch (mutationError) {
            setError(
                mutationError?.message ||
                    formatMessage({
                        id: 'cart_summary.error.update_failed',
                        defaultMessage: 'We could not update your cart. Please try again.'
                    })
            )
            return null
        }
    }

    const handleQuantityChange = (item, quantity) =>
        runMutation(() =>
            updateItem.mutateAsync({
                parameters: {basketId: basket.basketId, itemId: item.itemId},
                body: {productId: item.productId, quantity}
            })
        )

    const handleRemove = (item) =>
        runMutation(() =>
            removeItem.mutateAsync({
                parameters: {basketId: basket.basketId, itemId: item.itemId}
            })
        )

    const handleCoupon = async () => {
        const code = coupon.trim()
        if (!code || !basket?.basketId) return
        const previousBasket = basket
        const updatedBasket = await runMutation(() =>
            addCoupon.mutateAsync({
                parameters: {basketId: basket.basketId},
                body: {code}
            })
        )
        if (!updatedBasket) return
        if (!wasCouponApplied(previousBasket, updatedBasket)) {
            setError(
                formatMessage({
                    id: 'cart_summary.error.coupon_failed',
                    defaultMessage: 'That coupon could not be applied to this cart.'
                })
            )
            return
        }
        setCoupon('')
    }

    if (isLoading) {
        return (
            <Flex minHeight="320px" align="center" justify="center">
                <Spinner />
            </Flex>
        )
    }

    const items = basket?.productItems || []
    const currency = basket?.currency || 'USD'
    const itemCount = items.reduce((count, item) => count + (item.quantity || 0), 0)

    return (
        <Flex
            direction="column"
            minHeight="100vh"
            bg="purple.50"
            borderWidth="4px"
            borderColor="purple.500"
        >
            <Box px={5} py={2} bg="purple.600" color="white">
                <Text
                    fontSize="sm"
                    fontWeight="bold"
                    textTransform="uppercase"
                    letterSpacing="wide"
                >
                    <FormattedMessage
                        defaultMessage="PWA Kit custom cart iframe"
                        id="cart_summary.storefront_owned_label"
                    />
                </Text>
            </Box>
            <Box px={5} py={4} bg="white" borderBottomWidth="1px">
                <Text fontSize="2xl" fontWeight="bold">
                    <FormattedMessage defaultMessage="Your Cart" id="cart_summary.heading" />
                </Text>
                <Text color="gray.600">
                    <FormattedMessage
                        defaultMessage="{itemCount, plural, =0 {No items} one {# item} other {# items}}"
                        id="cart_summary.item_count"
                        values={{itemCount}}
                    />
                </Text>
            </Box>

            <Box flex="1" px={5} bg="white">
                {items.length ? (
                    <Stack spacing={0} divider={<Divider />}>
                        {items.map((item) => (
                            <CartSummaryItem
                                key={item.itemId}
                                item={item}
                                product={products[item.productId]}
                                currency={currency}
                                disabled={busy}
                                onQuantityChange={handleQuantityChange}
                                onRemove={handleRemove}
                            />
                        ))}
                    </Stack>
                ) : (
                    <Text py={10} textAlign="center" color="gray.600">
                        <FormattedMessage
                            defaultMessage="Your cart is empty."
                            id="cart_summary.empty"
                        />
                    </Text>
                )}

                {items.length > 0 && (
                    <Flex gap={2} py={4}>
                        <Input
                            aria-label={formatMessage({
                                id: 'cart_summary.coupon.label',
                                defaultMessage: 'Coupon code'
                            })}
                            placeholder={formatMessage({
                                id: 'cart_summary.coupon.placeholder',
                                defaultMessage: 'Enter coupon code'
                            })}
                            value={coupon}
                            disabled={busy}
                            onChange={(event) => setCoupon(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') handleCoupon()
                            }}
                        />
                        <Button
                            aria-label={formatMessage({
                                id: 'cart_summary.coupon.apply_label',
                                defaultMessage: 'Apply coupon'
                            })}
                            disabled={busy || !coupon.trim()}
                            onClick={handleCoupon}
                        >
                            <FormattedMessage
                                defaultMessage="Apply"
                                id="cart_summary.coupon.apply"
                            />
                        </Button>
                    </Flex>
                )}

                {error && (
                    <Text color="red.600" role="alert" pb={4}>
                        {error}
                    </Text>
                )}
            </Box>

            {items.length > 0 && (
                <Stack spacing={3} px={5} py={5} bg="white" borderTopWidth="1px">
                    <Flex justify="space-between">
                        <Text>
                            <FormattedMessage
                                defaultMessage="Subtotal"
                                id="cart_summary.subtotal"
                            />
                        </Text>
                        <Text>
                            <FormattedNumber
                                style="currency"
                                currency={currency}
                                value={basket.productSubTotal ?? 0}
                            />
                        </Text>
                    </Flex>
                    <Flex justify="space-between">
                        <Text>
                            <FormattedMessage
                                defaultMessage="Shipping"
                                id="cart_summary.shipping"
                            />
                        </Text>
                        <Text color={basket.shippingTotal === 0 ? 'green.600' : undefined}>
                            {basket.shippingTotal === 0 ? (
                                <FormattedMessage defaultMessage="Free" id="cart_summary.free" />
                            ) : (
                                <FormattedNumber
                                    style="currency"
                                    currency={currency}
                                    value={basket.shippingTotal ?? 0}
                                />
                            )}
                        </Text>
                    </Flex>
                    <Flex justify="space-between" fontSize="xl" fontWeight="bold">
                        <Text>
                            <FormattedMessage defaultMessage="Total" id="cart_summary.total" />
                        </Text>
                        <Text>
                            <FormattedNumber
                                style="currency"
                                currency={currency}
                                value={basket.orderTotal ?? 0}
                            />
                        </Text>
                    </Flex>
                    <Button
                        as="a"
                        href={buildUrl('/checkout')}
                        target="_top"
                        colorScheme="blue"
                        size="lg"
                        width="100%"
                    >
                        <FormattedMessage
                            defaultMessage="Checkout - {total}"
                            id="cart_summary.checkout"
                            values={{
                                total: (
                                    <FormattedNumber
                                        style="currency"
                                        currency={currency}
                                        value={basket.orderTotal ?? 0}
                                    />
                                )
                            }}
                        />
                    </Button>
                </Stack>
            )}
        </Flex>
    )
}

export default ShopperAgentCartSummaryPage
