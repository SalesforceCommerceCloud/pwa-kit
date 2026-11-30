# Shopper Agent direct cart events demo

## Purpose

This branch packages the PWA Kit changes used to validate Cimulate's direct cart event contract and an optional storefront-owned cart iframe. It is intended for review, demos, and follow-up design work rather than direct inclusion in a production release.

Branch: `feature/shopper-agent-direct-cart-events-demo`

## Cherry-pick commits

The commits are deliberately separated so the local development support remains optional.

```bash
git fetch origin feature/shopper-agent-direct-cart-events-demo

# Direct cart events, custom cart iframe, tests, and session pre-chat context.
git cherry-pick 026dbea86

# Optional: permit an HTTPS Commerce Client bundle served from localhost in development.
git cherry-pick b5f2c0928
```

The first commit is sufficient when testing with an already hosted Commerce Client bundle. The second commit is needed only when loading `messaging.umd.js` from local HTTPS development infrastructure.

## Direct cart event flow

Cimulate dispatches a `cimulate:cart-action` `CustomEvent` on the storefront window. The event detail includes the requested action and a `respond` callback.

```text
Cimulate cart UI
    -> cimulate:cart-action
    -> PWA Kit event adapter
    -> SCAPI basket operation
    -> map SCAPI basket to Cimulate CartDetails
    -> detail.respond({ok, cart, error?})
    -> Cimulate updates its cart UI
```

Supported actions:

- `get`: refetches customer baskets from SCAPI and returns the active basket.
- `quantity`: updates a product-line quantity.
- `remove`: removes a product line.
- `coupon`: applies a coupon and reports an application failure without losing the latest basket.

The adapter is implemented in:

- `app/hooks/use-commerce-client-cart-actions.js`
- `app/hooks/use-commerce-client-cart-actions.test.js`

The adapter returns the complete cart after every action, including checkout and express-payment URLs. This keeps Cimulate independent of SCAPI credentials and storefront-specific basket APIs.

## Commerce Client configuration

Two optional settings are added:

```javascript
commerceAgent: {
    // Existing Commerce Client settings...
    cc_cartTransport: 'direct',
    cc_storefrontCartPageUrl: '/Shopper-Agent-Cart-Summary'
}
```

`cc_cartTransport` controls who performs cart mutations:

- `agent` is the default and preserves the existing agent-mediated behavior.
- `direct` enables `cimulate:cart-action` and delegates cart operations to PWA Kit.

`cc_storefrontCartPageUrl` controls the cart presentation:

- Empty or omitted: Cimulate renders its built-in React cart.
- `/Shopper-Agent-Cart-Summary`: Cimulate embeds the PWA-owned cart page in its cart tab.

The settings are forwarded through `messagingConfig` in `use-commerce-client-messaging.js`.

## Storefront-owned cart iframe

The demo page is available at:

```text
/Shopper-Agent-Cart-Summary
```

It demonstrates a customer-owned UI for:

- Product lines and variants
- Quantity changes
- Item removal
- Coupon application
- Subtotal, shipping, and total
- Checkout navigation

The route uses the minimal Shopper Agent embedded-app shell so the normal storefront header, footer, and Shopper Agent widget do not recursively render inside the iframe.

After a successful mutation, the iframe posts the complete mapped cart to its same-origin parent:

```javascript
window.parent.postMessage(
    {
        type: 'cimulate:cart-updated',
        cart
    },
    window.location.origin
)
```

The host validates the origin and forwards the cart to:

```javascript
window.CimulateMessaging.eventHandlers.cart.update(cart)
```

This keeps Cimulate's basket badge and cart projections synchronized without an Agentforce round trip.

## Session linking used by the demo

The Commerce Client `onCimulateWidgetReady` handshake supplies hidden storefront context before a new conversation is created:

- `SiteId`
- `OrganizationId`
- `UsId`
- `Locale`
- `Language`
- `Currency`
- `DomainUrl`
- `IsCartMgmtSupported`

This supplements the existing auth-link/token-bridge flow so Agentforce and the storefront resolve the same shopper basket. A new conversation is required for pre-chat fields to take effect; refreshing a page that resumes an existing conversation is not sufficient.

## Local Cimulate bundle

The optional second commit permits a loopback Commerce Client script only when `NODE_ENV=development`. Non-loopback scripts must continue to use HTTPS and an approved Cimulate or Salesforce internal domain.

Example local setting:

```javascript
commerceClientScriptSourceUrl: 'https://localhost:4173/messaging.umd.js'
```

The added `start:https` script expects a local PEM file at the repository root. Keep certificates, private keys, `.env` files, SLAS secrets, client-specific identifiers, and org-specific `local.js` values out of Git.

## Test modes

### Cimulate-owned cart UI

```javascript
cc_cartTransport: 'direct'
// Leave cc_storefrontCartPageUrl empty or omit it.
```

### PWA Kit-owned cart iframe

```javascript
cc_cartTransport: 'direct',
cc_storefrontCartPageUrl: '/Shopper-Agent-Cart-Summary'
```

Fully reload the storefront after switching modes so `injectMessagingWidget()` receives the new configuration.

## Verification

The isolated branch was verified with:

- ESLint on the changed source files
- `git diff --check`
- 306 tests across eight focused suites

The focused suites cover the event adapter, Commerce Client injection, Shopper Agent integration, iframe messaging, route matching, route registration, local script security, and Shopper Agent utilities.

## Deliberately excluded

The branch does not contain:

- `.env` files or SLAS client secrets
- Org-specific `config/local.js` values
- Local certificates or private keys
- Salesforce Payments provider experiments
- Express-payment session start/end and button-pinning experiments
- Documentation drafts unrelated to direct cart events

