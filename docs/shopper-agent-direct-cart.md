# Shopper Agent direct cart on PWA Kit

The Commerce Client provider supports the cart-action contract released in widget
**1.58.1**. The default is `cc_cartTransport: 'agent'`. In `direct` mode only cart
buttons use Commerce API; typed requests continue through the agent.

Add these fields to the existing `app.commerceAgent` configuration:

```json
{
    "cc_cdnVersion": "1.58.1",
    "cc_cartTransport": "direct",
    "cc_storefrontCartPageUrl": ""
}
```

Keep the existing provider, enabled flag, and SCRT2/Embedded Service settings.
When using `COMMERCE_AGENT_SETTINGS`, include the complete configuration: that
environment variable replaces the object. Reload existing tabs after changing
transport or widget configuration. Invalid transport values resolve to `agent`.

## Cart actions and synchronization

The widget dispatches `cimulate:cart-action` with `detail.respond`. The adapter
responds once with `{ok: true, cart}` or `{ok: false, error}`.

| Action | Fields | PWA Kit Commerce API client method |
| --- | --- | --- |
| View Cart (`get`) | none | `getCustomerBaskets`, then `getBasket` |
| Add (`add`) | selected variant `productId`, positive integer `quantity` | `addItemToBasket` |
| Quantity (`quantity`) | `itemId`, `productId`, positive integer `quantity` | `updateItemInBasket` |
| Remove (`remove`) | `itemId`, `productId` | `removeItemFromBasket` |
| Coupon (`coupon`) | nonblank `code` | `addCouponToBasket` |

Reads select the current shopper's non-temporary basket. View Cart never creates
one. Direct cart requests wait for authentication and use the session cookie when
HttpOnly session cookies are enabled in the browser. Add creates a basket if
needed, in the current currency. After each write, the adapter reads the current
basket from Commerce API, which validates inventory, pricing and basket rules.
When available, catalog data supplies variant labels and images. Payable amounts
come from the basket.

Commerce API can retain a recognized coupon without discounting the basket.
The adapter reports an applied coupon only when the live basket contains a new
coupon item with status `applied` or `adhoc`. An ineligible or already-present
code returns a message and leaves the field available for another attempt. The
shared basket still reflects any coupon Commerce API retained.

The widget shows item discounts in the merchandise prices and associates coupon
codes with their discounted lines. It displays order coupons, automatic order
promotions and shipping discounts separately. The total and the tax mode come
from Commerce API.

The adapter updates the same customer-basket cache used by `useCurrentBasket`,
the cart page and header count, then publishes through
`CimulateMessaging.eventHandlers.cart.update`. Storefront basket-cache changes,
confirmed agent `cimulate:cart-update` events, and
`commerceclient:cart-changed` signals trigger fresh reads. Event payloads are
never treated as the current basket. The widget retains ownership of historical
conversation cart snapshots.

The adapter processes cart actions in order. Each has eight seconds from dispatch,
including time spent in the queue and waiting for authentication. The adapter
checks the deadline before each basket change. If it expires before sending a
change, the shopper can retry immediately. The adapter sends each write once.
If the write response is lost or the next basket read fails, editing pauses.
After the original request settles, the shopper can open **View Cart** to
refresh the basket and resume editing. Browser timeouts cannot cancel a change
already sent to the server. Check the basket before repeating an add. Changes to
the shopper, site, locale or currency clear the widget's current basket and
invalidate old reads and queued actions.

## Optional merchant-owned cart iframe

`cc_storefrontCartPageUrl` accepts a root-relative path or HTTPS URL and defaults
to empty. It is forwarded only in direct mode. The widget owns precedence:
**Cart override → configured iframe → built-in cart**.

Supply an embeddable page with appropriate framing headers and storefront CSP;
the integration does not create a merchant cart route. Avoid embedding another
Shopper Agent instance. A same-origin embedded page can notify the parent after
its basket mutation succeeds:

```js
window.parent.dispatchEvent(
    new window.parent.CustomEvent('commerceclient:cart-changed')
)
```

Cross-origin cart pages require their own validated message bridge and shopper
session setup. This implementation does not accept cross-origin cart messages.

## Checkout

The built-in direct cart links to standard storefront checkout. Apple Pay and
Google Pay in Shopper Agent are merchant-provider integrations using the
[existing PWA Kit provider framework](https://developer.salesforce.com/docs/commerce/commerce-api/guide/express-checkout.html).

## SFRA parity and validation checklist

Based on [SFRA PR #135](https://github.com/SalesforceCommerceCloud/plugin_commerce_client/pull/135),
[widget PR #16859](https://github.com/cimulate-ai/cimulate/pull/16859), and the
[PWA Kit express checkout guide](https://developer.salesforce.com/docs/commerce/commerce-api/guide/express-checkout.html).

- [x] Agent default; direct View Cart/add/quantity/remove/coupon button contract.
- [x] Selected variant and quantity; typed chat stays with the agent.
- [x] Authoritative reads, storefront/widget synchronization and header cart state.
- [x] Shopper-change invalidation and View Cart recovery after uncertain writes.
- [x] Optional iframe configuration and same-origin cart-changed signal.
- [x] Standard storefront checkout link.
- [x] Local storefront and live sandbox agent validation with the companion widget build.
- [ ] Update the `cc_cdnVersion` example when the companion widget build is published.
- [ ] Wallet parity is deferred to merchant payment providers.
- [ ] Direct-add summary persistence after refresh is deferred.
- [ ] Merchant cart iframe/Cart override and merchant-specific product flows.

Local browser validation used the `messaging.umd.js` build from
[Cimulate PR #16989](https://github.com/cimulate-ai/cimulate/pull/16989), commit
`390ac47234fce97869f1b64105e6165b16e66fa6` (package version **1.63.1**).
It was served locally through `commerceClientScriptSourceUrl` in the test
environment. The published `cc_cdnVersion` example remains on **1.58.1** until the
companion build is available on the CDN.

With a live sandbox basket, selecting the yellow tie and adding two made one
basket add request and displayed one compact summary totaling **$59.98**.
View Cart showed the selected variant and quantity. Checkout opened storefront
checkout. A typed add request ran through the agent.

With a Commerce API basket fixture in the browser, a recognized coupon returned
HTTP 200 without a discount. The widget showed an error, kept the code
editable, and accepted a replacement immediately. Resubmitting the applied code
with different casing showed the duplicate-code message. The shirt showed
**$55.00** crossed out, **$44.00** as the discounted price, and the coupon code.
The **$50.00** order discount appeared once. With **$9.99** shipping and
**$13.20** tax, the widget and storefront both totaled **$277.19**.

Automated tests use baskets and API responses from fixtures. They cover
direct cart actions, retained ineligible coupons and immediate retries, duplicate
codes, item and order discount mapping, two-way sync, shopper changes, and
uncertain writes. Product sets, configurable bundles, option selection and
bonus-product selection use storefront-specific UI, as in SFRA.
