# Firestore multi-shop rules and deployment runbook

## Status

[`firestore.rules`](./firestore.rules) is the complete, local multi-shop candidate. It has not been published or validated with the Firestore emulator/compiler. This change adds the client-side stock initializer and transfer workflow, but the exact rules updates below still need to be applied to the candidate and then manually published. No Firestore data has been read or changed by this work.

Do not publish this ruleset before the POS, stock adjustment, customer, transfer, and shop-scoped query changes are ready. The current UI does not yet write all of the linkage fields required below, and its unscoped queries will be rejected for shop-admin accounts. The immediate Checkpoint A test should cover role loading, shop management, and locked-tab behavior only; do not ring sales or change stock under these candidate rules.

## Collections and invariants

| Collection | Access and invariant |
|---|---|
| `users/{uid}` | A user may create only their own customer profile without `shopId`; self-updates cannot change `role` or `shopId`. Only a super-admin can list users or assign another user as a shop admin/customer. |
| `shops/{shopId}` | Super-admin manages documents. A shop admin may read only their active assigned shop. Shop updates and the matching `shop_directory` update must be atomic. |
| `shop_directory/{shopId}` | Minimal `shopId`, `name`, and `active` fields. Super-admin or stock-edit permission can read it; only super-admin writes it. |
| `products/{productId}` | Public reads. Product detail writes require `editProduct`; stock/availability writes must be linked to an authorized sale or adjustment. New products start at zero stock and `inStock: false`. |
| `shop_stock/{shopId}__{productId}` | Stock quantity is shop-scoped and non-negative. Creates/updates must be linked to a POS order, adjustment movement, transfer, or super-admin migration. Documents are never deleted. Shop-admin list queries must include their own `shopId`; destination stock is fetched by exact document ID for a transfer. |
| `stock_movements/{movementId}` | Append-only. Adjustment and transfer records are linked to their stock/product/transfer writes; a sale movement, when written, is checked against its order. Reads are shop-scoped for shop admins. The migration tool writes `initial_stock` movements with `shopName`. |
| `stock_transfers/{transferId}` | Append-only record linking the active source and destination shops, product, before/after quantities, and two movement documents. Only super-admin or an `editStock` admin at the source shop can create a transfer. |
| `orders/{orderId}` | Public guest order creation and signed-in non-POS order creation are retained. POS creation requires an active assigned shop and shop-stock linkage. POS sales reads are shop-scoped; web-order status handling requires the `orders` permission. |
| `users/{uid}/orders/{orderId}` | Customer can manage their own nested orders. Admin status mirroring is restricted to the assigned shop and must match the root order. |
| `pos_customers/{shopId}__{phone}` | Shop-scoped customer records; normalized Kenyan phone is the deterministic key, preventing duplicate phone records within a shop. |
| `offers/{offerId}` | Public reads. Super-admin or shop admin with `offers` permission may write. Offers remain global, not shop-specific. |
| `newsletter_emails/{emailNormalized}` | Validated create/update only; document ID must equal the normalized email. Only super-admin may read/delete subscriber records. |

### Required linked-write fields

- POS root order: `orderMethod: "pos"`, `shopId`, `shopName`, and `stockLines` map (`productId` to total quantity, including free items).
- Product stock update: `stockOperationType` (`sale` or `adjustment`) and `stockOperationId`; stock totals and `inStock` must agree.
- Shop-stock document: `shopId`, `productId`, `quantity`, `updatedAt`, `updatedBy`, `lastOperationType`, and `lastOperationId`.
- Stock movement: shop/product identifiers, local and total before/after values, operation type/id, timestamp, and authenticated `createdBy`. Initial-stock movements additionally carry `shopName`.
- Transfer record: source/destination shop IDs and names, product, quantity, before/after values, creator, and IDs for both movement records. All transfer writes must be in one Firestore transaction/batch.
- Shop and directory writes: `shops/{shopId}` and its matching minimal `shop_directory/{shopId}` document must be committed together.

The client must not be allowed to set role, shop assignment, shop permissions, or stock quantities without the linked write checks above. Rules validate each supplied sale stock write, but cannot iterate the order's product map to prove every listed item was decremented or that a movement was written for every product. A shop admin with a modified client can therefore create an incomplete POS order/ledger. The rules also do not make a browser-computed POS price, discount, tax, or payment receipt authoritative; without a trusted backend, completeness and price integrity remain client-trust risks.

## Required rule updates for stock initialization and transfers

`firestore.rules` is intentionally unchanged by this task. The current candidate must be updated before the new client actions can pass rules. Apply these exact edits to the corresponding helpers in the candidate, then publish the reviewed rules manually from the Firebase Console.

### 1. Restrict shop-stock list queries

In `match /shop_stock/{stockId}`, replace the current `canListStock()` helper. The current standalone `hasProductPermission("editStock")` branch lets a shop admin list every shop's stock, including through a crafted client query:

```firestore
function canListStock() {
  return isSuperAdmin()
    || (isShopAdmin()
      && hasProductPermission("editStock")
      && resource.data.shopId == currentShopId());
}
```

Keep the current `canReadStock()` behavior for exact document gets: a shop admin with `editStock` must be able to read the selected destination product record while a transfer transaction calculates its before/after values. The client requests only the selected product's source and destination documents; it never lists another shop's collection. Firestore rules cannot distinguish a destination-stock `get` made for a transfer from an arbitrary exact-document `get`, so an `editStock` shop admin who knows a document ID can still read that individual destination record under this helper. The list restriction prevents enumerating other shops' stock.

### 2. Permit the initializer's movement shape

In `validStockMovementData(movement)`:

- Add `"shopName"` to the `keys().hasOnly([...])` list, but **not** to the required `keys().hasAll([...])` list. It is optional for existing movement types and supplied by `initial_stock`.
- Add this type check after the existing required-field checks:

```firestore
&& (!("shopName" in movement) || movement.shopName is string)
```

- Add `"initial_stock"` to the allowed `movement.type` list.

In `validMovementCreate(movementId, movement)`, add the following alternative to its existing parenthesized type branches:

```firestore
||
(movement.type == "initial_stock"
  && movement.operationId == movementId
  && isSuperAdmin()
  && get(shopPath(movement.shopId)).data.isMain == true
  && movement.previousQty == 0
  && movement.productTotalBefore == movement.productTotalAfter
  && movement.productTotalBefore == movement.newQty)
```

The existing outer `validStockMovementData(movement)` and `isActiveShop(movement.shopId)` checks still apply. The branch is super-admin-only and preserves unchanged global product totals. The initializer pairs each stock document's `lastOperationId` with the movement ID and writes both records in the same batch. To keep batches of up to 400 writes within Firestore's 20-call batch rule-access ceiling, the rules do not perform one `getAfter()` of a distinct stock document for every movement. Therefore they do not prove that each `initial_stock` movement has a matching stock document; the super-admin-only tool and post-run verification are compensating controls. Confirm paired IDs and totals during the manual verification below.

The existing `shop_stock` migration branch already restricts migration stock creation to a super admin, an active main shop, and a zero previous quantity. It also requires the stock record's standard metadata fields. No `shop_stock` helper addition is needed for initialization.

### 3. Require integral transfer quantities

In `validTransferRecord(transferId, transfer)`, replace the existing `transfer.quantity is number` check with:

```firestore
&& transfer.quantity is int
```

Also change the existing type checks for `fromBefore`, `fromAfter`, `toBefore`, and `toAfter` from `is number` to `is int`. Keep their existing arithmetic and bounds checks. This makes the rules enforce the UI's whole-number transfer invariant even for a modified client. The transfer UI creates exactly five documents in one transaction: source and destination `shop_stock`, one `stock_transfers` record, and the two linked `stock_movements`.

### Current candidate-rules mismatches found

| Candidate rule | Current behavior | Required change |
|---|---|---|
| `shop_stock/{stockId}.canListStock()` | An `editStock` shop admin passes the standalone permission branch and can list cross-shop stock. | Use the shop-scoped replacement above. |
| `validStockMovementData()` | Rejects the `initial_stock` type and rejects the initializer's extra `shopName` key. | Apply movement-schema additions above. |
| `validMovementCreate()` | Has no initialization-only movement branch. | Add the super-admin/main-shop branch above. |
| `validTransferRecord()` | Allows positive fractional quantities because `quantity is number`. | Require integer transfer and before/after values above. |

Do not edit `firestore.rules` from this task; `firestore.rules.md` remains the user-reviewed source for Console publication.

## Role bootstrap and assignment

1. Keep the existing `super_admin` identity out of self-service flows. Assign the first super-admin through a trusted one-time Console edit of that user's `users/{uid}.role`; do not provide a UI path that promotes an account to super-admin.
2. New registrations remain `role: "customer"` and cannot write `shopId`.
3. Use the super-admin Shops UI to assign `role: "admin"` plus an active `shopId`, or remove access by setting `role: "customer"` and deleting `shopId`.
4. The rules prevent a user from changing their own role/shop assignment and prevent a super-admin from changing their own assignment through the Shops UI. Keep super-admin recovery details and restrict Console access.
5. Before deployment, migrate existing admin accounts to an active shop and existing stock into the designated main shop. Create shop-stock documents with `lastOperationType: "migration"` and a unique operation ID; do not overwrite/delete the legacy product totals during the stock cutover.

The UI clears a prior `isMain` flag when saving another main shop, but the rules do not enforce uniqueness of `isMain`; verify exactly one active main shop during migration and before publishing. If concurrent super-admin edits become likely, use a singleton configuration document in a follow-up schema change rather than relying on client-side clearing.

There are no custom claims or trusted server functions here. Every rules authorization derives from `users/{uid}` and, for shop admins, the active `shops/{shopId}` permissions document. A deleted/missing profile, unknown role, missing shop, inactive shop, or malformed permission should deny admin access.

## Rules access-call budget

These are static path-set estimates from the current rules draft, not emulator measurements:

| Operation | Documents referenced by rule lookups | Expected unique paths |
|---|---|---:|
| Shop-admin authorization | Current user and assigned shop | 2 |
| POS order create | Current user and active shop | 2 |
| POS product/shop-stock/movement writes | Current user, shop, and after-state order; shared paths are cached within a request | 3 |
| Stock adjustment transaction | Current user, shop, movement, and product | 4 |
| Transfer transaction | Current user, source/destination shops, product, two stock records, and two movement records; companion writes also inspect the transfer after-state | About 9 |
| Stock initialization batch (up to 400 writes) | Current user and selected main shop; repeated paths are shared | About 2 unique paths if the `initial_stock` branch above avoids per-product lookups |

Firestore Rules allow up to 10 document access calls per individual document operation and 20 across a transaction/batch, with repeated same-document accesses cached. The transfer path is intentionally close to the per-operation ceiling. Because this draft has not been compiled or run in the emulator, confirm actual counts in the emulator before publishing; do not add further `get()`/`exists()` paths to transfer validation without re-counting. Avoid per-line-item rule reads: POS stock checks use the order's `stockLines` map so a sale with many products does not add one lookup per product.

## Indexes to confirm after Checkpoint B query shapes are final

Single-field indexes are generally automatic. Create the following composite indexes only if the corresponding scoped queries require them:

| Collection | Candidate fields |
|---|---|
| `orders` | `shopId ASC`, `orderMethod ASC`, `createdAt DESC` for a shop's POS history |
| `orders` | `handledByShopId ASC`, `createdAt DESC` for web orders handled by a shop |
| `stock_movements` | `shopId ASC`, `productId ASC`, `createdAt DESC` for product stock history |
| `stock_transfers` | `fromShopId ASC`, `createdAt DESC`; separately `toShopId ASC`, `createdAt DESC` |
| `pos_customers` | `shopId ASC`, `createdAt DESC` if the customer list sorts by creation time |
| `shop_directory` | `active ASC`, `name ASC` for the transfer selector, which filters active shops and sorts by name |

Use the exact index link emitted by Firestore for the finalized query; do not pre-create speculative indexes.

## Test plan

### Rules Playground / single-document checks

Use representative Auth UIDs and existing test documents in a non-production project.

| Case | Expected |
|---|---|
| Unauthenticated product get/list | Allow |
| Unauthenticated active-offer get/list | Allow |
| Guest order create with `userId: "guest"` and non-POS method | Allow |
| Unauthenticated newsletter create with all validated fields and doc ID equal to `emailNormalized` | Allow |
| Newsletter write with extra field, invalid email, non-timestamp `subscribedAt`, or mismatched document ID | Deny |
| Customer creates their own user doc with `role: "customer"` and no `shopId` | Allow |
| User creates self as `admin`/`super_admin`, includes `shopId`, or changes own `role`/`shopId` | Deny |
| Super-admin lists users, reads shops, and assigns another user to an active shop | Allow |
| Shop admin lists all users or reads another shop document | Deny |
| Shop admin reads a shop-stock item in their own shop | Allow |
| Shop admin with `editStock` lists shop stock with `where("shopId", "==", theirShopId)` | Allow |
| Shop admin with `editStock` lists another shop's stock or uses an unfiltered `shop_stock` query | Deny |
| Shop admin without `editStock` reads another shop's stock | Deny |
| Shop admin with `editStock` gets a known destination stock document/directory for a transfer | Allow; list queries remain shop-scoped and writes remain source-shop constrained |
| Super-admin creates an `initial_stock` movement for an active main shop with unchanged product total | Allow |
| Non-super-admin creates `initial_stock`, or an initializer targets a non-main/inactive shop | Deny |
| Transfer record or before/after values contain a fractional quantity | Deny |
| Shop admin with a disabled page/product permission writes that feature's collection | Deny |
| Shop admin reads/writes an order or POS customer belonging to another shop | Deny |
| Shop admin writes `stock_movements` directly without a matching linked write | Deny |
| Any actor updates/deletes an existing stock movement or transfer | Deny |

### Transaction/manual app tests (not safely testable as a single Playground write)

`getAfter()` checks require all companion writes in the same transaction or batch. Use the app against an emulator/test project:

1. Successful POS sale with order, per-shop stock decrement, product-total decrement, and one sale movement per product.
2. Sale with mismatched `stockLines`, negative quantity, insufficient stock, wrong shop, missing operation markers, or a missing movement; each must fail atomically with no partial writes.
3. Super-admin POS sale at a shop other than the super-admin's home (super-admin has no home shop); ensure both product and `shop_stock` writes succeed.
4. Stock addition/removal with linked product total, shop-stock quantity, movement, before/after arithmetic, and actor attribution; try a removal below zero and mismatched totals.
5. Transfer source decrement, destination increment, transfer record, and exactly two matching movement records in one transaction. Try same-shop, inactive destination, insufficient source stock, incorrect shop names, mismatched movement IDs, and a forged destination; each must fail atomically.
6. Super-admin migration creates main-shop stock records with operation type `migration` and paired `initial_stock` movements; test zero-stock products and repeat attempts. Confirm that a second run skips existing stock documents and performs no stock or movement writes.
7. Shop admin order query includes only the assigned shop. Web-order status updates use a permitted transition and populate the handling shop fields; wrong-shop and POS-order status changes fail.
8. Shop and directory create/update in one batch succeeds; either half alone fails.
9. Run a sale with the largest supported number of distinct product lines and inspect emulator rule access counts.
10. Verify website checkout, guest checkout, newsletter subscription, public product/offer reads, customer profile access, and sign-in still work.

## Cutover and rollback

1. Do not publish until Checkpoint B has updated POS, product stock, customer, transfer, and all dashboard/sales queries to the linked/scoped shapes above.
2. The following is the role-hardened single-shop rollback ruleset. It retains the existing single-shop collection behavior but closes self-assignment of `role`/`shopId`. Review it against the current Console rules before deploying it as a rollback:

```firestore
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null;
    }

    function isAdmin() {
      return signedIn()
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == "admin";
    }

    match /users/{userId} {
      allow create: if (
          signedIn() && request.auth.uid == userId
          || isAdmin()
        )
        && request.resource.data.role == "customer"
        && !("shopId" in request.resource.data);
      allow read: if (signedIn() && request.auth.uid == userId) || isAdmin();
      allow update: if (
          (signedIn() && request.auth.uid == userId) || isAdmin()
        )
        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(["role", "shopId"]);
      allow delete: if isAdmin();

      match /orders/{orderId} {
        allow read, write: if signedIn() && request.auth.uid == userId;
      }
    }

    match /products/{productId} {
      allow read: if true;
      allow write: if isAdmin();
    }

    match /orders/{orderId} {
      allow create: if signedIn();
      allow create: if request.resource.data.userId == "guest";
      allow read: if signedIn() && resource.data.userId == request.auth.uid;
      allow read, write: if isAdmin();
    }

    match /newsletter_emails/{emailId} {
      allow create, update: if request.resource.data.keys().hasOnly([
          "email", "emailNormalized", "subscribedAt", "source", "status"
        ])
        && request.resource.data.email is string
        && request.resource.data.emailNormalized is string
        && request.resource.data.subscribedAt is timestamp
        && request.resource.data.source is string
        && request.resource.data.status == "subscribed"
        && request.resource.data.email.size() <= 254
        && request.resource.data.emailNormalized.size() <= 254
        && request.resource.data.email.matches(".+@.+\\..+")
        && request.resource.data.emailNormalized.matches(".+@.+\\..+");
      allow read, delete: if isAdmin();
    }

    match /stock_movements/{movementId} {
      allow create, read: if isAdmin();
      allow update, delete: if false;
    }

    match /offers/{offerId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }
  }
}
```

3. Keep a version-controlled copy of the exact Console rules text and a Console export before deploying anything. The originally pasted rules allowed users to write their own `role`; do **not** use that unsafe version as a rollback.
4. Prepare the main shop, migrate existing users and stock, and verify the resulting documents in a non-production project first. This draft intentionally has no delete path for stock, movements, transfers, shops, or user profiles.
5. Deploy the entire [`firestore.rules`](./firestore.rules) file as one version. Run the tests above, then smoke-test storefront and admin functions.
6. If cutover fails, restore the reviewed single-shop rules backup from the Console. Do not roll back to the original self-role-writable rules. Keep the multi-shop data intact; the old app may ignore the added shop fields but must not be allowed to write stock until the rules/UI are aligned again.
7. Never delete or overwrite the multi-shop migration records as a rollback shortcut. Preserve the backed-up pre-cutover rules text and record the deployment timestamp/operator in the release log.

### Current implementation gaps before final publication

- POS currently updates only global product quantities and does not write `shopId`, `stockLines`, per-shop stock, or sale movements.
- Product stock adjustment currently changes global product totals and writes movements without shop/operation linkage.
- POS customer registration currently writes to `users`; it must move to `pos_customers` with the shop-scoped document ID.
- Admin Orders, All Sales, and Dashboard currently issue unscoped queries. A locked tab is not a substitute for query/rules scoping.
- The temporary super-admin stock initializer and shop transfer UI/history are implemented in the client. The rule additions above are still required and have not been emulator-validated.
- `inStock` is now derived from global product total; product upload/edit no longer presents it as an independently writable attribute.

Until those gaps are closed and the emulator test plan passes, treat this ruleset as a review candidate only.

## Additional stock-read scoping for the Products print feature

The shop-admin print query must be limited to the assigned shop. Use the `canListStock()` replacement above; do not use the older helper below or the candidate's broad standalone `hasProductPermission("editStock")` list branch. Exact destination-document reads remain available to a stock editor for the transfer transaction as documented above.

```firestore
function canReadStock() {
  return isSuperAdmin()
    || (isShopAdmin()
      && (stockId.matches("^" + currentShopId() + "__.+$")
        || hasProductPermission("editStock")));
}

function canListStock() {
  return isSuperAdmin()
    || (isShopAdmin()
      && hasProductPermission("editStock")
      && resource.data.shopId == currentShopId());
}
```

Rules Playground cases: an `editStock` shop admin's `shop_stock` query with `where("shopId", "==", theirShopId)` is allowed; the same query for a different shop and an unfiltered collection query are denied. A direct get of a known destination stock document is allowed for the transfer, while a super-admin may query all stock. Catalogue-only printing must not issue a `shop_stock` request.

## Manual app test script for initialization, transfers, and print

Use a non-production project after applying and reviewing the rule updates. The app code itself makes no Firestore requests until an authorized user explicitly opens the relevant page or confirms an operation.

### Accounts and setup

Prepare:

- One super-admin account.
- A stock-only shop admin at Shop A (`products.editStock: true`, `editProduct: false`).
- A product-only shop admin at Shop A (`editProduct: true`, `editStock: false`).
- A stock-only shop admin at Shop B, to independently verify received stock and inbound history.
- Optionally, an admin at Shop A with both product permissions, to verify the combined permission path.
- Two active shops with `shop_directory` records, at least one product, and a known `products.stockQuantity`.

The two shop-admin accounts at Shop A are needed to compare stock-only versus product-only permissions. The Shop B account is needed to verify the receiving shop's view; a successful transfer itself needs only the source admin (or super-admin), not two simultaneous accounts.

### Initialization

1. Sign in as super admin and open **Admin → Initialize Stock**. Confirm the selected shop defaults to the active `isMain` shop, or to active `CBD` if there is no active main flag.
2. If the intended shop is not main, select it and choose **Set as main shop**. Verify there is exactly one active main shop before loading the preview.
3. Choose **Load initialization preview**. Verify product count, existing stock count, units to assign, two writes per new product, invalid product quantities, and the per-query read counts. Missing, negative, fractional, or non-numeric product totals are planned as zero and must be reviewed.
4. Pause POS sales at all shops. Check the confirmation box and choose **Confirm and initialize stock**. Verify processed count, batch progress, failures, and the final total comparison.
5. In the Console, verify each new `${shopId}__${productId}` record has `lastOperationType: "migration"` and `lastOperationId` equal to its `initial_stock` movement's document ID/`operationId`. Verify sum of all shop quantities per product equals its global `stockQuantity`; resolve mismatches before resuming sales.
6. Load the preview and run it again. Existing documents must be skipped; the run should report zero writes and must not overwrite stock.
7. With 401 missing products in a test dataset, confirm the preview plans batches of 200, 200, and 1 product (400, 400, and 2 writes). Do not use the initializer while POS is active; the checkbox is an operator acknowledgement, not a server-enforced POS lock.

### Shop transfers

1. As the Shop A stock-only admin, open Products and click a product row. Confirm source is fixed to Shop A, destination choices include active shops other than A, and the source quantity is displayed.
2. For a product with no Shop A stock document or zero quantity, confirm transfer entry and review are disabled with a reason. The product-only account must not see the stock panel or make stock reads.
3. Try a same-shop transfer, zero, negative, fractional, and quantity greater than source stock. Each must be blocked before confirmation. Try an inactive destination and confirm it is not selectable.
4. Enter a valid quantity and optional note. Check the before/after confirmation; cancel once and verify no writes. Confirm another transfer.
5. Verify the single transaction created/updated exactly five documents: source and destination `shop_stock`, one `stock_transfers` record, and two linked movement documents. Source and destination totals must change by equal/opposite amounts; the global product total must not change.
6. Open **Shop Transfers** as Shop A admin. Confirm outbound history, product/date filters, and that unrelated shops' records are not visible. As Shop B admin, confirm the same transfer appears as inbound and the Shop B quantity increased.
7. As super admin, select a different source/destination pair in the product stock modal, transfer a product, then filter the history by all shops and by each shop. Try the same invalid quantities and same-shop case.
8. In browser Network tools, verify a shop admin uses no collection-wide `shop_stock` query. The stock panel requests only the chosen product's source and destination document IDs; a shop admin's print query lists only their assigned `shopId`.

### Print regression

1. As the product-only admin, print a catalogue without stock columns and verify no `shop_stock` request is made.
2. As a stock admin, choose stock columns while the shop has no stock documents. Verify the dialog explains that stock initialization is needed and offers the catalogue fallback. With Hide zero stock off, the products remain visible with zero quantities; turn it on and verify the explicit empty state blocks printing until you untick it or remove the stock columns.
3. After initialization, verify the print notice is absent when stock records exist and the stock totals match the selected shop.

No manual test in this script was run as part of this code change. No Firestore data, Console rules, emulator, or Firebase tooling was accessed.
