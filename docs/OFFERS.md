# Loris Offers Module

This document explains the Offers module in full. It covers what each feature does, how to use it from the admin, what customers see on the website, what cashiers see on the POS, and how the code fits together.

- **Part A** is for whoever runs the shop: creating and managing offers, and what happens on each side when you do.
- **Part B** is for developers: data model, pricing rules, file map, Firestore reads and writes, and known limitations.

---

## Contents

**Part A: Using offers**
1. [What an offer is](#1-what-an-offer-is)
2. [The three offer types](#2-the-three-offer-types)
3. [Offer status](#3-offer-status)
4. [The admin Offers page](#4-the-admin-offers-page)
5. [Creating and editing an offer](#5-creating-and-editing-an-offer)
6. [The homepage banner](#6-the-homepage-banner)
7. [What customers see (website)](#7-what-customers-see-website)
8. [What cashiers see (POS)](#8-what-cashiers-see-pos)
9. [How offers combine and which one wins](#9-how-offers-combine-and-which-one-wins)
10. [Stock and offers](#10-stock-and-offers)
11. [Quick reference: where each change shows up](#11-quick-reference-where-each-change-shows-up)

**Part B: Technical reference**

12. [Data model](#12-data-model)
13. [Firestore rules](#13-firestore-rules)
14. [Architecture and file map](#14-architecture-and-file-map)
15. [The pricing module](#15-the-pricing-module)
16. [Loading and caching offers](#16-loading-and-caching-offers)
17. [Website cart and checkout internals](#17-website-cart-and-checkout-internals)
18. [POS sale internals](#18-pos-sale-internals)
19. [Sale and order records](#19-sale-and-order-records)
20. [Firestore reads and writes](#20-firestore-reads-and-writes)
21. [Tests](#21-tests)
22. [Known limitations and open decisions](#22-known-limitations-and-open-decisions)

---

# Part A: Using offers

## 1. What an offer is

An offer is a promotion stored in the Firestore `offers` collection. Each offer has:

- a **name** shown to customers (for example "November Black Sale"),
- a **type**: price cut, bundle, or buy-X-get-Y-free,
- **targets**: specific products, or whole categories,
- **dates**: when it starts and when it ends,
- a **paused** switch, and a **show in banner** switch.

One shared pricing module calculates every offer price. Product cards, the product page, the website cart, WhatsApp order messages, the POS and POS receipts all use it, so the same cart gives the same price everywhere.

### Sizes

Each product has **one price and one stock count**. Its sizes (for example "50ml 100ml") are labels only. So:

- an offer gives the same price to every size of a product,
- stock is reduced per product, not per size.

## 2. The three offer types

### 2.1 Price cut

Lowers the price of each unit. There are three ways to set it:

| Mode | Admin label | Example | Allowed when |
|---|---|---|---|
| `percent_off` | Take off a percentage (%) | 20 → KSh 2,000 becomes KSh 1,600 | 1–99% |
| `amount_off` | Take off a fixed amount (KES) | 300 → KSh 2,000 becomes KSh 1,700 | Below the cheapest targeted price |
| `new_price` | Set a new price (one product only) | 1,200 → KSh 2,000 becomes KSh 1,200 | Exactly **one** product targeted; must be below its current price |

Results are rounded to whole shillings. A price can never go below KSh 0 or above the regular price.

**Customer-facing tag:** "-20%" for percentage cuts and "SALE" for the other two modes.

### 2.2 Bundle

"N items for a fixed total price", for example **4 for KES 3,000**.

- The N items can be **any mix** of the offer's products, and the same product can repeat.
- Items are grouped into sets of N, **highest-priced first**. Each full set costs the bundle price, and leftover items cost their regular price.
- If a set would cost *less* at regular prices than the bundle price, that set stays at regular prices, so the customer is never charged more.
- The bundle price is spread across the lines in a set in whole shillings, and any remainder goes to the last line. Line totals always add up exactly to the total.

**Saving** = the regular prices of the N items minus the bundle price.

### 2.3 Buy X, get Y free

"Pay for X, get Y extra free", for example **Buy 2, get 1 free**.

- **Quantity means units paid for.** For every full set of X paid units, Y free units are added at KSh 0. Paying for 5 under "buy 2 get 1" gives 2 free units.
- **Where the free item comes from:**
  - **The same product** (`same_product`): the free units are more of the same perfume and are added automatically.
  - **Any product in this offer** (`any_in_offer`): the customer or cashier chooses the free item(s) from the offer's in-stock products.

**Customer-facing description:** "Buy 2, get 1 free" (same product) or "Buy 2, pick 1 free" (any product in offer).

## 3. Offer status

Status is **worked out from the clock every time it's shown**. It's never stored, and no scheduled job runs.

| Status | Meaning | Applies on website and POS? |
|---|---|---|
| **Scheduled** | Start time is in the future | No |
| **Active** | Started, not ended, not paused | **Yes** |
| **Paused** | Paused switch is on and the offer hasn't ended | No |
| **Expired** | End time has passed (this wins over Paused) | No |

When an offer starts or ends, the website updates **without a reload**: prices, cards, the banner and the cart all switch over at that moment.

## 4. The admin Offers page

Open **Admin → Offers** (tag icon in the sidebar). The page shows just the "Offers" header and a **Create offer** button above the list.

### 4.1 The list

The list loads with **one** Firestore query, newest first. Columns:

| Column | Shows |
|---|---|
| Name | Offer name |
| Type | Type, plus a short deal summary ("2 for KES 3,000") |
| Applies to | Product names (first two, then "+N more") or category names |
| Status | Coloured badge: Active (green), Scheduled (blue), Paused (amber), Expired (grey) |
| Ends | End date and time |
| Show in banner | On/off switch |
| Actions | Edit, Pause/Resume, Duplicate, Delete |

Statuses refresh every 30 seconds while the page is open.

### 4.2 Actions

| Action | What it does | Effect on website / POS |
|---|---|---|
| **Edit** | Opens the form with the offer's values | Changes apply once saved (see [§16](#16-loading-and-caching-offers) for timing) |
| **Pause / Resume** | Turns the paused switch on or off. Hidden for expired offers | Paused offers stop applying everywhere, immediately on the next price calculation |
| **Duplicate** | Opens the form pre-filled as **"Copy of …"**, starting now, with the banner off. If the original has expired, the end defaults to 1 week from now. Nothing is saved until you click Create | A new, separate offer |
| **Delete** | Asks for confirmation, then deletes the offer | Disappears from the website and POS. **Past POS sales keep their own copy** of the offer details |
| **Show in banner switch** | Puts this offer in the homepage banner, **replacing** any other banner offer (see [§6](#6-the-homepage-banner)) | Homepage banner changes |

Success and error messages appear at the top of the page.

## 5. Creating and editing an offer

### 5.1 Form fields

| Field | Notes |
|---|---|
| **Offer name** | Required, up to 40 characters, with a counter. Shown on the banner, cards and receipts |
| **Type of offer** | Price cut / Bundle / Buy X, get Y free. Switching type keeps what you typed for each type |
| **Which products?** | **Pick products**: search by name or category, tick products, remove them with the × on each chip. Shows up to 50 results (search to narrow down) and marks out-of-stock items. **Whole categories**: tick categories, with a product count for each |
| **Type-specific fields** | Price cut: method plus value. Bundle: "Items in the bundle" (2 or more) and "Price for all N items together". Buy-get-free: "Customer pays for", "And gets this many free", "The free item is" (same product / any product in this offer) |
| **Starts** | Date and time, defaulting to now. A future start makes the offer **Scheduled** |
| **Ends** | Presets **1 week**, **2 weeks** or **1 month** (counted from the start), or **Pick a date** for a calendar date and time. The chosen end date is shown under the options |
| **Show in the homepage banner** | When ticked, shows the **Banner look** editor (see [§6.3](#63-banner-look-editor)) and a note naming any offer it will replace in the banner |

**Category matching** ignores capital letters and a trailing "s". "Auto Perfumes", "auto perfume" and "Auto Perfume" all count as the same category.

### 5.2 Live preview

A **Preview** section under the form shows the deal and its effect on a sample product, and updates as you type. If several products are targeted, a dropdown lets you change the sample.

| Type | Preview shows |
|---|---|
| Price cut | `Amber: KES 2,000 → KES 1,600 (every size)`, then "Customer saves KES 400 (-20%)" |
| Bundle | `4 × Amber: KES 8,000 → KES 3,000`, plus "Customers can mix any 4 of the N eligible products" |
| Buy-get-free (same product) | "Pay for 2 × Amber (KES 4,000), take 3 home", then "Customer saves KES 2,000" |
| Buy-get-free (any in offer) | Paid amount, how many in-stock products the free item can come from, and "Free item worth up to KES X" |

It also shows how many products the offer covers. A red "No saving on this product" appears if the sample wouldn't save anything.

### 5.3 Validation

**Errors block saving.** Fields are highlighted after you click Save.

| Rule | Message |
|---|---|
| Name missing | "Give the offer a name." |
| Name over 40 characters | "Keep the name to 40 characters or fewer." |
| No targets | "Choose at least one product." / "Choose at least one category." |
| New price with more than one product, or with categories | "A new price can only be set when exactly one product is targeted." |
| Value not a whole number above 0 | "Enter a whole number above 0." |
| Percentage of 100 or more | "Percentage must be between 1 and 99." |
| New price not below the current price | "New price must be below the current price (KES X)." |
| Amount off too large | "Amount off must be below the cheapest targeted price (KES X)." |
| Bundle under 2 items | "A bundle needs at least 2 items." |
| Bundle price never saves | "Bundle price must be below KES X (N × the highest targeted price) or it never saves anything." |
| Buy or free quantity invalid | "Enter a whole number above 0." |
| End missing, in the past, or before the start | "Choose when the offer ends." / "The end must be in the future." / "The end must be after the start." |

The end time is checked again at the moment you click Save, in case the form sat open past it.

**Warnings are shown but saving is allowed:**

- **Overlap:** another active or scheduled offer already covers some of the same products. *"'X' (active) also covers Amber, Breeze… Customers get whichever offer saves them more."*
- **Bundle mixes:** some combinations cost less at regular price than the bundle price. Those carts simply don't get the bundle.

## 6. The homepage banner

### 6.1 Only one banner offer

Only **one** offer can be selected for the banner at a time. Selecting another offer **automatically switches the previous one off**, so you never need to turn it off by hand. This happens when you:

- create an offer with "Show in the homepage banner" ticked,
- edit an offer and tick it,
- turn on the **Show in banner** switch in the list.

In each case, one Firestore transaction switches the banner off on every other offer (changing nothing else on them), switches it on for this offer, and records the selection time (`bannerSelectedAt`). The list updates immediately, and the message says what was replaced, e.g. *"'B' is now in the banner, replacing 'A'."* Previous offers are **not** paused or deleted; only their banner switch changes.

### 6.2 What appears on the homepage

The banner sits **above the existing image carousel**. It shows:

- the offer name,
- a short deal summary ("4 FOR KES 3,000"),
- a **live countdown** ("Ends in 2d 04h 12m 09s"),
- a **Shop the offer** button that links to the offer's page (`/offers/<id>`).

| Situation | Result |
|---|---|
| The selected offer is active | Banner shows |
| The selected offer is paused, scheduled, expired or deleted | **No banner**. Another offer is not shown in its place |
| No offer is selected | No banner. The carousel is unchanged |
| The countdown reaches zero | The banner disappears without a reload |

If two offers are ever switched on at once (two saves at the same instant, or data from before this rule existed), the **most recently selected** wins, then the one **ending soonest**, then the **newest**.

### 6.3 Banner look editor

When "Show in the homepage banner" is ticked in the form, a **Banner look** section appears with a **live preview** of the real banner. The preview updates instantly as you change:

| Control | Options | Default |
|---|---|---|
| Background | Colour picker | `#1A1A1A` (charcoal) |
| Text | Colour picker | `#F5EFE0` (cream) |
| Accent | Colour picker, used for the deal line, button and effects | `#BA9C60` (muted gold) |
| Alignment | Left / Center / Right | Center |
| Effect | None, **Shimmer** (soft light sweep), **Gold glow** (slow inner glow), **Moving gradient** (slow colour drift) | Shimmer |

**Reset look** restores the defaults. The look is saved on the offer, so each offer can have its own. Visitors who have "reduce motion" turned on in their device settings see the banner without animation.

The countdown in the admin preview doesn't tick; it updates when you change something.

## 7. What customers see (website)

### 7.1 Product cards (all grids and category pages)

| Offer on the product | Card shows |
|---|---|
| Price cut | Old price **struck through in red**, new price in bold, and a small dark tag: "-20%" or "SALE" |
| Bundle | Regular price plus an outlined tag such as "4 for KES 3,000" |
| Buy-get-free | Regular price plus a tag such as "Buy 2, get 1 free" or "Buy 2, pick 1 free" |
| None | Unchanged |

**Best seller badge:** best-seller products show a gold-gradient pill (★ BEST SELLER, dark uppercase text) in the top-left corner of the image. Sale tags sit in the price row, so the two never overlap. On small phones the pill shrinks but keeps its text.

### 7.2 Product page

- The price uses the same struck-through style as the cards.
- If the product's best offer is a **bundle** or **buy-get-free** offer (and the product is in stock), an **offer box** appears under the price. It shows the offer name, a plain-language deal (for example "Buy 4 for KES 3,000, save KES 5,000" or "Buy 2, choose 1 free scent"), and a button:
  - **Build your bundle** (bundles),
  - **Choose your free item** (any-in-offer free items),
  - **Claim offer** (same-product free items).
- The button opens the **offer modal** (see [§7.4](#74-offer-modal)) with this product already selected.
- The normal **Add to Cart** still adds just the paid item. For "pick your free" offers, the cart then asks the customer to choose the free item (see [§7.6](#76-cart-and-checkout)).

### 7.3 Homepage "Special Offers" section

This section appears below the category tiles under the heading *"Treat yourself" / "Special Offers"*. It shows **every active offer of every type together in one grid**, newest first. No type takes priority and there is no limit.

| Offer type | Shown as |
|---|---|
| Price cut | The normal **product card** for each in-stock product it covers (each product appears once, even if two price cuts cover it) |
| Bundle | **Bundle card** (stacked showcase) |
| Buy-get-free | **Gift card** (gift reveal) |

Rules:

- Paused, scheduled and expired offers are not shown.
- Offers whose products are all out of stock are not shown.
- The banner switch has **no effect** here. An offer doesn't need to be in the banner to appear in this grid, and changing the banner never changes the grid.
- If nothing qualifies, the whole section is hidden.
- A **View more** button goes to the **Special Offers page** (`/offers`), which shows the same grid in the category-page layout (title card, breadcrumb "Home > Offers", footer).

On phones, product cards sit two per row and offer cards span the full width.

#### Bundle card: stacked showcase

- Dark charcoal-to-bronze card with a subtle gold border that glows on hover. It lifts slightly on hover, with no heavy animation.
- **2–4 overlapping product photos**, fanned with slight rotations.
- Labels: **EXCLUSIVE BUNDLE**, and **N PRODUCTS**.
- The bundle price in large gold text, the regular total struck through in red, and a gold **SAVE KES X** pill.
- **Which products are shown:**
  - If the offer names **exactly N products** (N up to 4), those products are shown, with their names joined by "+".
  - Otherwise, up to three in-stock sample products are shown with a **MIX & MATCH** chip, a "+ more" marker, the text "Mix and match any N of M eligible scents", and the regular price marked "e.g.". The pictured products are clearly examples, not the only choices.

#### Gift card: gift reveal

- Dark card with a large label: **BUY X + GET Y FREE**.
- **Left side ("You pay"):** the paid perfume shown X times (up to 3 images, then "×X").
- A gold **+**.
- **Right side:** a gold-outlined, softly glowing panel with a diagonal **FREE** ribbon:
  - **Same product:** the same perfume, marked FREE ("×Y" if more than one).
  - **Any product in offer:** a dashed panel reading **PICK YOUR FREE SCENT**, with a small fan of in-stock sample thumbnails. No specific free product is implied.
- A saving pill: "1 free · worth KES X" (same product) or "Gift worth up to KES X" (any in offer, using the priciest eligible product).

Clicking either card, or pressing Enter or Space on it, opens the offer modal.

### 7.4 Offer modal

The modal reuses the existing product-modal styling. It closes with **Escape**, the **×** button, or a click outside, and returns keyboard focus to where it was. At the top: the offer label, name and deal, and at the bottom a link to **See every product in this offer**.

**Bundle modal**

- An explanation: *"Choose any 4 scents from the 3 below — mix them or repeat a favourite. Every 4 you add cost KES 3,000 together."* For a fixed bundle: *"This bundle is these N scents together for KES X."*
- A list of the eligible **in-stock** products with photo, name, description (two lines), regular price and "In stock". Stock numbers are never shown to customers.
- **Fixed bundle:** a **Number of bundles** control (limited by stock).
- **Mix and match:** a quantity control for each product (limited by stock).
- A summary box showing the regular price (struck through), **You pay**, and **You save KES X**.
- The **Add to cart** button only works for complete sets (4, 8, …). Otherwise it reads *"Add 1 more to complete the bundle."*

**Buy-get-free modal**

1. **Choose the scent you pay for** (only if the offer covers more than one product).
2. **Paid units** control. Below the "buy" quantity it shows *"Add N more to unlock the free gift."*
3. **Same product:** a FREE row appears automatically with the free count. The paid quantity is limited so that paid plus free units fit in stock.
4. **Any product in offer:** **Pick your free scent**. Thumbnails of eligible in-stock products, each showing its price struck through and "FREE". Click a thumbnail to pick it (FREE badge); click again to remove it. A counter shows "1/1 chosen". Products without enough stock can't be picked.
5. The summary, then **Add offer to cart**. For any-in-offer offers, this is disabled until **every** free item is picked (*"Pick your free scent first"*).

After adding: *"Added to your cart. Offer prices are applied at checkout."* with **View cart** and **Continue shopping** buttons.

### 7.5 Offer pages

| URL | Shows |
|---|---|
| `/offers` | Every active offer (the Special Offers grid) in the category-page layout. Shows "Loading offers…" first, and "No offers running right now. Check back soon." if there are none |
| `/offers/<id>` | One offer's products in the full category-page layout: the offer name as the title, the deal as a gold subtitle, breadcrumb, **Filter** drawer (price slider and categories), product count, grid and footer. The banner button links here |
| `/offers/<id>` for an ended, paused or deleted offer | "This offer has ended", with a link back to the shop |

The product page's Back button returns to these pages, just as it does for category pages.

### 7.6 Cart and checkout

All amounts come from the shared pricing module.

- **Each line** shows the regular unit price struck through when an offer applies, the offer name, the line total, and "You save KSh X".
- **Bundles** are priced together across the qualifying lines.
- **Free items** appear as separate lines with a gold **FREE** badge and a gold left edge, priced at **KSh 0**:
  - *Same product:* added automatically under the paid line ("Included free with your Amber · Offer name"). It has no Remove button and follows the paid quantity.
  - *Any in offer:* the customer's chosen item, which they can remove.
- **Removing the bought item removes its free item.** Picked free items also disappear if the offer ends or their entitlement drops.
- **Earned but not yet chosen:** if the cart qualifies for a free pick that hasn't been chosen (for example the customer used the normal Add to Cart), a box at the top asks *"You've earned 1 free scent with X. Pick it:"* with the same thumbnails. Customers may ignore it.
- **Order summary:** Subtotal (regular), Offer savings (−KSh X) and Total. Without offers it shows only the Total, as before.
- **Stock check before ordering** counts **free units too**. If short: *"Sorry, we don't have enough Amber for this order (free items included)."*

**WhatsApp order message** (checkout and the per-product WhatsApp button):

```
1) Amber x2 - KSh 3200 (was KSh 4000, November Sale)
2) Cedar x1 - FREE (Buy 2, get 1 free)

*Order Summary*
Subtotal: KSh 4999
Offer savings: -KSh 1799
Total: KSh 3200
```

Orders without offers produce exactly the same message as before.

**Standard (website) orders** save the offer-adjusted total plus a per-item record of the offer (see [§19](#19-sale-and-order-records)).

## 8. What cashiers see (POS)

Admin → **Sales / POS**.

### 8.1 Building a sale

- **Offers load when the POS opens.**
- **Prices update as items are added:**
  - **Price cuts:** the line shows the regular total struck through in red and the new total.
  - **Bundles** are priced together automatically once a set is complete.
  - **Same-product free units** appear automatically as a gold **FREE** line ("added automatically").
  - Under each line: the offer name and "saves KSh X".
- **Any-in-offer free items:** when the sale earns one, a **"Offer name: pick 1 free item"** panel appears in the cart with thumbnails of eligible in-stock products. The cashier clicks one to add it as a FREE line, which can be removed with the bin button. The sale can still be completed if the customer declines the free item.
- **Removing the bought item** removes its picked free item.

### 8.2 Totals and cash discount

The order of calculation is **offers first, then the cash discount**:

1. **Regular price** (shown only when offers apply).
2. Each applied offer and its saving, then **Offer savings** in total.
3. **Subtotal** = the offer-adjusted total.
4. **Discount (KES)**: the existing cash discount, applied to the subtotal. It can't exceed the subtotal.
5. **Payable** = subtotal − discount.

### 8.3 Stock on the POS

Every unit handed over counts against stock: paid units, **free units**, and **every item in a bundle**.

- The **+** button and product taps stop at available stock (*"No more Amber in stock (free items included)."*).
- If a line needs more than is in stock, a red note appears (*"Not enough stock for Amber: 3 needed (free items included), 2 available."*) and **Complete Sale** is disabled.

### 8.4 Completing a sale

When the cashier clicks **Complete Sale**:

1. Offers are **fetched fresh**, so an offer paused, edited or ended moments ago is not applied.
2. In **one Firestore transaction**:
   - every product in the sale is re-read,
   - the sale is re-priced with the fresh offers and prices,
   - if the total or savings differ from what the cashier saw, the sale **stops**: *"Prices or offers changed while this sale was open. Check the updated cart and complete the sale again."* The cart then refreshes,
   - stock is checked for every unit handed over. If any item is short, the sale **stops** and names it,
   - stock is reduced per product (it can never go negative),
   - the sale record is written.
3. **If anything fails, nothing is written**: no stock change and no sale.

### 8.5 Receipt (WhatsApp e-receipt)

From the POS success bar and from **All Sales**:

```
Hello Jane, thank you for shopping with Loris Kenya! Your receipt POS-… is ready.

Items: Amber x2 (November Sale, saved KSh 400), Cedar x1 FREE (Buy 2 get 1), Breeze x1
Offer savings: KSh 1,399
Discount: KSh 100
Total: KSh 5,400
```

Sales made before offers existed produce exactly the same receipt as before. There is no printed receipt.

## 9. How offers combine and which one wins

- **One offer per product.** If several active offers cover a product, it gets the one with the **highest saving per unit**. Ties go to the newest offer. Saving per unit is calculated as:
  - price cut: regular price − cut price,
  - bundle: (N × regular price − bundle price) ÷ N,
  - buy-get-free: regular price × free ÷ (buy + free).
- Offers **don't stack** on the same product. A price cut and a bundle never both apply to one unit.
- On the POS, the **cash discount** is applied after offers, on the offer-adjusted subtotal.
- **Important:** when a product is in both a price cut and a bundle or buy-get-free offer, the bundle or free-item offer usually ranks higher. Buying a single unit then gets **no** discount, because the bundle isn't complete and the price cut isn't used. See [§22](#22-known-limitations-and-open-decisions).

## 10. Stock and offers

| Place | Out-of-stock products | Stock reduced? |
|---|---|---|
| Offer cards (homepage, `/offers`) | Never pictured. Offers with no in-stock products are hidden | — |
| Free-item pickers (modal, cart, POS) | Never offered | — |
| Bundle modal | Never listed | — |
| Website checkout | Order blocked if stock is short (free units included) | **No**. Website and WhatsApp orders don't change stock (unchanged from before) |
| POS | Sale blocked if stock is short (free and bundled units included) | **Yes**, atomically, per product, for every unit handed over |

## 11. Quick reference: where each change shows up

| Admin action | Website | POS |
|---|---|---|
| Create an active offer | Prices, tags, Special Offers grid, offer page, cart, WhatsApp message | Prices and offer lines on new and open sales |
| Create a scheduled offer | Appears automatically at the start time (no reload) | Applies from the start time |
| Edit an offer | Updated prices (see timing below) | Open sales re-price. Completing re-checks against the latest version |
| Pause | Disappears everywhere. Cards and banner hide | No longer applied. A sale opened before the pause is stopped at Complete and must be reviewed |
| Resume | Reappears | Applies again |
| Expire (end time passes) | Disappears at that moment, without a reload. Banner countdown ends | No longer applied |
| Delete | Disappears. Offer page shows "This offer has ended" | No longer applied. **Past sales keep their snapshot** |
| Banner on | Becomes the only banner offer, replacing any other | — |
| Banner off | Banner hides (no other offer takes its place) | — |
| Change banner look | Banner restyled | — |

**Timing:** in the admin's own browser, changes show immediately. Other visitors' browsers pick up changes within about **2 minutes**, the shared cache window. Starts and expiries always happen on time, because they're calculated from the clock. The POS always re-checks offers when a sale is completed.

---

# Part B: Technical reference

## 12. Data model

Collection: **`offers`**. One document per offer.

| Field | Type | Notes |
|---|---|---|
| `name` | string | Required, at most 40 characters, trimmed |
| `type` | string | `"price_cut"` \| `"bundle"` \| `"buy_get_free"` |
| `targetType` | string | `"products"` \| `"categories"` |
| `productIds` | string[] | Used when `targetType = "products"`. Otherwise `[]` |
| `categories` | string[] | Raw category values, used when `targetType = "categories"`. Otherwise `[]`. Matched case-insensitively, ignoring a trailing "s" |
| `params` | map | Depends on type (below). Numbers are stored as numbers |
| `showInBanner` | bool | Default `false`. At most one `true` (enforced by the admin transaction) |
| `bannerSelectedAt` | timestamp | Set when the banner is switched on. Used as the tie-breaker |
| `bannerStyle` | map | `{ background, textColor, accentColor, align, effect }`. Colours are `#rrggbb`; invalid values fall back to the defaults |
| `startAt` | timestamp | Defaults to now |
| `endAt` | timestamp | Required. Must be in the future and after `startAt` when saved |
| `paused` | bool | |
| `createdAt` | timestamp | Server time on create |
| `updatedAt` | timestamp | Server time on every form save |

`params` by type:

| Type | Fields |
|---|---|
| `price_cut` | `{ mode: "new_price" \| "amount_off" \| "percent_off", value: number }` |
| `bundle` | `{ quantity: number (≥2), bundlePrice: number }` |
| `buy_get_free` | `{ buyQty: number, freeQty: number, freeFrom: "same_product" \| "any_in_offer" }` |

**Status is not stored.** `getOfferStatus(offer, now)` in `offerModel.js` derives it from `endAt`, `paused` and `startAt`.

## 13. Firestore rules

Paste into the Firebase console (nothing in the app deploys rules). Offers can be read by anyone and written only by admins, matching how the admin page checks access:

```
match /offers/{offerId} {
  allow read: if true;
  allow create, update, delete: if request.auth != null
    && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == "admin";
}
```

If your `products` rule uses a helper such as `isAdmin()`, use the same helper here.

**Indexes:** none needed. The queries are `orderBy("createdAt")`, `where("endAt", ">", now)` and `where("showInBanner", "==", true)`, which all use Firestore's automatic single-field indexes.

## 14. Architecture and file map

```
                ┌──────────── offers (Firestore) ────────────┐
                │                                            │
     admin writes (offerAdmin.js,                 public read: where endAt > now
     OfferForm, AdminOffers)                      (offerStore.js, cached with products)
                                                             │
                                  ┌──────────────────────────┴───────────────┐
                                  │   offerModel.js  (status, validation,    │
                                  │                   targeting, banner pick)│
                                  │   pricing.js     (all money maths)       │
                                  │   offerShowcase.js (card/grid contents)  │
                                  │   posSale.js     (POS totals & snapshot) │
                                  └───┬──────────────┬───────────────┬───────┘
                                      │              │               │
                               Website UI       Cart/checkout       POS (Sales.jsx)
                     (cards, product page,     (Checkout.jsx,       + receipts
                      grid, modal, banner,      WhatsApp message)   (receipt.js)
                      offer pages)
```

### Logic (pure, unit-tested)

| File | Responsibility |
|---|---|
| `src/offers/offerModel.js` | Constants and labels, `getOfferStatus`, `isOfferActive`, `offerCoversProduct`, `getEligibleProducts`, `priceCutUnitPrice`, `describeOffer`, `describeTargets`, `previewOffer`, `validateOffer`, `buildOfferDoc`, banner style defaults and `normalizeBannerStyle`, `pickBannerOffer` |
| `src/offers/pricing.js` | `getActiveOffers`, `getOfferForProduct`, `getDisplayPrice`, `computeCartTotals`, `regularPriceOf`, `unitSaving` |
| `src/offers/offerShowcase.js` | `getBundleShowcase`, `getGiftShowcase`, `getOfferShowcase`, `getSpecialOfferEntries` |
| `src/offers/posSale.js` | `priceSale`, `unitsByProduct`, `getPosTotals`, `buildSaleItems`, `summarizeOffers`, `posFreeKey` |
| `src/utils/receipt.js` | `formatReceiptItems`, `getReceiptOfferLine` (plus the existing receipt helpers) |
| `src/utils/whatsappOrder.js` | Order message builder, now offer-aware |

### Data access

| File | Responsibility |
|---|---|
| `src/data/offerStore.js` | Offer cache, `loadOffers`, `invalidateOffers`, `useStorefrontOffers`, `useOffersLoaded`, start/end re-render timer |
| `src/data/offerAdmin.js` | `saveOffer`: create/update, with the exclusive-banner transaction |
| `src/data/productStore.js` | Product cache. Its fetch also loads offers in the same round trip |

### Admin UI

| File | Responsibility |
|---|---|
| `src/components/AdminOffers.jsx` | Offers list and actions |
| `src/components/OfferForm.jsx` | Create/edit form, live preview, banner look editor |
| `src/pages/Admin.jsx` | Sidebar item and tab |
| `src/styles/offers.css` | Admin styles |

### Website UI

| File | Responsibility |
|---|---|
| `src/components/OfferPrice.jsx` + `styles/offerPrice.css` | Struck-through price, sale tag, deal tag, best-seller pill |
| `src/components/ProductCard.jsx` | Uses `OfferPrice`, deal tag, best-seller pill |
| `src/components/OfferCards.jsx` | `BundleOfferCard`, `GiftOfferCard` |
| `src/components/OfferModal.jsx` | Bundle and gift modal bodies |
| `src/components/FreeItemPicker.jsx` | Free-item thumbnail picker (modal, cart, POS) |
| `src/components/SpecialOffersGrid.jsx` | Homepage section (`variant="home"`) and `/offers` grid (`variant="page"`) |
| `src/components/OfferBanner.jsx` + `styles/offerBanner.css` | `OfferBannerView` (also the admin preview) and the homepage `OfferBanner` |
| `src/pages/OffersPage.jsx` | `/offers` |
| `src/pages/OfferPage.jsx` | `/offers/:offerId` (configures `CategoryPage`) |
| `src/pages/CategoryPage.jsx` | Accepts an optional `config` (title, subtitle, `match`) |
| `src/pages/Product.jsx` | Offer price and offer box |
| `src/pages/Checkout.jsx` | Priced cart, free lines, pickers, offer-aware stock check |
| `src/context/CartContext.jsx` | `addFreeItem`, `getCartKey`; free picks stored as separate cart entries |
| `src/styles/offerCards.css` | Cards, modal, picker, grid, product-page offer box |

### POS UI

| File | Responsibility |
|---|---|
| `src/components/Sales.jsx` | Offer pricing, free picks, stock guard, transactional completion |
| `src/components/AllSales.jsx` | Offer-aware receipt text |
| `src/styles/sales.css` | Offer line styles |

## 15. The pricing module

`src/offers/pricing.js` is pure: callers pass in the offers they loaded, and it never calls Firestore.

### `getActiveOffers(offers, now)`
Keeps only the offers whose status is Active at `now`.

### `getOfferForProduct(product, offers, now)`
The single active offer covering the product with the highest `unitSaving` (ties go to the later `createdAt`), or `null`.

### `getDisplayPrice(product, offers, size, now)`
Returns `{ size, regularPrice, price, saving, percentOff, offer, tag }`. Only a winning price cut changes `price`. A bundle or buy-get-free winner is returned in `offer` so cards can tag it. `size` is passed through without changing the price.

### `computeCartTotals(lines, offers, now)`
Input lines: `{ key?, product, quantity, size? }`, where `quantity` is the number of **paid** units. A chosen free item is `{ key?, product, quantity, freeFor: offerId }`.

Steps:

1. Each paid line gets its product's best offer.
2. **Price cut:** `lineTotal = cutPrice × quantity`.
3. **Same-product buy-get-free:** the paid line stays at regular price, and an extra line `key::free` is added with `floor(qty / buyQty) × freeQty` units at 0 (`isFree`, `freeForKey`).
4. **Bundle** (grouped per offer): units are expanded and sorted by price (high to low), and full sets of N are taken. A set whose regular sum is greater than `bundlePrice` costs `bundlePrice`, split across its lines in proportion to their regular amounts in whole shillings, with the remainder going to the last line. Sets that wouldn't save, and leftover units, cost regular price.
5. **Any-in-offer buy-get-free** (grouped per offer): paid lines stay at regular price. Entitlement = `floor(paidUnits / buyQty) × freeQty`. `freeFor` lines are made free up to the entitlement.
   - Leftover entitlement → `pendingFreeChoices`.
   - Picks over the entitlement → `rejectedFreeChoices` with reason `not_entitled`.
   - Picks of a product not in the offer → reason `not_in_offer`.
   - Picks whose offer doesn't apply → reason `offer_not_applied`.

Output:

```js
{
  lines: [{ key, productId, name, size, quantity, regularPrice, appliedPrice,
            lineTotal, regularTotal, saved, isFree, offerId, offerName, offerType,
            product, freeForKey? }],
  regularTotal, total, totalSaved,
  offersApplied: [{ offerId, offerName, offerType, saved }],
  pendingFreeChoices: [{ offerId, offerName, offerType, offer, count }],
  rejectedFreeChoices: [{ key, offerId, reason, quantity }],
}
```

Guarantees:
- every `lineTotal` is a whole number of shillings;
- `Σ lineTotal = total`;
- `totalSaved = regularTotal − total`;
- lines keep the caller's order, with automatic free lines directly after their paid line.

`appliedPrice` is `lineTotal ÷ quantity`, rounded to 2 decimals. It can be fractional on bundle lines; `lineTotal` is the exact figure.

## 16. Loading and caching offers

- **Query:** `offers where endAt > now`, which excludes expired offers. Paused and scheduled offers are filtered when prices are calculated.
- **Where it runs:** the product cache's fetch runs this query alongside the products query, so a storefront page load costs one extra query in total, never one per product.
- **When the catalog isn't loaded** (the product page or checkout opened directly), `useStorefrontOffers()` runs the same single query.
- **Freshness:** it's re-fetched only when older than **2 minutes** (`PRODUCT_TTL_MS`). Concurrent calls share one request.
- **Start/end timer:** after each load, one shared timer is set for the next start or end time. When it fires, every component using offers re-renders, which is why expiry and scheduled starts need no reload.
- **Admin writes** call `invalidateOffers()`, so the admin's own browser re-fetches immediately.
- **The POS** calls `invalidateOffers()` and `loadOffers()` when it opens and again when a sale is completed.
- **If the query fails** (for example, rules not pasted): one console warning, `"Offers unavailable, showing regular prices."`, and the site keeps working at regular prices.

## 17. Website cart and checkout internals

**Cart storage (localStorage):**
- Paid items are keyed by product id, as before.
- Free picks are separate entries with `cartKey = "<productId>::free::<offerId>"` and `freeFor = offerId`, added with `addFreeItem(product, offerId, qty)`.
- `removeFromCart` and `updateQuantity` take the cart key: `getCartKey(item) = item.cartKey || item.id`.
- `addToCart` never merges into a free entry.

**Checkout:**
- Builds pricing lines from the cart and renders the result of `computeCartTotals`.
- After offers have loaded, an effect removes or trims free picks listed in `rejectedFreeChoices`. It waits for offers to load so picks aren't removed while offers are still loading.
- `pendingFreeChoices` renders a picker; eligible products come from the shared product cache.
- `findStockProblem()` sums the units per product across all priced lines (paid and free) and checks them against fresh product reads.

## 18. POS sale internals

`Sales.jsx`:

```
cart items: { key, id, name, price, quantity, stock, freeFor? }
pricing      = priceSale(cart, productsById, offers)          // live
totals       = getPosTotals(pricing, discountInput)           // offers, then cash discount
units        = unitsByProduct(pricing)                        // paid + free + bundled
stockIssues  = units where quantity > product stock           // blocks Complete Sale
```

`completeSale()`:

```
invalidateOffers(); freshOffers = await loadOffers()
runTransaction:
  read every product in the cart (transaction.get)
  finalPricing = priceSale(cart, freshProducts, freshOffers, now)
  if finalPricing.total / totalSaved differ from what was shown, or picks were rejected
      → throw "Prices or offers changed…"
  finalTotals = getPosTotals(finalPricing, discount)       → throw if the discount is invalid
  for each product: stock < units → throw "Not enough stock for X: N needed …"
  for each product: update stockQuantity = stock − units, inStock = remaining > 0
  set orders/<new id> = sale record
```

A Firestore transaction retries automatically if any product it read changes before it commits, so stock can't be oversold or go negative through concurrent sales.

## 19. Sale and order records

### POS sale (`orders`, `orderMethod: "pos"`)

New fields (existing fields unchanged):

```js
items: [{
  id, name, category, image, quantity,
  price,          // unit price charged (old meaning kept)
  regularPrice, appliedPrice, lineTotal, saved,
  offerId, offerName, offerType, isFree,
}],
regularSubtotal,   // before offers
offerSavings,      // total saved by offers
offersApplied: [{ offerId, offerName, offerType, saved }],
subtotal,          // after offers, before the cash discount
discount,          // cash discount (KES)
discountType: "amount",
total,             // amount payable
```

- The snapshot is self-contained, so editing or deleting an offer never changes past sales.
- **Older sales** without these fields display and send receipts exactly as before. Missing values are treated as "no offer".

### Website "Standard order"

Items record `price` (the unit price charged), `regularPrice`, `lineTotal`, `offerId`, `offerName`, `offerType` and `isFree`. The order also stores `totalSaved`, and `total` is the offer-adjusted total.

## 20. Firestore reads and writes

| Action | Reads | Writes |
|---|---|---|
| Storefront page load (cold cache) | Products query + **1** offers query | — |
| Storefront within 2 minutes | 0 (cached) | — |
| Product page or checkout opened directly | **1** offers query (plus the existing single-product read) | — |
| Admin Offers page | **1** offers query (products from cache) | — |
| Save offer, banner off | — | 1 |
| Save offer or turn banner on | 1 query (current banner offers) + 1 read per current banner offer (usually 0–1) | 1 + one per cleared offer, in one transaction |
| Pause, resume, banner off, delete | — | 1 |
| POS open | 1 offers query (plus existing data) | — |
| POS complete sale | 1 offers query + 1 read per distinct product | 1 per distinct product + 1 sale, in one transaction |
| Website checkout | 1 read per distinct product (unchanged) | Unchanged |

## 21. Tests

Run any test file with Node's built-in runner, e.g. `node --test src/offers/pricing.test.js`.

| File | Covers |
|---|---|
| `src/offers/offerModel.test.js` | Status, category matching, price-cut maths, every validation rule, overlap warning, preview, descriptions, banner choice (selection time, expiry, ties, paused) |
| `src/offers/pricing.test.js` | Best offer, display price and tags, price-cut lines, bundle sets and whole-shilling split, skipped bundles, same-product free units, picked free items and entitlement, orphan picks |
| `src/offers/offerShowcase.test.js` | Exact vs mix-and-match bundles, out-of-stock exclusion, gift savings, Special Offers grid (all types together, expired and paused excluded, banner has no effect) |
| `src/offers/posSale.test.js` | Mixed sale (price cut, bundle, both free-item kinds): totals, stock taken per product including free units, snapshot fields, cash discount after offers, expired offer not applied |
| `src/utils/receipt.test.js` | Receipt text for old sales (unchanged) and offer sales |
| `src/utils/whatsappOrder.test.js` | Message unchanged without offers, and offer lines, FREE items and savings with offers |

## 22. Known limitations and open decisions

1. **A price cut overlapping a bundle or buy-get-free offer (open decision).** Each product gets the single offer with the highest saving per unit, so a bundle usually beats a price cut. A customer buying **one** unit then pays full price, and the product card shows the bundle tag instead of the price cut. Recommended change: show and charge the price cut for single units, and apply the bundle or free item only when the cart actually completes a set *and* it saves more. This would change all surfaces at once through `pricing.js`.
2. **No per-size pricing or stock.** Sizes are labels. Real per-size prices or stock would need a product data change first.
3. **Other browsers see edits within about 2 minutes** (the cache window). Starts and expiries are exact.
4. **Website and WhatsApp orders don't reduce stock.** This was already the case before the module. Only POS sales reduce stock.
5. **The POS doesn't write "sale" stock-history entries.** This was already the case before the module. Can be added if wanted.
6. **The plain "Add to Cart" for any-in-offer offers** adds only the paid item. The free pick is then offered in the cart, and customers may skip it.
7. **The countdown in the admin banner preview doesn't tick.** The live homepage banner does.
8. **Bundle card wording** can read awkwardly when the bundle needs more items than there are scents ("any 4 of 3 eligible scents").
9. **Legacy banner data:** offers switched on before the one-banner rule have no `bannerSelectedAt`. Turning the banner switch on once for the offer you want, or re-saving it, clears the others.
