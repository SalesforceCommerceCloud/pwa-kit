/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import React from 'react'
import {useIntl} from 'react-intl'
import {
    Alert,
    AlertIcon,
    Box,
    Button,
    Flex,
    Text
} from '@salesforce/retail-react-app/app/components/shared/ui'
import useExitSharePreview from '@salesforce/retail-react-app/app/hooks/use-exit-share-preview'
import {getPreviewExpiry} from '@salesforce/pwa-kit-runtime/ssr/server/share-preview'

function pluralize(value, unit) {
    return value === 1 ? `1 ${unit}` : `${value} ${unit}s`
}

export function formatTimeRemaining(expiry) {
    const seconds = Math.max(0, expiry - Math.floor(Date.now() / 1000))
    const totalMinutes = Math.floor(seconds / 60)
    const totalHours = Math.floor(totalMinutes / 60)
    const days = Math.floor(totalHours / 24)
    const remainingHours = totalHours % 24
    const remainingMinutes = totalMinutes % 60

    if (days >= 1) {
        const parts = [pluralize(days, 'day')]
        if (remainingHours > 0) parts.push(pluralize(remainingHours, 'hour'))
        return parts.join(', ')
    }
    if (totalHours >= 1) {
        const parts = [pluralize(totalHours, 'hour')]
        if (remainingMinutes > 0) parts.push(pluralize(remainingMinutes, 'minute'))
        return parts.join(', ')
    }
    if (totalMinutes >= 1) return pluralize(totalMinutes, 'minute')
    return 'less than a minute'
}

const SharePreviewBanner = () => {
    const intl = useIntl()
    const {exitPreview, isExiting, hasExited} = useExitSharePreview()

    if (hasExited) return null

    const expiry =
        typeof document !== 'undefined' ? getPreviewExpiry(document.cookie) : undefined
    const expiryText = expiry ? formatTimeRemaining(expiry) : undefined

    return (
        <Alert status="info" data-testid="share-preview-banner">
            <Flex
                width="full"
                maxWidth="container.xxxl"
                marginX="auto"
                paddingX={{base: 4, lg: 8}}
                alignItems="center"
                justifyContent="space-between"
                gap={4}
            >
                <Flex alignItems="center" gap={2} minWidth={0}>
                    <AlertIcon color="blue.500" />
                    <Box>
                        <Text as="span" fontSize="sm" fontWeight="bold" color="blue.700">
                            {expiryText
                                ? intl.formatMessage(
                                      {
                                          id: 'share_preview_banner.title_with_expiry',
                                          defaultMessage:
                                              'You are viewing a custom preview which expires in {timeRemaining}.'
                                      },
                                      {timeRemaining: expiryText}
                                  )
                                : intl.formatMessage({
                                      id: 'share_preview_banner.title',
                                      defaultMessage: 'You are viewing a custom preview.'
                                  })}
                        </Text>{' '}
                        <Text as="span" fontSize="sm" color="blue.600">
                            {intl.formatMessage({
                                id: 'share_preview_banner.description',
                                defaultMessage: 'Exiting resets your preview settings.'
                            })}
                        </Text>
                    </Box>
                </Flex>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={exitPreview}
                    isLoading={isExiting}
                    loadingText={intl.formatMessage({
                        id: 'share_preview_banner.resetting',
                        defaultMessage: 'Resetting...'
                    })}
                    flexShrink={0}
                    whiteSpace="nowrap"
                    backgroundColor="white"
                    borderColor="blue.500"
                    color="blue.700"
                    borderRadius="full"
                    _hover={{backgroundColor: 'blue.50'}}
                >
                    {intl.formatMessage({
                        id: 'share_preview_banner.reset_button',
                        defaultMessage: 'Reset context'
                    })}
                </Button>
            </Flex>
        </Alert>
    )
}

export default SharePreviewBanner
