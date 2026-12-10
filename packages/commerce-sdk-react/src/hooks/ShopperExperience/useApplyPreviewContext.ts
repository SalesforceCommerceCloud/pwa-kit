/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import {useQuery as useReactQuery} from '@tanstack/react-query'
import {useAuthorizationHeader} from '../useAuthorizationHeader'
import useCommerceApi from '../useCommerceApi'
import {CLIENT_KEYS} from '../../constant'

const PREVIEW_CONTEXT_PARAM = 'previewContext'

/**
 * Hook that applies a share-preview context token via the ShopperExperience API.
 *
 * Runs client-side only. After the preview context is applied to the client's
 * SLAS session, page data queries can be invalidated and refetched to render
 * the targeted Page Designer content.
 *
 * @param previewToken - The JWT token from the `previewContext` query param, or null/undefined if not present.
 * @group ShopperExperience
 * @category Query
 */
export const useApplyPreviewContext = (previewToken: string | null | undefined) => {
    const client = useCommerceApi(CLIENT_KEYS.SHOPPER_EXPERIENCE)
    const authenticatedMethod = useAuthorizationHeader(
        async (options: {body: {token: string}; headers?: Record<string, string>}) => {
            return await client.applyPreviewContext(options)
        }
    )

    return useReactQuery(
        ['/commerce-sdk-react', PREVIEW_CONTEXT_PARAM, previewToken],
        async () => {
            await authenticatedMethod({body: {token: previewToken!}})
            return {applied: true}
        },
        {
            enabled: !!previewToken && typeof window !== 'undefined',
            staleTime: Infinity,
            refetchOnMount: false,
            retry: false,
            useErrorBoundary: false,
            meta: {
                displayName: 'useApplyPreviewContext'
            }
        }
    )
}
