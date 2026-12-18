/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React, {StrictMode} from 'react'
import PropTypes from 'prop-types'
import {act, render, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider, useQuery} from '@tanstack/react-query'
import {
    COMMERCE_CLIENT_PAGE_CONTEXT_KEY,
    buildCommerceClientSrpContext,
    getCommerceClientPageContext,
    useCommerceClientPdpContext,
    useCommerceClientSrpContext
} from '@salesforce/retail-react-app/app/hooks/use-commerce-client-page-context'
import useCommerceClientMessaging from '@salesforce/retail-react-app/app/hooks/use-commerce-client-messaging'
import {handoffToShopperAgent} from '@salesforce/retail-react-app/app/utils/shopper-agent-handoff'

const productA = {id: 'A', name: 'Product A', imageGroups: [{images: [{link: '/A.jpg'}]}]}
const productB = {id: 'B', name: 'Product B'}
const options = {enablePageContext: true, scrt2Url: 'scrt', orgId: 'org', esDeveloperName: 'agent'}
const ready = {loaded: true, error: false}
const loading = {loaded: false, error: false}

const Pdp = (props) => {
    useCommerceClientPdpContext({enabled: true, ...props})
    return null
}
const Messaging = ({status = ready, enabled = true}) => {
    useCommerceClientMessaging(status, {...options, enablePageContext: enabled})
    return null
}

Messaging.propTypes = {status: PropTypes.object, enabled: PropTypes.bool}

describe('Commerce Client PDP adapter', () => {
    let queryClient, api, inject, reset

    beforeEach(() => {
        queryClient = new QueryClient({
            defaultOptions: {queries: {retry: false}},
            logger: {log: jest.fn(), warn: jest.fn(), error: jest.fn()}
        })
        api = {set: jest.fn(), clear: jest.fn()}
        inject = jest.fn()
        reset = jest.fn()
        window.CimulateMessaging = {
            injectMessagingWidget: inject,
            eventHandlers: {pageContext: api, reset, sendMessage: jest.fn()}
        }
    })

    afterEach(() => {
        queryClient.clear()
        delete window.CimulateMessaging
        jest.restoreAllMocks()
    })

    const tree = ({
        product = productA,
        status = ready,
        showPdp = true,
        enabled = true,
        ...queryState
    } = {}) => (
        <QueryClientProvider client={queryClient}>
            <Messaging status={status} enabled={enabled} />
            {showPdp && <Pdp product={product} enabled={enabled} {...queryState} />}
        </QueryClientProvider>
    )

    test('seeds resolved context before injection, even with the widget rendered first', () => {
        render(tree())
        expect(api.set).toHaveBeenCalledWith({
            type: 'pdp',
            id: 'A',
            name: 'Product A',
            imageUrl: '/A.jpg'
        })
        expect(api.set.mock.invocationCallOrder[0]).toBeLessThan(inject.mock.invocationCallOrder[0])
        expect(inject.mock.calls[0][0].messagingConfig.enablePageContext).toBe(true)
        expect(inject.mock.calls[0][0].messagingConfig.initialPageContext).toBeUndefined()
    })

    test('late bundle loading seeds the latest product rather than the initial product', () => {
        delete window.CimulateMessaging
        const view = render(tree({status: loading}))
        view.rerender(tree({product: productB, status: loading}))
        window.CimulateMessaging = {
            injectMessagingWidget: inject,
            eventHandlers: {pageContext: api}
        }
        view.rerender(tree({product: productB}))
        expect(inject).toHaveBeenCalledTimes(1)
        expect(api.set).toHaveBeenCalledTimes(1)
        expect(api.set).toHaveBeenLastCalledWith({type: 'pdp', id: 'B', name: 'Product B'})
    })

    test('a delayed widget mount cannot restore a stale initial snapshot', () => {
        let activeContext = null
        let mount
        api.set.mockImplementation((context) => {
            activeContext = context
        })
        api.clear.mockImplementation(() => {
            activeContext = null
        })
        inject.mockImplementation(({messagingConfig}) => {
            // Matches the widget's deferred, once-at-mount initial-context behavior.
            mount = () => {
                if (messagingConfig.initialPageContext) api.set(messagingConfig.initialPageContext)
            }
        })
        const view = render(tree())
        view.rerender(tree({isPreviousData: true}))
        mount()
        expect(activeContext).toBeNull()
        view.rerender(tree({product: productB}))
        expect(activeContext.id).toBe('B')
    })

    test('an old PDP cleanup cannot clear a newer publisher', () => {
        const pages = (oldPage) => (
            <QueryClientProvider client={queryClient}>
                <Messaging />
                {oldPage && <Pdp key="old" product={productA} />}
                <Pdp key="new" product={productB} />
            </QueryClientProvider>
        )
        const view = render(pages(true))
        expect(getCommerceClientPageContext(queryClient).id).toBe('B')
        view.rerender(pages(false))
        expect(getCommerceClientPageContext(queryClient).id).toBe('B')
        expect(api.clear).not.toHaveBeenCalled()
    })

    test('bundle-first load applies the product through the public API once resolved', () => {
        const view = render(tree({product: undefined, isLoading: true}))
        view.rerender(tree())
        expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({id: 'A'}))
        expect(inject).toHaveBeenCalledTimes(1)
    })

    test('A → B clears A while previous data is rendered, then publishes B', () => {
        const view = render(tree())
        view.rerender(tree({isPreviousData: true}))
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
        expect(api.clear).toHaveBeenCalledTimes(1)
        view.rerender(tree({product: productB}))
        expect(api.set).toHaveBeenLastCalledWith({type: 'pdp', id: 'B', name: 'Product B'})
        expect(inject).toHaveBeenCalledTimes(1)
    })

    test('failure or a stale completion cannot restore a different requested product', () => {
        const view = render(tree())
        api.set.mockClear()
        view.rerender(tree({isError: true}))
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
        view.rerender(tree({isPreviousData: true}))
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
        expect(api.set).not.toHaveBeenCalled()
    })

    test('leaving PDP clears context without a reset, reinjection, or automatic message', () => {
        const view = render(tree())
        view.rerender(tree({showPdp: false}))
        expect(api.clear).toHaveBeenCalledTimes(1)
        expect(reset).not.toHaveBeenCalled()
        expect(window.CimulateMessaging.eventHandlers.sendMessage).not.toHaveBeenCalled()
        expect(inject).toHaveBeenCalledTimes(1)
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
    })

    test('leaving while the next product loads clears context restored by an inline handoff', async () => {
        let widgetContext = null
        api.set.mockImplementation((context) => {
            widgetContext = context
        })
        api.clear.mockImplementation(() => {
            widgetContext = null
        })
        window.CimulateMessaging.eventHandlers.components = {toggleWidgetOpen: jest.fn()}
        window.CimulateMessaging.eventHandlers.session = {
            sendMessage: jest.fn().mockResolvedValue(undefined)
        }
        const view = render(tree())
        view.rerender(tree({isPreviousData: true}))
        expect(widgetContext).toBeNull()
        await act(async () => {
            await handoffToShopperAgent({
                question: 'Tell me about this',
                productContext: {productId: 'A'}
            })
        })
        expect(widgetContext).toEqual({type: 'pdp', id: 'A'})
        view.rerender(tree({showPdp: false}))
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
        expect(widgetContext).toBeNull()
    })

    test('an authoritative variant selection uses the existing id field', () => {
        const view = render(tree())
        api.set.mockClear()
        view.rerender(tree({variant: {productId: 'A-black'}}))
        expect(api.set).toHaveBeenLastCalledWith({
            type: 'pdp',
            id: 'A-black',
            name: 'Product A',
            imageUrl: '/A.jpg'
        })
        view.rerender(tree({product: {...productA, id: 'A-black'}}))
        expect(api.set).toHaveBeenCalledTimes(1)
    })

    test('replayed effects and repeated identical renders do not duplicate injection or restore A', () => {
        const view = render(<StrictMode>{tree()}</StrictMode>)
        expect(inject).toHaveBeenCalledTimes(1)
        view.rerender(<StrictMode>{tree({product: productB})}</StrictMode>)
        api.set.mockClear()
        view.rerender(<StrictMode>{tree({product: {...productB}})}</StrictMode>)
        expect(api.set).not.toHaveBeenCalled()
        expect(getCommerceClientPageContext(queryClient).id).toBe('B')
    })

    test('disabled context neither seeds nor calls the public context API', () => {
        const view = render(tree({enabled: false}))
        view.rerender(tree({product: productB, enabled: false}))
        view.rerender(tree({showPdp: false, enabled: false}))
        expect(inject.mock.calls[0][0].messagingConfig).toEqual(
            expect.objectContaining({enablePageContext: false})
        )
        expect(inject.mock.calls[0][0].messagingConfig.initialPageContext).toBeUndefined()
        expect(api.set).not.toHaveBeenCalled()
        expect(api.clear).not.toHaveBeenCalled()
        expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    })

    test('disabling page context clears a previously published product', () => {
        const view = render(tree())
        view.rerender(tree({enabled: false}))
        expect(getCommerceClientPageContext(queryClient)).toBeNull()
        expect(api.clear).toHaveBeenCalledTimes(1)
    })

    test('continues chat through navigation when the context API is unavailable', () => {
        delete window.CimulateMessaging.eventHandlers.pageContext
        jest.spyOn(console, 'error').mockImplementation(() => {})
        const view = render(tree())
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('>= 1.53.0'))
        view.rerender(tree({product: productB}))
        view.rerender(tree({showPdp: false}))
        expect(inject).toHaveBeenCalledTimes(1)
        expect(inject.mock.calls[0][0].messagingConfig.enablePageContext).toBe(false)
    })

    test('SSR without browser globals neither publishes context nor injects the widget', () => {
        const originalWindow = global.window
        delete global.window
        try {
            jest.isolateModules(() => {
                /* eslint-disable @typescript-eslint/no-var-requires */
                const ReactSSR = require('react')
                const {renderToString} = require('react-dom/server.node')
                const {
                    QueryClient: Client,
                    QueryClientProvider: Provider
                } = require('@tanstack/react-query')
                const {
                    useCommerceClientPdpContext: usePdp
                } = require('@salesforce/retail-react-app/app/hooks/use-commerce-client-page-context')
                const {
                    default: useMessaging
                } = require('@salesforce/retail-react-app/app/hooks/use-commerce-client-messaging')
                /* eslint-enable @typescript-eslint/no-var-requires */
                const client = new Client()
                const ServerPage = () => {
                    usePdp({enabled: true, product: productA})
                    useMessaging(ready, options)
                    return null
                }
                const page = ReactSSR.createElement(
                    Provider,
                    {client},
                    ReactSSR.createElement(ServerPage)
                )
                expect(renderToString(page)).toBe('')
                expect(renderToString(page)).toBe('')
                expect(client.getQueryCache().getAll()).toHaveLength(0)
            })
        } finally {
            global.window = originalWindow
        }
        expect(inject).not.toHaveBeenCalled()
        expect(api.set).not.toHaveBeenCalled()
    })

    test('React Query ignores an old request completing after navigation', async () => {
        const resolve = {}
        const Loader = ({id}) => {
            const state = useQuery(
                ['test-product', id],
                () =>
                    new Promise((done) => {
                        resolve[id] = done
                    }),
                {keepPreviousData: true}
            )
            return <Pdp product={state.data} {...state} />
        }
        Loader.propTypes = {id: PropTypes.string}
        const renderRoute = (id) => (
            <QueryClientProvider client={queryClient}>
                <Messaging />
                <Loader id={id} />
            </QueryClientProvider>
        )
        const view = render(renderRoute('A'))
        view.rerender(renderRoute('B'))
        await act(async () => {
            resolve.B(productB)
        })
        await waitFor(() =>
            expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({id: 'B'}))
        )
        api.set.mockClear()
        await act(async () => {
            resolve.A(productA)
        })
        expect(api.set).not.toHaveBeenCalled()
        expect(getCommerceClientPageContext(queryClient).id).toBe('B')
    })
})

describe('SRP context normalization', () => {
    test('query-only and zero-result searches are valid', () => {
        expect(buildCommerceClientSrpContext(' shoes ', {hits: [], total: 0})).toEqual({
            type: 'srp',
            query: 'shoes',
            products: []
        })
    })
    test('captures the ordered grid, including ID-only rows and verified promotional prices', () => {
        const hits = [
            {
                productId: 'b',
                productName: 'Boot',
                price: 40,
                productPromotions: [{promotionalPrice: 25}]
            },
            {productId: 'a'},
            {productId: 'c', productName: 'Set', hitType: 'set', price: 10}
        ]
        expect(
            buildCommerceClientSrpContext(
                'boots',
                {
                    hits,
                    total: 93,
                    selectedSortingOption: 'price-low-to-high'
                },
                {currency: 'USD'}
            )
        ).toEqual({
            type: 'srp',
            query: 'boots',
            sortRuleId: 'price-low-to-high',
            currencyCode: 'USD',
            products: [{id: 'b', name: 'Boot', price: 25}, {id: 'a'}, {id: 'c', name: 'Set'}]
        })
    })
    test('caps queryless browse and marks omitted rows', () => {
        const hits = Array.from({length: 51}, (_, i) => ({productId: String(i)}))
        const result = buildCommerceClientSrpContext(
            null,
            {hits},
            {category: {id: 'shoes', name: 'Shoes'}}
        )
        expect(result).toEqual({
            type: 'plp',
            category: {id: 'shoes', name: 'Shoes'},
            productsPartial: true,
            products: hits.slice(0, 50).map(({productId}) => ({id: productId}))
        })
    })
    test('a search within a category stays a search', () => {
        expect(
            buildCommerceClientSrpContext('boots', {}, {category: {id: 'shoes', name: 'Shoes'}})
        ).toEqual({type: 'srp', query: 'boots', category: {id: 'shoes', name: 'Shoes'}})
    })
    test('uses raw SCAPI IDs and values, excluding category and inventory controls', () => {
        expect(
            buildCommerceClientSrpContext('shoes', {
                selectedRefinements: {
                    c_refinementColor: ['Black', 'Purple'],
                    c_size: '006',
                    cgid: 'womens',
                    htype: 'master',
                    ilids: 'store'
                }
            })
        ).toEqual({
            type: 'srp',
            query: 'shoes',
            refinements: [
                {name: 'c_refinementColor', values: ['Black', 'Purple']},
                {name: 'c_size', values: ['006']}
            ]
        })
    })
    test.each([
        ['(0..100)', {minPrice: 0, maxPrice: 100}],
        ['(50..)', {minPrice: 50}],
        ['(..99.5)', {maxPrice: 99.5}]
    ])('parses selected price %s', (price, bounds) => {
        expect(buildCommerceClientSrpContext('shoes', {selectedRefinements: {price}})).toEqual({
            type: 'srp',
            query: 'shoes',
            ...bounds
        })
    })
    test.each(['(..)', '(100..50)', '$50 - $100', '(a..100)', '(NaN..100)', ['(0..100)']])(
        'rejects invalid price %s',
        (price) => {
            expect(
                buildCommerceClientSrpContext('shoes', {selectedRefinements: {price}})
            ).toBeNull()
        }
    )
    test.each(['', '   ', undefined])('rejects empty query %s', (query) => {
        expect(buildCommerceClientSrpContext(query, {})).toBeNull()
    })
})

describe('SRP shared context lifecycle', () => {
    let client, api, inject
    const Srp = (props) => {
        useCommerceClientSrpContext({enabled: true, ...props})
        return null
    }
    beforeEach(() => {
        client = new QueryClient({defaultOptions: {queries: {retry: false}}})
        api = {set: jest.fn(), clear: jest.fn()}
        inject = jest.fn()
        window.CimulateMessaging = {
            injectMessagingWidget: inject,
            eventHandlers: {pageContext: api}
        }
    })
    afterEach(() => {
        client.clear()
        delete window.CimulateMessaging
    })
    const tree = (props = {}, status = ready, page = 'srp') => (
        <QueryClientProvider client={client}>
            <Messaging status={status} />
            {page === 'srp' && <Srp query="shoes" result={{}} isSuccess {...props} />}
            {page === 'pdp' && <Pdp product={productA} />}
        </QueryClientProvider>
    )
    test('seeds initial SRP and retains context during same-request refetch', () => {
        const view = render(tree())
        expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'shoes'})
        view.rerender(tree({isFetching: true}))
        expect(api.set).toHaveBeenCalledTimes(1)
        expect(inject).toHaveBeenCalledTimes(1)
    })
    test('only publishes listing context when enabled and clears it on opt-out', () => {
        const view = render(tree({enabled: false}))
        expect(client.getQueryCache().getAll()).toHaveLength(0)
        expect(api.set).not.toHaveBeenCalled()
        view.rerender(tree())
        expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'shoes'})
        view.rerender(tree({enabled: false}))
        expect(getCommerceClientPageContext(client)).toBeNull()
    })
    test('clears previous query/filter data and publishes only resolved selections', () => {
        const view = render(tree())
        view.rerender(tree({query: 'boots', isPreviousData: true}))
        expect(getCommerceClientPageContext(client)).toBeNull()
        view.rerender(
            tree({
                query: 'boots',
                result: {selectedRefinements: {c_refinementColor: 'Black', price: '(0..50)'}}
            })
        )
        expect(api.set).toHaveBeenLastCalledWith({
            type: 'srp',
            query: 'boots',
            refinements: [{name: 'c_refinementColor', values: ['Black']}],
            minPrice: 0,
            maxPrice: 50
        })
        view.rerender(tree({query: 'boots'}))
        expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'boots'})
    })
    test.each([
        {isSuccess: false},
        {isError: true},
        {requestedCategoryId: 'coats', category: {id: 'boots', name: 'Boots'}},
        {query: ' '}
    ])('clears unsupported or unresolved state %j', (props) => {
        const view = render(tree())
        view.rerender(tree(props))
        expect(getCommerceClientPageContext(client)).toBeNull()
    })
    test('publishes queryless category context when the matching category resolves', () => {
        const browse = {query: null, requestedCategoryId: 'coats'}
        const view = render(tree(browse))
        expect(getCommerceClientPageContext(client)).toBeNull()
        const clearsBefore = api.clear.mock.calls.length
        view.rerender(tree({...browse, category: {id: 'coats', name: 'Coats'}, result: {hits: []}}))
        expect(api.set).toHaveBeenLastCalledWith({
            type: 'plp',
            category: {id: 'coats', name: 'Coats'},
            products: []
        })
        // A bundle that accepts plp keeps the context.
        expect(api.clear).toHaveBeenCalledTimes(clearsBefore)
    })
    describe('when the widget rejects a page context', () => {
        const browse = {
            query: null,
            requestedCategoryId: 'coats',
            category: {id: 'coats', name: 'Coats'},
            result: {hits: []}
        }
        let consoleError
        beforeEach(() => {
            consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
            // Bundles before 1.68.0 validate in set() and don't know the plp type.
            api.set.mockImplementation((context) => {
                if (context.type === 'plp') {
                    throw new Error('Unsupported page context type: plp')
                }
            })
        })
        afterEach(() => consoleError.mockRestore())

        test('browsing to a category keeps the page up and clears the previous context', () => {
            const view = render(tree())
            expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'shoes'})

            expect(() => view.rerender(tree(browse))).not.toThrow()
            expect(api.set).toHaveBeenCalledTimes(2)
            expect(api.clear).toHaveBeenCalledTimes(1)
            expect(consoleError).toHaveBeenCalledWith(
                'Commerce Client rejected plp page context (category context needs cc_cdnVersion >= 1.68.0)',
                expect.any(Error)
            )

            // The rejected context isn't retried when the effect re-runs, or when
            // the cache listener (the path that crashed) fires again for it.
            view.rerender(tree({...browse, isFetching: true}))
            act(() => client.setQueryData(COMMERCE_CLIENT_PAGE_CONTEXT_KEY, (data) => ({...data})))
            expect(api.set).toHaveBeenCalledTimes(2)
            expect(api.clear).toHaveBeenCalledTimes(1)

            view.rerender(tree({query: 'boots'}))
            expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'boots'})
        })

        test('loading a category page still mounts the widget, with no context', () => {
            let view
            expect(() => {
                view = render(tree(browse))
            }).not.toThrow()
            expect(api.set).toHaveBeenCalledTimes(1)
            expect(api.clear).toHaveBeenCalledTimes(1)
            expect(inject).toHaveBeenCalledTimes(1)
            expect(inject.mock.calls[0][0].messagingConfig.enablePageContext).toBe(true)

            // A later search still reaches the widget.
            view.rerender(tree({query: 'boots'}))
            expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'boots'})
        })

        test('a rejected search context is logged and cleared too', () => {
            const view = render(tree())
            api.set.mockImplementation(() => {
                throw new Error('Search results page context must include a query')
            })
            expect(() => view.rerender(tree({query: 'boots'}))).not.toThrow()
            expect(api.clear).toHaveBeenCalledTimes(1)
            expect(consoleError).toHaveBeenCalledWith(
                'Commerce Client rejected srp page context',
                expect.any(Error)
            )
        })
    })
    test('late widget receives the latest resolved search', () => {
        const view = render(tree({}, loading))
        view.rerender(tree({query: 'boots'}, loading))
        view.rerender(tree({query: 'boots'}))
        expect(api.set).toHaveBeenLastCalledWith({type: 'srp', query: 'boots'})
        expect(inject).toHaveBeenCalledTimes(1)
    })
    test('PDP and SRP replace each other, and leaving clears without reinjection', () => {
        const view = render(tree())
        view.rerender(tree({}, ready, 'pdp'))
        expect(getCommerceClientPageContext(client).type).toBe('pdp')
        view.rerender(tree())
        expect(getCommerceClientPageContext(client).type).toBe('srp')
        view.rerender(tree({}, ready, 'none'))
        expect(getCommerceClientPageContext(client)).toBeNull()
        expect(inject).toHaveBeenCalledTimes(1)
    })
    test('an old filter request completing later cannot restore stale selections', async () => {
        const pending = {}
        const Search = ({filter}) => {
            const state = useQuery(
                ['srp-test', filter],
                () =>
                    new Promise((resolve) => {
                        pending[filter] = resolve
                    }),
                {keepPreviousData: true}
            )
            return (
                <Srp
                    query="shoes"
                    result={state.data}
                    isSuccess={state.isSuccess}
                    isPreviousData={state.isPreviousData}
                    isError={state.isError}
                />
            )
        }
        Search.propTypes = {filter: PropTypes.string}
        const route = (filter) => (
            <QueryClientProvider client={client}>
                <Messaging />
                <Search filter={filter} />
            </QueryClientProvider>
        )
        const view = render(route('Black'))
        view.rerender(route('Blue'))
        await act(async () => {
            pending.Blue({selectedRefinements: {c_refinementColor: 'Blue'}})
        })
        await waitFor(() =>
            expect(getCommerceClientPageContext(client)?.refinements?.[0].values).toEqual(['Blue'])
        )
        await act(async () => {
            pending.Black({selectedRefinements: {c_refinementColor: 'Black'}})
        })
        expect(getCommerceClientPageContext(client).refinements[0].values).toEqual(['Blue'])
    })
})
