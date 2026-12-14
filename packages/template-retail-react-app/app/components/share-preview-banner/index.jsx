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

const SharePreviewBanner = () => {
    const intl = useIntl()
    const {exitPreview, isExiting, hasExited} = useExitSharePreview()

    if (hasExited) return null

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
                            {intl.formatMessage({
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
                        id: 'share_preview_banner.exiting',
                        defaultMessage: 'Exiting...'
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
                        id: 'share_preview_banner.exit_button',
                        defaultMessage: 'Exit preview'
                    })}
                </Button>
            </Flex>
        </Alert>
    )
}

export default SharePreviewBanner
