/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {useState, useCallback} from 'react'
import {useUsid, useShopperContextsMutation} from '@salesforce/commerce-sdk-react'
import {useQueryClient} from '@tanstack/react-query'
import useMultiSite from '@salesforce/retail-react-app/app/hooks/use-multi-site'
import {serializeClearPreviewCookie} from '@salesforce/pwa-kit-runtime/ssr/server/share-preview'
import logger from '@salesforce/retail-react-app/app/utils/logger-instance'

/**
 * Hook that handles exiting share-preview mode.
 * Calls deleteShopperContext, clears the preview cookie, and invalidates all queries.
 */
const useExitSharePreview = () => {
    const {site} = useMultiSite()
    const {getUsidWhenReady} = useUsid()
    const queryClient = useQueryClient()
    const deleteShopperContext = useShopperContextsMutation('deleteShopperContext')
    const [hasExited, setHasExited] = useState(false)

    const exitPreview = useCallback(async () => {
        try {
            const usid = await getUsidWhenReady()
            await deleteShopperContext.mutateAsync({
                parameters: {usid, siteId: site.id}
            })
            document.cookie = serializeClearPreviewCookie()
            logger.info('SharePreview: exited successfully')
        } catch (error) {
            logger.warn('SharePreview: exit failed', error)
            return
        }

        await queryClient.invalidateQueries()
        setHasExited(true)
    }, [getUsidWhenReady, site.id, deleteShopperContext, queryClient])

    return {
        exitPreview,
        isExiting: deleteShopperContext.isLoading,
        hasExited
    }
}

export default useExitSharePreview
