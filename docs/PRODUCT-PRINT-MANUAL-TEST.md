# Products print feature: manual test script

## Test setup

Use a non-production project with already-configured test users and product/stock data. Do not add or modify Firestore documents for these tests; the print flow should only read data. Use two active shops with products that have positive stock, zero stock, and no `shop_stock` document. Have a long enough catalogue to span multiple printed pages.

Required account profiles:

1. Shop admin with `editProduct: true`, `editStock: false`.
2. Shop admin with `editProduct: false`, `editStock: true`.
3. Shop admin with both permissions.
4. Shop admin with neither product permission.
5. Super admin.

For the cross-shop isolation check, assign two of the shop-admin accounts to different shops. Each print run uses one signed-in account; only comparing behavior between shops needs two accounts.

The pre-confirmation count uses the product list already loaded on the Products page. If stock/shop columns are selected, the dialog queries only the permitted stock scope and reuses those stock results for printing; confirming the print refreshes the product collection. Closing the dialog clears its temporary stock cache.

## Checks

1. **Product-only account**
   - Open Admin > Products and select **Print**.
   - Confirm there is no shop selector, stock checkbox, or shop-location checkbox.
   - Print with the default options. The PDF contains product name, category and gender (category and gender appear under the product name), plus price; it contains no stock values or shop names.
   - In DevTools Network, confirm this print makes no `shop_stock` request.

2. **Stock-only account**
   - Open **Print options**. Confirm the assigned shop is shown as fixed and there is no shop selector.
   - Confirm stock and the fixed shop location are included by default, while **Hide products with zero stock** is off by default. Missing records appear as zero.
   - Turn on **Hide products with zero stock** and print again. Confirm zero-stock products are removed, with a specific explanation if that leaves no rows; every remaining row still names only the assigned shop.
   - In DevTools Network, inspect the `shop_stock` query: it must include `shopId == <assigned shop id>`. It must not be unfiltered or request another shop.

3. **Account with both product permissions**
   - Repeat the stock-only checks. Confirm the account can open Products and print, but the stock output remains restricted to its assigned shop.

4. **Account with neither product permission**
   - Confirm the Products page is locked and there is no Print button.

5. **Super admin: All shops and one shop**
   - Open Print options and confirm the selector offers **All shops** and individual shops.
   - Print **All shops** with stock enabled. Confirm each existing shop-stock document produces one product/shop row, the shop name identifies the row, zero quantities are shown by default, and products with no stock document do not produce cross-product zero rows.
   - Turn on **Hide products with zero stock**. Confirm stored zero-quantity documents are removed, but products without a stock document still do not create rows. If the query returns no documents, confirm the missing-stock warning and catalogue-only option are shown.
   - Select one shop and print. Confirm the scope names that shop, the query is constrained by its `shopId`, and a missing product/shop stock document is treated as zero when zeroes are shown.

6. **Grouping and pagination**
   - With a sufficiently long catalogue, select both **Gender** and **Product type**.
   - Confirm the top-level order is Men's products, Women's products, Unisex products, then Other; categories follow the app's configured order, then unknown categories alphabetically, with missing categories under Uncategorized.
   - Print enough rows for multiple pages. Confirm table headers repeat, rows do not split, and group headings are not stranded at page bottoms where the browser supports the print CSS.
   - Enable **Start each top-level group on a new page** and confirm each subsequent top-level group starts on a new page.

7. **Minimal columns**
   - As a product-only account, turn off Price and print. Confirm the table contains only Product, with category and gender retained as product metadata.
   - As a super admin, turn off optional columns and confirm the product-only layout does not fetch `shop_stock`.

8. **Empty result**
   - Use a stock scope whose products are all zero or missing stock, with **Hide products with zero stock** enabled.
   - Confirm the dialog reports that no products match and the browser print dialog does not open.

9. **Read counts and cross-shop isolation**
   - For each successful print, compare the dialog's read summary with the product and stock documents returned. Super-admin prints also read the shop list for the selector when Print options opens.
   - Sign in as a shop admin assigned to Shop A, clear the Network log, and print. Confirm the stock query is filtered to Shop A. Sign in separately as a shop admin assigned to Shop B and repeat; the query must be filtered to Shop B. No shop-admin request should list all stock or request the other shop's stock.

## Two-account note

Each individual print test requires only the account being tested. The permission matrix uses five distinct profiles (or equivalent permission changes between runs). The cross-shop comparison uses two shop-admin accounts assigned to different shops; these can be reused from the permission matrix.
