# Firestore multi-shop rules and deployment runbook

## Status

[`firestore.rules`](./firestore.rules) is the complete, local multi-shop candidate. It has not been published or validated with the Firestore emulator/compiler. No Firestore data has been read or changed by this work.

Do not publish this ruleset before the POS, stock adjustment, customer, transfer, and shop-scoped query changes are ready. The current UI does not yet write all of the linkage fields required below, and its unscoped queries will be rejected for shop-admin accounts. The immediate Checkpoint A test should cover role loading, shop management, and locked-tab behavior only; do not ring sales or change stock under these candidate rules.

## Collections and invariants

| Collection | Access and invariant |
|---|---|
| `users/{uid}` | A user may create only their own customer profile without `shopId`; self-updates cannot change `role` or `shopId`. Only a super-admin can list users or assign another user as a shop admin/customer. |
| `shops/{shopId}` | Super-admin manages documents. A shop admin may read only their active assigned shop. Shop updates and the matching `shop_directory` update must be atomic. |
| `shop_directory/{shopId}` | Minimal `shopId`, `name`, and `active` fields. Super-admin or stock-edit permission can read it; only super-admin writes it. |
| `products/{productId}` | Public reads. Product detail writes require `editProduct`; stock/availability writes must be linked to an authorized sale or adjustment. New products start at zero stock and `inStock: false`. |
| `shop_stock/{shopId}__{productId}` | Stock quantity is shop-scoped and non-negative. Creates/updates must be linked to a POS order, adjustment movement, transfer, or super-admin migration. Documents are never deleted. |
| `stock_movements/{movementId}` | Append-only. Adjustment and transfer records are linked to their stock/product/transfer writes; a sale movement, when written, is checked against its order. Reads are shop-scoped for shop admins. |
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
- Stock movement: shop/product identifiers, local and total before/after values, operation type/id, timestamp, and authenticated `createdBy`.
- Transfer record: source/destination shop IDs and names, product, quantity, before/after values, creator, and IDs for both movement records. All transfer writes must be in one Firestore transaction/batch.
- Shop and directory writes: `shops/{shopId}` and its matching minimal `shop_directory/{shopId}` document must be committed together.

The client must not be allowed to set role, shop assignment, shop permissions, or stock quantities without the linked write checks above. Rules validate each supplied sale stock write, but cannot iterate the order's product map to prove every listed item was decremented or that a movement was written for every product. A shop admin with a modified client can therefore create an incomplete POS order/ledger. The rules also do not make a browser-computed POS price, discount, tax, or payment receipt authoritative; without a trusted backend, completeness and price integrity remain client-trust risks.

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
| `shop_directory` | `active ASC`, `name ASC` if the transfer selector filters active shops and sorts by name |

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
| Shop admin without `editStock` reads another shop's stock | Deny |
| Shop admin with `editStock` reads destination shop stock/directory for a transfer | Allow; writes remain source-shop constrained |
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
6. Super-admin migration creates main-shop stock records with operation type `migration`; test zero-stock products and repeat attempts.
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
- The shop transfer UI/transaction and migration tool are not implemented.
- `inStock` is now derived from global product total; product upload/edit no longer presents it as an independently writable attribute.

Until those gaps are closed and the emulator test plan passes, treat this ruleset as a review candidate only.

## Additional stock-read scoping for the Products print feature

The current `firestore.rules` draft's `canReadStock()` and `canListStock()` helpers grant any shop admin with `editStock` access to other shops' `shop_stock` documents. That is broader than the print feature's permission model. Do not edit `firestore.rules` as part of this feature; publish the following replacement helper bodies yourself when updating the rules:

```firestore
function canReadStock() {
  return isSuperAdmin()
    || (isShopAdmin() && resource.data.shopId == currentShopId());
}

function canListStock() {
  return isSuperAdmin()
    || (isShopAdmin() && resource.data.shopId == currentShopId());
}
```

Rules Playground cases: an `editStock` shop admin's `shop_stock` query with `where("shopId", "==", theirShopId)` is allowed; the same query for a different shop and an unfiltered collection query are denied. A direct get of another shop's stock document is denied. A super-admin may query all `shop_stock` documents and get a document from any shop. Do not deploy the print feature with the broader helper behavior if shop-admin stock isolation is required.
