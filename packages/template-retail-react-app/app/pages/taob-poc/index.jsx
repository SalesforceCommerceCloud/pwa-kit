/*
 * Copyright (c) 2026, Salesforce, Inc.
 * All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 * For full license text, see the LICENSE file in the repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react'
import PropTypes from 'prop-types'
import {Helmet} from 'react-helmet'
import {useConfig} from '@salesforce/commerce-sdk-react'
import {AuthContext} from '@salesforce/commerce-sdk-react/provider'
import sdkPackage from '@salesforce/commerce-sdk-react/package.json'
import useTrustedAgent, {
    TRUSTED_AGENT_POPUP_CHANNEL,
    TRUSTED_AGENT_POPUP_MESSAGE_TYPE
} from '@salesforce/commerce-sdk-react/hooks/useTrustedAgent'
import {createPocAuth} from '@salesforce/retail-react-app/app/pages/taob-poc/harness'
import {
    Box,
    Button,
    Heading,
    Stack,
    Text
} from '@salesforce/retail-react-app/app/components/shared/ui'

const LoginButton = ({ready, onStart, onFinish}) => {
    const {login} = useTrustedAgent()
    const [busy, setBusy] = useState(false)
    return (
        <Button
            data-testid="taob-run"
            isLoading={busy}
            isDisabled={!ready}
            onClick={async () => {
                setBusy(true)
                onStart()
                try {
                    await login('guest')
                    onFinish('Token exchange completed')
                } catch (error) {
                    onFinish(error?.message || String(error))
                } finally {
                    setBusy(false)
                }
            }}
        >
            Open Account Manager login
        </Button>
    )
}

LoginButton.propTypes = {
    ready: PropTypes.bool,
    onStart: PropTypes.func,
    onFinish: PropTypes.func
}

const TaobPoc = () => {
    const {clientId, organizationId, shortCode, siteId, proxy, redirectURI} = useConfig()
    const [ready, setReady] = useState(false)
    const [status, setStatus] = useState('Ready')
    const [events, setEvents] = useState([])
    const record = useCallback((event) => setEvents((previous) => [...previous, event]), [])
    const auth = useMemo(
        () =>
            createPocAuth({
                config: {clientId, organizationId, shortCode, siteId, proxy, redirectURI},
                record
            }),
        [clientId, organizationId, shortCode, siteId, proxy, redirectURI, record]
    )

    useEffect(() => {
        let lastState
        const observe = (message) => {
            if (
                message?.type !== TRUSTED_AGENT_POPUP_MESSAGE_TYPE ||
                !message.state ||
                message.state === lastState
            )
                return
            lastState = message.state
            record({phase: 'callback', returnedState: message.state})
        }
        const listener = (event) => {
            if (event.origin === window.location.origin) observe(event.data)
        }
        window.addEventListener('message', listener)
        const channel =
            typeof BroadcastChannel !== 'undefined'
                ? new BroadcastChannel(TRUSTED_AGENT_POPUP_CHANNEL)
                : null
        if (channel) channel.onmessage = (event) => observe(event.data)
        setReady(true)
        return () => {
            window.removeEventListener('message', listener)
            channel?.close()
        }
    }, [record])

    const expectedState = events.find((event) => event.phase === 'authorize')?.expectedState
    const returnedState = events.find((event) => event.phase === 'callback')?.returnedState
    const tokenCalls = events.filter((event) => event.phase === 'token-step').length

    return (
        <Stack spacing={5} maxW="1000px" mx="auto" data-testid="taob-poc">
            <Helmet>
                <title>W-25314784: live guest TAOB reproduction</title>
                <meta name="robots" content="noindex" />
            </Helmet>
            <Heading>Guest TAOB: latest SDK reproduction</Heading>
            <Text>
                SDK under test: local commerce-sdk-react{' '}
                <strong data-testid="taob-sdk-version">{sdkPackage.version}</strong> built from
                packages/commerce-sdk-react. This is a live public-client PKCE flow for a guest
                shopper. Complete Account Manager sign-in and MFA in the popup.
            </Text>
            <Text>
                Expected failure: SLAS returns taob.gst.* instead of the SDK client state. The
                unmodified SDK rejects the callback before requesting a token.
            </Text>
            <AuthContext.Provider value={auth}>
                <LoginButton
                    ready={ready}
                    onStart={() => {
                        setEvents([])
                        setStatus('Waiting for popup callback')
                    }}
                    onFinish={setStatus}
                />
            </AuthContext.Provider>
            <Box borderWidth="1px" p={4}>
                <Text fontWeight="bold" data-testid="taob-status">
                    {status}
                </Text>
                <Text>
                    Token step calls: <span data-testid="taob-token-calls">{tokenCalls}</span>
                </Text>
                <Text>
                    State equality:{' '}
                    <span data-testid="taob-state-equality">
                        {expectedState && returnedState
                            ? String(expectedState === returnedState)
                            : 'not received'}
                    </span>
                </Text>
            </Box>
            <Box
                as="pre"
                data-testid="taob-diagnostics"
                p={4}
                bg="gray.100"
                whiteSpace="pre-wrap"
                overflowWrap="anywhere"
                fontSize="sm"
            >
                {JSON.stringify(
                    {sdk: sdkPackage.version, expectedState, returnedState, tokenCalls},
                    null,
                    2
                )}
            </Box>
            <Text fontSize="sm">
                Target: {organizationId} / {siteId}. Callback: {redirectURI}. Authorization codes,
                PKCE verifiers, credentials, and tokens are not displayed.
            </Text>
        </Stack>
    )
}

TaobPoc.getTemplateName = () => 'taob-poc'
export default TaobPoc
