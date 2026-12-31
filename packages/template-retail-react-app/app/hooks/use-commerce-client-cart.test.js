/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React from 'react'
import {act, renderHook, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import useCommerceClientCart from '@salesforce/retail-react-app/app/hooks/use-commerce-client-cart'

const mockBasket = (quantity = 1) => ({
    basketId: 'basket',
    currency: 'USD',
    productSubTotal: 10 * quantity,
    orderTotal: 10 * quantity,
    productItems: [{itemId: 'line', productId: 'variant', quantity}]
})
let mockCustomerId = 'shopper-a'
let mockHttpOnly = false
const mockGetTokenWhenReady = jest.fn()
const mockRefetchCustomerBaskets = jest.fn()
const mockCustomerKey = (customerId) => [
    '/commerce-sdk-react',
    '/organizations/',
    'org',
    '/customers/',
    customerId,
    '/baskets',
    {siteId: 'site'}
]
const mockApi = {
    shopperCustomers: {getCustomerBaskets: jest.fn()},
    shopperProducts: {getProducts: jest.fn()},
    shopperBasketsV2: {
        getBasket: jest.fn(),
        addItemToBasket: jest.fn(),
        updateItemInBasket: jest.fn(),
        removeItemFromBasket: jest.fn(),
        addCouponToBasket: jest.fn(),
        createBasket: jest.fn()
    }
}
const mockBuildUrl = (path) => '/en-US' + path
jest.mock('@salesforce/commerce-sdk-react', () => ({
    useCommerceApi: () => mockApi,
    useAccessToken: () => ({getTokenWhenReady: mockGetTokenWhenReady}),
    useConfig: () => ({enableHttpOnlySessionCookies: mockHttpOnly}),
    useCustomerId: () => mockCustomerId,
    useCustomerType: () => ({customerType: 'guest'}),
    useUsid: () => ({usid: mockCustomerId}),
    useCustomerBaskets: ({parameters: {customerId}}) =>
        jest.requireActual('@tanstack/react-query').useQuery({
            queryKey: mockCustomerKey(customerId),
            queryFn: mockRefetchCustomerBaskets,
            enabled: false,
            initialData: {baskets: [mockBasket()], total: 1}
        })
}))
jest.mock('@salesforce/retail-react-app/app/hooks/use-currency', () => ({
    useCurrency: () => ({currency: 'USD'})
}))
jest.mock('@salesforce/retail-react-app/app/hooks/use-multi-site', () => ({
    __esModule: true,
    default: () => ({site: {id: 'site'}, locale: {id: 'en-US'}, buildUrl: mockBuildUrl})
}))
let queryClient
let update
const setup = (initialProps = {transport: 'direct', ready: true}) =>
    renderHook((props) => useCommerceClientCart(props), {
        initialProps,
        wrapper: ({children}) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        )
    })
const action = (request) =>
    new Promise((resolve) => {
        act(() =>
            window.dispatchEvent(
                new CustomEvent('cimulate:cart-action', {detail: {...request, respond: resolve}})
            )
        )
    })
beforeEach(() => {
    jest.clearAllMocks()
    mockHttpOnly = false
    mockGetTokenWhenReady.mockReset().mockResolvedValue('token')
    mockApi.shopperProducts.getProducts.mockResolvedValue({data: []})
    mockCustomerId = 'shopper-a'
    mockApi.shopperCustomers.getCustomerBaskets.mockResolvedValue({baskets: [mockBasket()]})
    mockApi.shopperBasketsV2.getBasket.mockResolvedValue(mockBasket())
    mockApi.shopperBasketsV2.addItemToBasket.mockResolvedValue(mockBasket(3))
    queryClient = new QueryClient({defaultOptions: {queries: {retry: false}}})
    update = jest.fn()
    window.CimulateMessaging = {eventHandlers: {cart: {update}}}
})
afterEach(() => {
    queryClient.clear()
    delete window.CimulateMessaging
})

it('direct add updates the cache and returns the cart through the action response', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    update.mockClear()
    mockApi.shopperBasketsV2.getBasket.mockResolvedValue(mockBasket(3))
    let response
    await act(async () => {
        response = await action({action: 'add', productId: 'variant', quantity: 3})
    })
    expect(response).toMatchObject({ok: true, cart: {items: [{quantity: 3}]}})
    expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledTimes(1)
    expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledWith({
        parameters: {basketId: 'basket'},
        headers: {Authorization: 'Bearer token'},
        body: [{productId: 'variant', quantity: 3}]
    })
    expect(
        queryClient.getQueryData(mockCustomerKey(mockCustomerId)).baskets[0].productItems[0]
            .quantity
    ).toBe(3)
    expect(update).not.toHaveBeenCalled()
})

it('returns a confirmed add and View Cart while new product images and variations are still loading', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    update.mockClear()
    let finishCatalog
    mockApi.shopperProducts.getProducts.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishCatalog = resolve
            })
    )
    const updated = mockBasket()
    updated.productItems.push({itemId: 'new-line', productId: 'new-variant', quantity: 1})
    mockApi.shopperBasketsV2.addItemToBasket.mockImplementationOnce(async () => {
        mockApi.shopperBasketsV2.getBasket.mockResolvedValue(updated)
        return updated
    })
    jest.useFakeTimers()
    try {
        const added = action({action: 'add', productId: 'new-variant', quantity: 1})
        await act(async () => {
            await jest.advanceTimersByTimeAsync(8100)
        })
        const response = await added
        expect(response).toMatchObject({
            ok: true,
            cart: {items: [{quantity: 1}, {productId: 'new-variant', imageUrl: ''}]}
        })
        expect(queryClient.getQueryData(mockCustomerKey(mockCustomerId)).baskets[0]).toEqual(
            updated
        )
        expect(await action({action: 'get'})).toMatchObject({
            ok: true,
            cart: {items: response.cart.items}
        })
        expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledTimes(1)
        expect(update).not.toHaveBeenCalled()
        finishCatalog({
            data: [
                {
                    id: 'new-variant',
                    imageGroups: [{viewType: 'small', images: [{link: '/new.jpg'}]}]
                }
            ]
        })
        await act(async () => {
            await jest.advanceTimersByTimeAsync(5)
        })
        expect(update).toHaveBeenCalledTimes(1)
        expect(update.mock.calls[0][0].items[1].imageUrl).toBe('/new.jpg')
    } finally {
        jest.useRealTimers()
    }
})

it('keeps a late product lookup from superseding a quantity edit', async () => {
    let finishCatalog, finishWrite
    mockApi.shopperProducts.getProducts.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishCatalog = resolve
            })
    )
    mockApi.shopperBasketsV2.updateItemInBasket.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishWrite = resolve
            })
    )
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    update.mockClear()
    const edit = action({action: 'quantity', productId: 'variant', itemId: 'line', quantity: 3})
    await waitFor(() => expect(finishWrite).toBeDefined())
    finishCatalog({
        data: [{id: 'variant', imageGroups: [{viewType: 'small', images: [{link: '/tie.jpg'}]}]}]
    })
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    mockApi.shopperBasketsV2.getBasket.mockResolvedValue(mockBasket(3))
    await act(async () => {
        finishWrite(mockBasket(3))
        expect(await edit).toMatchObject({
            ok: true,
            cart: {items: [{quantity: 3, imageUrl: '/tie.jpg'}]}
        })
    })
    // Let any scheduled cosmetic push run before checking the widget event stream.
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(update).not.toHaveBeenCalled()
})

it('waits for auth and uses the session cookie for customer, basket, catalog and mutation requests', async () => {
    mockHttpOnly = true
    let ready
    mockGetTokenWhenReady.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                ready = resolve
            })
    )
    setup()
    await waitFor(() => expect(ready).toBeDefined())
    expect(mockApi.shopperCustomers.getCustomerBaskets).not.toHaveBeenCalled()
    ready('token')
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    await act(async () =>
        expect(await action({action: 'add', productId: 'variant', quantity: 1})).toMatchObject({
            ok: true
        })
    )
    for (const method of [
        mockApi.shopperCustomers.getCustomerBaskets,
        mockApi.shopperBasketsV2.getBasket,
        mockApi.shopperProducts.getProducts,
        mockApi.shopperBasketsV2.addItemToBasket
    ]) {
        expect(method).toHaveBeenCalledWith(expect.objectContaining({headers: {}}))
    }
})

it.each(['write authentication', 'basket creation'])(
    'does not add an item after %s outlasts the action',
    async (stage) => {
        setup()
        await waitFor(() =>
            expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
        )
        let release
        const wait = () =>
            new Promise((resolve) => {
                release = resolve
            })
        if (stage === 'basket creation') {
            mockApi.shopperCustomers.getCustomerBaskets.mockResolvedValueOnce({baskets: []})
            mockApi.shopperBasketsV2.createBasket.mockImplementationOnce(wait)
        } else {
            mockGetTokenWhenReady.mockResolvedValueOnce('token').mockImplementationOnce(wait)
        }
        jest.useFakeTimers()
        try {
            const add = {action: 'add', productId: 'variant', quantity: 1}
            const pending = action(add)
            await jest.advanceTimersByTimeAsync(0)
            expect(release).toBeDefined()
            await jest.advanceTimersByTimeAsync(8001)
            const response = await pending
            expect(response.ok).toBe(false)
            release(stage === 'basket creation' ? {basketId: 'created'} : 'token')
            await jest.advanceTimersByTimeAsync(0)
            expect(mockApi.shopperBasketsV2.addItemToBasket).not.toHaveBeenCalled()
            await act(async () =>
                expect(await action(add)).toMatchObject({ok: stage === 'write authentication'})
            )
            await act(async () => expect(await action({action: 'get'})).toMatchObject({ok: true}))
            await act(async () => expect(await action(add)).toMatchObject({ok: true}))
            expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledTimes(
                stage === 'write authentication' ? 2 : 1
            )
        } finally {
            jest.useRealTimers()
        }
    }
)

it('storefront cache updates, confirmed agent events and same-origin iframe signals trigger fresh reads', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    mockApi.shopperBasketsV2.getBasket.mockResolvedValue(mockBasket(4))
    act(() => queryClient.setQueryData(mockCustomerKey(mockCustomerId), {baskets: [mockBasket(2)]}))
    await waitFor(() =>
        expect(update).toHaveBeenLastCalledWith(
            expect.objectContaining({items: [expect.objectContaining({quantity: 4})]})
        )
    )
    for (const event of ['cimulate:cart-update', 'commerceclient:cart-changed']) {
        update.mockClear()
        act(() => window.dispatchEvent(new CustomEvent(event, {detail: {basket: mockBasket(99)}})))
        await waitFor(() =>
            expect(update).toHaveBeenCalledWith(
                expect.objectContaining({items: [expect.objectContaining({quantity: 4})]})
            )
        )
    }
})

it('responds to get, quantity and removal actions without a competing cart push', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    update.mockClear()
    await act(async () =>
        expect(await action({action: 'get'})).toMatchObject({ok: true, cart: {id: 'basket'}})
    )
    expect(update).not.toHaveBeenCalled()
    for (const [request, method, body] of [
        [
            {action: 'quantity', productId: 'variant', itemId: 'line', quantity: 2},
            'updateItemInBasket',
            {quantity: 2}
        ],
        [
            {action: 'remove', productId: 'variant', itemId: 'line'},
            'removeItemFromBasket',
            undefined
        ]
    ]) {
        await act(async () =>
            expect(await action(request)).toMatchObject({ok: true, cart: {id: 'basket'}})
        )
        expect(update).not.toHaveBeenCalled()
        expect(mockApi.shopperBasketsV2[method]).toHaveBeenCalledWith({
            parameters: {basketId: 'basket', ...(request.itemId ? {itemId: 'line'} : {})},
            headers: {Authorization: 'Bearer token'},
            ...(body ? {body} : {})
        })
    }
})

it('keeps a retained coupon in the shared basket and accepts an edited code immediately', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    update.mockClear()
    const parkedCoupon = {
        code: 'shoes',
        couponItemId: 'shoes-coupon',
        statusCode: 'no_applicable_promotion',
        valid: true
    }
    const appliedCoupon = {code: 'save', couponItemId: 'save-coupon', statusCode: 'applied'}
    const retained = {...mockBasket(), couponItems: [parkedCoupon]}
    const discounted = {...mockBasket(), orderTotal: 8, couponItems: [parkedCoupon, appliedCoupon]}
    mockApi.shopperBasketsV2.addCouponToBasket
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(discounted)
    mockApi.shopperBasketsV2.getBasket
        .mockResolvedValueOnce(mockBasket())
        .mockResolvedValueOnce(retained)
        .mockResolvedValueOnce(retained)
        .mockResolvedValue(discounted)

    await act(async () =>
        expect(await action({action: 'coupon', code: ' SHOES '})).toEqual({
            ok: false,
            cart: expect.objectContaining({coupons: [expect.objectContaining({code: 'shoes'})]}),
            error: expect.stringContaining('does not apply to your current basket')
        })
    )
    expect(queryClient.getQueryData(mockCustomerKey(mockCustomerId)).baskets).toEqual([retained])

    await act(async () =>
        expect(await action({action: 'coupon', code: ' SAVE '})).toMatchObject({
            ok: true,
            cart: {total: 8, couponsApplied: [{code: 'save'}]}
        })
    )
    expect(queryClient.getQueryData(mockCustomerKey(mockCustomerId)).baskets).toEqual([discounted])
    await act(async () =>
        expect(await action({action: 'coupon', code: 'sAvE'})).toEqual({
            ok: false,
            cart: expect.objectContaining({total: 8}),
            error: expect.stringContaining('already applied')
        })
    )
    expect(mockApi.shopperBasketsV2.addCouponToBasket).toHaveBeenCalledTimes(2)
    expect(mockApi.shopperBasketsV2.addCouponToBasket).toHaveBeenLastCalledWith({
        parameters: {basketId: 'basket'},
        headers: {Authorization: 'Bearer token'},
        body: {code: 'SAVE'}
    })
    expect(update).not.toHaveBeenCalled()
})

it('does not publish an old shopper response into the new cache', async () => {
    const {rerender} = setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    let release
    mockApi.shopperBasketsV2.getBasket.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                release = resolve
            })
    )
    const pending = action({action: 'get'})
    await waitFor(() => expect(release).toBeDefined())
    mockCustomerId = 'shopper-b'
    mockApi.shopperBasketsV2.getBasket.mockResolvedValue(mockBasket(7))
    rerender({transport: 'direct', ready: true})
    await act(async () => {
        release(mockBasket(99))
        await pending
    })
    await waitFor(() =>
        expect(update).toHaveBeenLastCalledWith(
            expect.objectContaining({items: [expect.objectContaining({quantity: 7})]})
        )
    )
    expect(
        queryClient.getQueryData(mockCustomerKey('shopper-b')).baskets[0].productItems[0].quantity
    ).toBe(7)
    expect(update).not.toHaveBeenCalledWith(
        expect.objectContaining({items: [expect.objectContaining({quantity: 99})]})
    )
})

it('uncertain writes are not retried and only View Cart can recover editing', async () => {
    setup()
    await waitFor(() =>
        expect(update).toHaveBeenCalledWith(expect.objectContaining({id: 'basket'}))
    )
    mockApi.shopperBasketsV2.addItemToBasket.mockRejectedValueOnce(new Error('lost response'))
    await act(async () =>
        expect(await action({action: 'add', productId: 'variant', quantity: 1})).toMatchObject({
            ok: false
        })
    )
    act(() => window.dispatchEvent(new CustomEvent('commerceclient:cart-changed')))
    await act(async () =>
        expect(await action({action: 'add', productId: 'variant', quantity: 1})).toMatchObject({
            ok: false
        })
    )
    expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledTimes(1)
    await act(async () => expect(await action({action: 'get'})).toMatchObject({ok: true}))
    await act(async () =>
        expect(await action({action: 'add', productId: 'variant', quantity: 1})).toMatchObject({
            ok: true
        })
    )
    expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledTimes(2)
})

it('refreshes the storefront basket on agent cart updates only while the widget is ready', async () => {
    const props = {transport: 'agent', ready: true}
    const {rerender, unmount} = setup({...props, ready: false})
    const notify = () => act(() => window.dispatchEvent(new CustomEvent('cimulate:cart-update')))
    notify()
    expect(mockRefetchCustomerBaskets).not.toHaveBeenCalled()

    rerender(props)
    const updated = {baskets: [mockBasket(3)], total: 1}
    mockRefetchCustomerBaskets.mockResolvedValue(updated)
    notify()
    await waitFor(() =>
        expect(queryClient.getQueryData(mockCustomerKey('shopper-a'))).toEqual(updated)
    )
    expect(mockRefetchCustomerBaskets).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()

    const respond = jest.fn()
    act(() =>
        window.dispatchEvent(
            new CustomEvent('cimulate:cart-action', {
                detail: {action: 'add', productId: 'variant', quantity: 1, respond}
            })
        )
    )
    expect(mockApi.shopperBasketsV2.addItemToBasket).not.toHaveBeenCalled()
    expect(mockApi.shopperCustomers.getCustomerBaskets).not.toHaveBeenCalled()
    expect(respond).not.toHaveBeenCalled()
    unmount()
    notify()
    expect(mockRefetchCustomerBaskets).toHaveBeenCalledTimes(1)
})

it('creates a basket in the active currency only when adding to an empty cart', async () => {
    mockApi.shopperCustomers.getCustomerBaskets
        .mockResolvedValueOnce({baskets: []})
        .mockResolvedValueOnce({baskets: []})
        .mockResolvedValueOnce({baskets: [mockBasket()]})
    mockApi.shopperBasketsV2.createBasket.mockResolvedValue({basketId: 'new-basket'})
    setup()
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({items: []})))
    mockApi.shopperCustomers.getCustomerBaskets
        .mockResolvedValueOnce({baskets: []})
        .mockResolvedValue({baskets: [mockBasket()]})
    await act(async () =>
        expect(await action({action: 'add', productId: 'variant', quantity: 1})).toMatchObject({
            ok: true
        })
    )
    expect(mockApi.shopperBasketsV2.createBasket).toHaveBeenCalledWith({
        body: {currency: 'USD'},
        headers: {Authorization: 'Bearer token'}
    })
    expect(mockApi.shopperBasketsV2.addItemToBasket).toHaveBeenCalledWith(
        expect.objectContaining({parameters: {basketId: 'new-basket'}})
    )
})
