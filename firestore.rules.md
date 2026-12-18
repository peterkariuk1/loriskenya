# Firestore rules deployment and access audit

## Deployment status

The canonical candidate below is ready for manual review and publication in Firebase Console. The Markdown ruleset is copied directly from `firestore.rules`.

## Complete ready-to-paste ruleset

```firestore
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null;
    }

    function userPath(uid) {
      return /databases/$(database)/documents/users/$(uid);
    }

    function currentUserPath() {
      return userPath(request.auth.uid);
    }

    function shopPath(shopId) {
      return /databases/$(database)/documents/shops/$(shopId);
    }

    function shopDirectoryPath(shopId) {
      return /databases/$(database)/documents/shop_directory/$(shopId);
    }

    function stockPath(shopId, productId) {
      return /databases/$(database)/documents/shop_stock/$(shopId + "__" + productId);
    }

    function movementPath(movementId) {
      return /databases/$(database)/documents/stock_movements/$(movementId);
    }

    function transferPath(transferId) {
      return /databases/$(database)/documents/stock_transfers/$(transferId);
    }

    function closurePath(shopId) {
      return /databases/$(database)/documents/shop_closures/$(shopId);
    }

    function closureItemPath(shopId, productId) {
      return /databases/$(database)/documents/shop_closures/$(shopId)/items/$(productId);
    }

    function orderPath(orderId) {
      return /databases/$(database)/documents/orders/$(orderId);
    }

    function productPath(productId) {
      return /databases/$(database)/documents/products/$(productId);
    }

    function isSuperAdmin() {
      return signedIn()
        && exists(currentUserPath())
        && get(currentUserPath()).data.role == "super_admin";
    }

    function currentShopId() {
      return get(currentUserPath()).data.shopId;
    }

    function isActiveShop(shopId) {
      return shopId is string
        && shopId.size() > 0
        && exists(shopPath(shopId))
        && get(shopPath(shopId)).data.active == true;
    }

    function isShopAdmin() {
      return signedIn()
        && exists(currentUserPath())
        && get(currentUserPath()).data.role == "admin"
        && get(currentUserPath()).data.shopId is string
        && get(currentUserPath()).data.shopId.size() > 0
        && isActiveShop(get(currentUserPath()).data.shopId);
    }

    function hasShopPermission(permission) {
      return isShopAdmin()
        && get(shopPath(currentShopId())).data.permissions.get(permission, false) == true;
    }

    function hasProductPermission(permission) {
      return isShopAdmin()
        && get(shopPath(currentShopId())).data.permissions.products.get(permission, false) == true;
    }

    function canEditStockFor(shopId) {
      return signedIn()
        && get(shopPath(shopId)).data.get("active", false) == true
        && (get(currentUserPath()).data.get("role", "") == "super_admin"
          || (get(currentUserPath()).data.get("role", "") == "admin"
            && get(currentUserPath()).data.get("shopId", "") == shopId
            && get(shopPath(shopId)).data.get("permissions", {})
              .get("products", {}).get("editStock", false) == true));
    }

    function validPermissions(permissions) {
      return permissions is map
        && permissions.keys().hasOnly(["dashboard", "offers", "customers", "orders", "products"])
        && permissions.keys().hasAll(["dashboard", "offers", "customers", "orders", "products"])
        && permissions.dashboard is bool
        && permissions.offers is bool
        && permissions.customers is bool
        && permissions.orders is bool
        && permissions.products is map
        && permissions.products.keys().hasOnly(["editStock", "editProduct"])
        && permissions.products.keys().hasAll(["editStock", "editProduct"])
        && permissions.products.editStock is bool
        && permissions.products.editProduct is bool;
    }

    function closurePlanMatchesAfter(shopId) {
      return existsAfter(closurePath(shopId))
        && getAfter(closurePath(shopId)).data.sourceShopId == shopId
        && getAfter(closurePath(shopId)).data.phase == "preparing";
    }

    function validShopData(shopId, data) {
      return data.keys().hasOnly([
          "name", "active", "isMain", "permissions", "createdAt", "updatedAt", "status"
        ])
        && data.keys().hasAll([
          "name", "active", "isMain", "permissions", "createdAt", "updatedAt"
        ])
        && data.name is string
        && data.name.size() > 0
        && data.name.size() <= 100
        && data.active is bool
        && data.isMain is bool
        && validPermissions(data.permissions)
        && data.createdAt is timestamp
        && data.updatedAt is timestamp
        && data.get("status", "active") in ["active", "closing"]
        && (
          data.get("status", "active") != "closing"
          || (!data.active && !data.isMain && closurePlanMatchesAfter(shopId))
        );
    }

    function validShopClosureCreate(shopId, closure) {
      return closure.keys().hasOnly([
          "sourceShopId", "sourceShopName", "option", "destinationShopId",
          "destinationShopName", "phase", "totalProducts", "totalUnits",
          "completedProducts", "createdBy", "createdByName", "createdAt", "updatedAt"
        ])
        && closure.keys().hasAll([
          "sourceShopId", "sourceShopName", "option", "destinationShopId",
          "destinationShopName", "phase", "totalProducts", "totalUnits",
          "completedProducts", "createdBy", "createdByName", "createdAt", "updatedAt"
        ])
        && isSuperAdmin()
        && closure.sourceShopId == shopId
        && closure.sourceShopName is string
        && closure.option in ["remove", "transfer"]
        && closure.phase == "preparing"
        && closure.totalProducts is int
        && closure.totalProducts >= 0
        && closure.totalUnits is int
        && closure.totalUnits >= 0
        && closure.completedProducts == 0
        && closure.createdBy == request.auth.uid
        && closure.createdByName is string
        && closure.createdAt is timestamp
        && closure.updatedAt is timestamp
        && existsAfter(shopPath(shopId))
        && getAfter(shopPath(shopId)).data.active == false
        && getAfter(shopPath(shopId)).data.status == "closing"
        && getAfter(shopPath(shopId)).data.isMain == false
        && existsAfter(shopDirectoryPath(shopId))
        && getAfter(shopDirectoryPath(shopId)).data.active == false
        && (
          (closure.option == "remove"
            && closure.destinationShopId == null
            && closure.destinationShopName == null)
          || (
            closure.option == "transfer"
            && closure.destinationShopId is string
            && closure.destinationShopId != shopId
            && closure.destinationShopName is string
            && isActiveShop(closure.destinationShopId)
          )
        );
    }

    function validShopClosureUpdate(shopId) {
      let data = request.resource.data;
      return isSuperAdmin()
        && data.keys().hasOnly([
          "sourceShopId", "sourceShopName", "option", "destinationShopId",
          "destinationShopName", "phase", "totalProducts", "totalUnits",
          "completedProducts", "createdBy", "createdByName", "createdAt",
          "updatedAt", "completedAt", "verification", "lastError"
        ])
        && data.diff(resource.data).affectedKeys().hasOnly([
          "phase", "totalProducts", "totalUnits", "completedProducts",
          "updatedAt", "completedAt", "verification", "lastError"
        ])
        && data.sourceShopId == shopId
        && data.sourceShopId == resource.data.sourceShopId
        && data.sourceShopName == resource.data.sourceShopName
        && data.option == resource.data.option
        && data.destinationShopId == resource.data.destinationShopId
        && data.destinationShopName == resource.data.destinationShopName
        && data.createdBy == resource.data.createdBy
        && data.createdAt == resource.data.createdAt
        && data.totalProducts is int
        && data.totalProducts >= 0
        && data.totalUnits is int
        && data.totalUnits >= 0
        && data.completedProducts is int
        && data.completedProducts >= 0
        && data.completedProducts <= data.totalProducts
        && (
          resource.data.phase == "preparing"
          || (
            data.totalProducts == resource.data.totalProducts
            && data.totalUnits == resource.data.totalUnits
          )
        )
        && (
          data.completedProducts == resource.data.completedProducts
          || data.completedProducts == resource.data.completedProducts + 1
        )
        && (
          resource.data.phase == "processing"
          || data.completedProducts == resource.data.completedProducts
        )
        && data.updatedAt is timestamp
        && data.phase in ["preparing", "processing", "finalizing", "complete"]
        && (data.phase != "finalizing" || data.completedProducts == data.totalProducts)
        && (data.phase != "complete" || data.completedProducts == data.totalProducts)
        && (
          data.phase == resource.data.phase
          || (resource.data.phase == "preparing" && data.phase == "processing")
          || (resource.data.phase == "processing" && data.phase == "finalizing")
          || (resource.data.phase == "finalizing" && data.phase == "complete")
        )
        && (!("lastError" in data) || (data.lastError is string && data.lastError.size() <= 1000))
        && (!("completedAt" in data) || data.completedAt is timestamp)
        && (!("verification" in data) || data.verification is map);
    }

    function validClosureItemCreate(shopId, productId, item) {
      return isSuperAdmin()
        && item.keys().hasOnly([
          "productId", "productName", "productImage", "quantity", "status",
          "sourceMovementId", "destinationMovementId", "transferId", "createdBy", "createdAt"
        ])
        && item.keys().hasAll([
          "productId", "productName", "productImage", "quantity", "status",
          "sourceMovementId", "destinationMovementId", "transferId", "createdBy", "createdAt"
        ])
        && item.productId == productId
        && item.productName is string
        && item.productImage is string
        && item.quantity is int
        && item.quantity > 0
        && item.status == "pending"
        && item.sourceMovementId is string
        && item.destinationMovementId is string
        && item.transferId is string
        && item.createdBy == request.auth.uid
        && item.createdAt is timestamp
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "preparing"
        && exists(stockPath(shopId, productId))
        && get(stockPath(shopId, productId)).data.quantity == item.quantity
        && exists(productPath(productId));
    }

    function validClosureItemUpdate(shopId, productId) {
      let data = request.resource.data;
      return isSuperAdmin()
        && resource.data.status == "pending"
        && data.status == "processed"
        && data.diff(resource.data).affectedKeys().hasOnly([
          "status", "sourceBefore", "sourceAfter", "destinationBefore",
          "destinationAfter", "productTotalBefore", "productTotalAfter", "processedAt"
        ])
        && data.productId == productId
        && data.productName == resource.data.productName
        && data.quantity == resource.data.quantity
        && data.sourceMovementId == resource.data.sourceMovementId
        && data.destinationMovementId == resource.data.destinationMovementId
        && data.transferId == resource.data.transferId
        && data.sourceBefore is int
        && data.sourceBefore == data.quantity
        && data.sourceAfter == 0
        && data.productTotalBefore is int
        && data.productTotalAfter is int
        && data.productTotalBefore >= data.productTotalAfter
        && data.processedAt is timestamp
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "processing"
        && (
          (
            get(closurePath(shopId)).data.option == "remove"
            && data.productTotalAfter == data.productTotalBefore - data.quantity
            && !("destinationBefore" in data)
            && !("destinationAfter" in data)
          )
          || (
            get(closurePath(shopId)).data.option == "transfer"
            && data.destinationBefore is int
            && data.destinationBefore >= 0
            && data.destinationAfter is int
            && data.destinationAfter == data.destinationBefore + data.quantity
            && data.productTotalAfter == data.productTotalBefore
          )
        );
    }

    function directoryMatchesAfter(shopId, name, active) {
      return existsAfter(shopDirectoryPath(shopId))
        && getAfter(shopDirectoryPath(shopId)).data.keys().hasOnly(["shopId", "name", "active"])
        && getAfter(shopDirectoryPath(shopId)).data.keys().hasAll(["shopId", "name", "active"])
        && getAfter(shopDirectoryPath(shopId)).data.shopId == shopId
        && getAfter(shopDirectoryPath(shopId)).data.name == name
        && getAfter(shopDirectoryPath(shopId)).data.active == active;
    }

    function validPosOrderForShop(orderData, shopId) {
      return orderData.orderMethod == "pos"
        && orderData.shopId == shopId
        && orderData.shopName is string
        && orderData.stockLines is map;
    }

    function posOrderAfterContains(orderId, shopId, productId, quantity) {
      return orderId is string
        && existsAfter(orderPath(orderId))
        && validPosOrderForShop(getAfter(orderPath(orderId)).data, shopId)
        && getAfter(orderPath(orderId)).data.stockLines.get(productId, 0) == quantity;
    }

    function adjustmentMovementAfterMatches(movementId, shopId, productId, beforeQty, afterQty) {
      let movement = getAfter(movementPath(movementId)).data;
      return movementId is string
        && movement.shopId == shopId
        && movement.productId == productId
        && movement.type in ["Restock/Add", "Remove/Correction"]
        && movement.previousQty == beforeQty
        && movement.newQty == afterQty
        && movement.change == afterQty - beforeQty;
    }

    function adjustmentProductTotalsMatch(productId, beforeTotal, afterTotal) {
      let beforeProduct = get(productPath(productId)).data;
      let afterProduct = getAfter(productPath(productId)).data;
      return beforeProduct.get("stockQuantity", 0) == beforeTotal
        && afterProduct.get("stockQuantity", 0) == afterTotal;
    }

    function stockResetMovementAfterMatches(movementId, shopId, productId, beforeQty) {
      return movementId is string
        && existsAfter(movementPath(movementId))
        && getAfter(movementPath(movementId)).data.operationId == movementId
        && getAfter(movementPath(movementId)).data.type == "stock_reset"
        && getAfter(movementPath(movementId)).data.shopId == shopId
        && getAfter(movementPath(movementId)).data.productId == productId
        && getAfter(movementPath(movementId)).data.previousQty == beforeQty
        && getAfter(movementPath(movementId)).data.newQty == 0
        && getAfter(movementPath(movementId)).data.change == 0 - beforeQty
        && getAfter(movementPath(movementId)).data.productTotalAfter
          == getAfter(movementPath(movementId)).data.productTotalBefore;
    }

    function validStockResetMovement(movementId, movement) {
      let stockRef = stockPath(movement.shopId, movement.productId);
      let productRef = productPath(movement.productId);
      return isSuperAdmin()
        && movement.operationId == movementId
        && movement.previousQty is number
        && movement.previousQty > 0
        && movement.newQty == 0
        && movement.change == 0 - movement.previousQty
        && movement.productTotalAfter == movement.productTotalBefore
        && exists(shopPath(movement.shopId))
        && existsAfter(stockRef)
        && getAfter(stockRef).data.shopId == movement.shopId
        && getAfter(stockRef).data.productId == movement.productId
        && getAfter(stockRef).data.quantity == 0
        && getAfter(stockRef).data.lastOperationType == "stock_reset"
        && getAfter(stockRef).data.lastOperationId == movementId
        && (
          (exists(productRef)
            && get(productRef).data.get("stockQuantity", 0) == movement.productTotalBefore
            && getAfter(productRef).data.get("stockQuantity", 0) == movement.productTotalAfter)
          || (!exists(productRef)
            && movement.productTotalBefore == 0
            && movement.productTotalAfter == 0)
        );
    }

    function validStockResetAfter(shopId, productId, previousQty, data) {
      return isSuperAdmin()
        && previousQty is number
        && previousQty > 0
        && data.quantity == 0
        && data.lastOperationType == "stock_reset"
        && stockResetMovementAfterMatches(
          data.lastOperationId, shopId, productId, previousQty
        );
    }

    function initialStockMovementAfterMatches(movementId, shopId, productId, quantity) {
      return movementId is string
        && existsAfter(movementPath(movementId))
        && getAfter(movementPath(movementId)).data.operationId == movementId
        && getAfter(movementPath(movementId)).data.type == "initial_stock"
        && getAfter(movementPath(movementId)).data.shopId == shopId
        && getAfter(movementPath(movementId)).data.productId == productId
        && getAfter(movementPath(movementId)).data.previousQty == 0
        && getAfter(movementPath(movementId)).data.newQty == quantity
        && getAfter(movementPath(movementId)).data.change == quantity;
    }

    function initialStockAfterMatches(movementId, shopId, productId, quantity) {
      return initialStockMovementAfterMatches(movementId, shopId, productId, quantity)
        && existsAfter(stockPath(shopId, productId))
        && getAfter(stockPath(shopId, productId)).data.shopId == shopId
        && getAfter(stockPath(shopId, productId)).data.productId == productId
        && getAfter(stockPath(shopId, productId)).data.quantity == quantity
        && getAfter(stockPath(shopId, productId)).data.lastOperationType == "migration"
        && getAfter(stockPath(shopId, productId)).data.lastOperationId == movementId
        && migrationProductTotalMatches(
          productId, getAfter(movementPath(movementId)).data.productTotalBefore
        )
        && getAfter(movementPath(movementId)).data.productTotalAfter
          == getAfter(movementPath(movementId)).data.productTotalBefore;
    }

    function migrationProductTotalMatches(productId, productTotal) {
      return exists(productPath(productId))
        && (
          (get(productPath(productId)).data.get("stockQuantity", 0) is int
            && get(productPath(productId)).data.get("stockQuantity", 0) == productTotal)
          || (!(get(productPath(productId)).data.get("stockQuantity", 0) is int)
            && productTotal == 0)
        );
    }

    function transferAfterMatchesStock(transferId, shopId, productId, previousQty, nextQty, operationType) {
      return transferId is string
        && existsAfter(transferPath(transferId))
        && getAfter(transferPath(transferId)).data.productId == productId
        && getAfter(transferPath(transferId)).data.quantity > 0
        && (
          (operationType == "transfer_out"
            && getAfter(transferPath(transferId)).data.fromShopId == shopId
            && getAfter(transferPath(transferId)).data.fromBefore == previousQty
            && getAfter(transferPath(transferId)).data.fromAfter == nextQty)
          ||
          (operationType == "transfer_in"
            && getAfter(transferPath(transferId)).data.toShopId == shopId
            && getAfter(transferPath(transferId)).data.toBefore == previousQty
            && getAfter(transferPath(transferId)).data.toAfter == nextQty)
        );
    }

    function validClosureStockAfter(shopId, productId, previousQty, data) {
        return isSuperAdmin()
          && data.quantity == 0
          && existsAfter(closurePath(shopId))
          && getAfter(closurePath(shopId)).data.phase == "processing"
          && getAfter(closurePath(shopId)).data.sourceShopId == shopId
          && existsAfter(closureItemPath(shopId, productId))
          && getAfter(closureItemPath(shopId, productId)).data.status == "processed"
          && getAfter(closureItemPath(shopId, productId)).data.quantity == previousQty
          && getAfter(closureItemPath(shopId, productId)).data.sourceAfter == 0
          && (
            (
              getAfter(closurePath(shopId)).data.option == "remove"
              && data.lastOperationType == "shop_closure"
              && data.lastOperationId
                == getAfter(closureItemPath(shopId, productId)).data.sourceMovementId
            )
            || (
              getAfter(closurePath(shopId)).data.option == "transfer"
              && data.lastOperationType == "transfer_out"
              && data.lastOperationId
                == getAfter(closureItemPath(shopId, productId)).data.transferId
            )
          );
    }

    function validStockRecord(stockId, shopId, productId, previousQty) {
      let data = request.resource.data;
      return data.keys().hasOnly([
          "shopId", "productId", "quantity", "updatedAt", "updatedBy",
          "lastOperationType", "lastOperationId"
        ])
        && data.keys().hasAll([
          "shopId", "productId", "quantity", "updatedAt", "updatedBy",
          "lastOperationType", "lastOperationId"
        ])
        && data.shopId == shopId
        && data.productId == productId
        && stockId == shopId + "__" + productId
        && data.quantity is number
        && data.quantity >= 0
        && data.updatedAt is timestamp
        && data.updatedBy == request.auth.uid
        && data.lastOperationType is string
        && data.lastOperationId is string
        && data.lastOperationId.size() > 0
        && (
          (data.lastOperationType == "sale"
            && (isSuperAdmin() || (isShopAdmin() && currentShopId() == shopId))
            && previousQty > data.quantity
            && posOrderAfterContains(data.lastOperationId, shopId, productId, previousQty - data.quantity))
          ||
          (data.lastOperationType == "adjustment"
            && canEditStockFor(shopId)
            && adjustmentMovementAfterMatches(data.lastOperationId, shopId, productId, previousQty, data.quantity))
          || (data.lastOperationType == "stock_reset"
            && validStockResetAfter(shopId, productId, previousQty, data))
          ||
          (data.lastOperationType in ["transfer_out", "transfer_in"]
            && isSuperAdmin()
            && transferAfterMatchesStock(
              data.lastOperationId, shopId, productId, previousQty, data.quantity, data.lastOperationType
            ))
          ||
          (data.lastOperationType == "migration"
            && isSuperAdmin()
            && get(shopPath(shopId)).data.isMain == true
            && previousQty == 0
            && initialStockMovementAfterMatches(data.lastOperationId, shopId, productId, data.quantity))
          ||
          (data.lastOperationType in ["shop_closure", "transfer_out"]
            && validClosureStockAfter(shopId, productId, previousQty, data))
        );
    }

    function validNewProductData(data) {
      return data.stockQuantity is number
        && data.stockQuantity == 0
        && data.inStock == false;
    }

    function validShopAdminProductStockDelta(productId) {
      let path = stockPath(currentShopId(), productId);
      let oldShopQty = exists(path) ? get(path).data.quantity : 0;
      let newShopQty = existsAfter(path) ? getAfter(path).data.quantity : 0;
      let oldProductQty = resource.data.get("stockQuantity", 0);
      return isShopAdmin()
        && hasProductPermission("editStock")
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          "stockQuantity", "inStock", "updatedAt"
        ])
        && request.resource.data.diff(resource.data).affectedKeys().hasAny(["stockQuantity"])
        && request.resource.data.stockQuantity is number
        && request.resource.data.stockQuantity >= 0
        && request.resource.data.inStock is bool
        && request.resource.data.inStock == (request.resource.data.stockQuantity > 0)
        && request.resource.data.updatedAt is timestamp
        && oldProductQty is number
        && (request.resource.data.stockQuantity - oldProductQty)
          == (newShopQty - oldShopQty);
    }

    function validSuperAdminReconcileWrite() {
      return isSuperAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          "stockQuantity", "inStock", "updatedAt"
        ])
        && request.resource.data.stockQuantity is number
        && request.resource.data.stockQuantity >= 0
        && request.resource.data.inStock is bool
        && request.resource.data.inStock == (request.resource.data.stockQuantity > 0)
        && request.resource.data.updatedAt is timestamp;
    }

    function validSuperAdminProductUpdate() {
      let changed = request.resource.data.diff(resource.data).affectedKeys();
      return isSuperAdmin()
        && (!changed.hasAny(["stockQuantity", "inStock"])
          || (request.resource.data.stockQuantity is number
            && request.resource.data.stockQuantity >= 0
            && request.resource.data.inStock is bool
            && request.resource.data.inStock == (request.resource.data.stockQuantity > 0)));
    }

    function validStockMovementData(movement) {
      return movement.keys().hasOnly([
          "shopId", "productId", "productName", "change", "previousQty", "newQty",
          "productTotalBefore", "productTotalAfter", "type", "note", "createdBy",
          "createdAt", "operationId", "shopName"
        ])
        && movement.keys().hasAll([
          "shopId", "productId", "productName", "change", "previousQty", "newQty",
          "productTotalBefore", "productTotalAfter", "type", "note", "createdBy",
          "createdAt", "operationId"
        ])
        && movement.shopId is string
        && movement.productId is string
        && movement.productName is string
        && movement.change is number
        && movement.previousQty is number
        && movement.previousQty >= 0
        && movement.newQty is number
        && movement.newQty >= 0
        && movement.change == movement.newQty - movement.previousQty
        && movement.productTotalBefore is number
        && movement.productTotalBefore >= 0
        && movement.productTotalAfter is number
        && movement.productTotalAfter >= 0
        && movement.type in [
          "Restock/Add", "Remove/Correction", "sale", "transfer_out", "transfer_in",
          "initial_stock", "shop_deleted_removed", "stock_reset"
        ]
        && (!("shopName" in movement) || movement.shopName is string)
        && movement.note is string
        && movement.note.size() <= 500
        && movement.createdBy == request.auth.uid
        && movement.createdAt is timestamp
        && movement.operationId is string
        && movement.operationId.size() > 0;
    }

    function validClosureRemovalMovement(movementId, movement) {
      let shopId = movement.shopId;
      let itemPathValue = closureItemPath(shopId, movement.productId);
      return isSuperAdmin()
        && movement.type == "shop_deleted_removed"
        && movement.operationId == movementId
        && exists(shopPath(shopId))
        && get(shopPath(shopId)).data.active == false
        && get(shopPath(shopId)).data.status == "closing"
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "processing"
        && get(closurePath(shopId)).data.option == "remove"
        && existsAfter(itemPathValue)
        && getAfter(itemPathValue).data.status == "processed"
        && getAfter(itemPathValue).data.sourceMovementId == movementId
        && movement.productId == getAfter(itemPathValue).data.productId
        && movement.change == 0 - getAfter(itemPathValue).data.quantity
        && movement.previousQty == getAfter(itemPathValue).data.quantity
        && movement.newQty == 0
        && movement.productTotalBefore == getAfter(itemPathValue).data.productTotalBefore
        && movement.productTotalAfter == getAfter(itemPathValue).data.productTotalAfter;
    }

    function validClosingShopTransferOut(movement) {
      let shopId = movement.shopId;
      let itemPathValue = closureItemPath(shopId, movement.productId);
      return isSuperAdmin()
        && movement.type == "transfer_out"
        && exists(shopPath(shopId))
        && get(shopPath(shopId)).data.active == false
        && get(shopPath(shopId)).data.status == "closing"
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "processing"
        && get(closurePath(shopId)).data.option == "transfer"
        && existsAfter(itemPathValue)
        && getAfter(itemPathValue).data.status == "processed"
        && getAfter(itemPathValue).data.transferId == movement.operationId;
    }

    function movementMatchesTransfer(movement, transferId, movementType, shopId, previousQty, nextQty) {
      return existsAfter(transferPath(transferId))
        && movement.operationId == transferId
        && movement.type == movementType
        && movement.shopId == shopId
        && movement.productId == getAfter(transferPath(transferId)).data.productId
        && movement.previousQty == previousQty
        && movement.newQty == nextQty
        && movement.change == nextQty - previousQty
        && movement.productTotalBefore == movement.productTotalAfter;
    }

    function validMovementCreate(movementId, movement) {
      return validStockMovementData(movement)
        && (
          (movement.type in ["Restock/Add", "Remove/Correction"]
            && canEditStockFor(movement.shopId))
          || isActiveShop(movement.shopId)
          || (movement.type == "stock_reset" && validStockResetMovement(movementId, movement))
          || validClosureRemovalMovement(movementId, movement)
          || validClosingShopTransferOut(movement)
        )
        && (
          (movement.type == "shop_deleted_removed"
            && validClosureRemovalMovement(movementId, movement))
          || (movement.type == "stock_reset"
            && validStockResetMovement(movementId, movement))
          ||
          (movement.type in ["Restock/Add", "Remove/Correction"]
            && movement.operationId == movementId
            && adjustmentMovementAfterMatches(
              movementId, movement.shopId, movement.productId, movement.previousQty, movement.newQty
            ))
            && adjustmentProductTotalsMatch(
              movement.productId, movement.productTotalBefore, movement.productTotalAfter
            )
            && movement.change == movement.productTotalAfter - movement.productTotalBefore
          ||
          (movement.type == "sale"
            && posOrderAfterContains(
              movement.operationId, movement.shopId, movement.productId, -movement.change
            )
            && movement.change < 0
            && movement.productTotalAfter
              == movement.productTotalBefore + movement.change
            && (isSuperAdmin() || (isShopAdmin() && currentShopId() == movement.shopId)))
          ||
          (movement.type == "transfer_out"
            && movementMatchesTransfer(
              movement, movement.operationId, "transfer_out", movement.shopId,
              movement.previousQty, movement.newQty
            )
            && isSuperAdmin())
          ||
          (movement.type == "transfer_in"
            && movementMatchesTransfer(
              movement, movement.operationId, "transfer_in", movement.shopId,
              movement.previousQty, movement.newQty
            )
            && isSuperAdmin())
          ||
          (movement.type == "initial_stock"
            && movement.operationId == movementId
            && isSuperAdmin()
            && get(shopPath(movement.shopId)).data.isMain == true
            && movement.previousQty == 0
            && movement.productTotalBefore == movement.productTotalAfter
            && migrationProductTotalMatches(movement.productId, movement.productTotalBefore)
            && initialStockAfterMatches(
              movementId, movement.shopId, movement.productId, movement.newQty
            ))
        );
    }

    function currentStockQuantity(shopId, productId) {
      return exists(stockPath(shopId, productId))
        ? get(stockPath(shopId, productId)).data.quantity
        : 0;
    }

    function validTransferRecord(transferId, transfer) {
      return transfer.keys().hasOnly([
          "productId", "productName", "fromShopId", "fromShopName", "toShopId",
          "toShopName", "quantity", "note", "createdBy", "createdByName", "createdAt",
          "fromBefore", "fromAfter", "toBefore", "toAfter", "fromMovementId", "toMovementId",
          "closureId"
        ])
        && transfer.keys().hasAll([
          "productId", "productName", "fromShopId", "fromShopName", "toShopId",
          "toShopName", "quantity", "note", "createdBy", "createdByName", "createdAt",
          "fromBefore", "fromAfter", "toBefore", "toAfter", "fromMovementId", "toMovementId"
        ])
        && transfer.productId is string
        && transfer.productName is string
        && transfer.fromShopId is string
        && transfer.fromShopName is string
        && transfer.toShopId is string
        && transfer.toShopName is string
        && transfer.fromShopId != transfer.toShopId
        && isActiveShop(transfer.toShopId)
        && (
          (!("closureId" in transfer) && isActiveShop(transfer.fromShopId))
          || (
            "closureId" in transfer
            && isSuperAdmin()
            && transfer.closureId == transfer.fromShopId
            && exists(closurePath(transfer.closureId))
            && get(closurePath(transfer.closureId)).data.phase == "processing"
            && get(closurePath(transfer.closureId)).data.option == "transfer"
            && get(closurePath(transfer.closureId)).data.destinationShopId == transfer.toShopId
            && exists(shopPath(transfer.fromShopId))
            && get(shopPath(transfer.fromShopId)).data.active == false
            && get(shopPath(transfer.fromShopId)).data.status == "closing"
            && existsAfter(closureItemPath(transfer.closureId, transfer.productId))
            && getAfter(closureItemPath(transfer.closureId, transfer.productId)).data.status == "processed"
            && getAfter(closureItemPath(transfer.closureId, transfer.productId)).data.transferId == transferId
            && getAfter(closureItemPath(transfer.closureId, transfer.productId)).data.quantity == transfer.quantity
          )
        )
        && exists(productPath(transfer.productId))
        && get(productPath(transfer.productId)).data.name == transfer.productName
        && get(shopPath(transfer.fromShopId)).data.name == transfer.fromShopName
        && get(shopPath(transfer.toShopId)).data.name == transfer.toShopName
        && transfer.quantity is int
        && transfer.quantity > 0
        && transfer.note is string
        && transfer.note.size() <= 500
        && transfer.createdBy == request.auth.uid
        && transfer.createdByName is string
        && transfer.createdAt is timestamp
        && transfer.fromBefore is int
        && transfer.fromBefore >= transfer.quantity
        && transfer.fromAfter is int
        && transfer.fromAfter == transfer.fromBefore - transfer.quantity
        && transfer.toBefore is int
        && transfer.toBefore >= 0
        && transfer.toAfter is int
        && transfer.toAfter == transfer.toBefore + transfer.quantity
        && transfer.fromMovementId is string
        && transfer.toMovementId is string
        && transfer.fromMovementId != transfer.toMovementId
        && isSuperAdmin()
        && exists(stockPath(transfer.fromShopId, transfer.productId))
        && get(stockPath(transfer.fromShopId, transfer.productId)).data.quantity == transfer.fromBefore
        && currentStockQuantity(transfer.toShopId, transfer.productId) == transfer.toBefore
        && existsAfter(stockPath(transfer.fromShopId, transfer.productId))
        && getAfter(stockPath(transfer.fromShopId, transfer.productId)).data.quantity == transfer.fromAfter
        && existsAfter(stockPath(transfer.toShopId, transfer.productId))
        && getAfter(stockPath(transfer.toShopId, transfer.productId)).data.quantity == transfer.toAfter
        && existsAfter(movementPath(transfer.fromMovementId))
        && getAfter(movementPath(transfer.fromMovementId)).data.operationId == transferId
        && getAfter(movementPath(transfer.fromMovementId)).data.type == "transfer_out"
        && getAfter(movementPath(transfer.fromMovementId)).data.shopId == transfer.fromShopId
        && getAfter(movementPath(transfer.fromMovementId)).data.productId == transfer.productId
        && getAfter(movementPath(transfer.fromMovementId)).data.previousQty == transfer.fromBefore
        && getAfter(movementPath(transfer.fromMovementId)).data.newQty == transfer.fromAfter
        && getAfter(movementPath(transfer.fromMovementId)).data.change == 0 - transfer.quantity
        && existsAfter(movementPath(transfer.toMovementId))
        && getAfter(movementPath(transfer.toMovementId)).data.operationId == transferId
        && getAfter(movementPath(transfer.toMovementId)).data.type == "transfer_in"
        && getAfter(movementPath(transfer.toMovementId)).data.shopId == transfer.toShopId
        && getAfter(movementPath(transfer.toMovementId)).data.productId == transfer.productId
        && getAfter(movementPath(transfer.toMovementId)).data.previousQty == transfer.toBefore
        && getAfter(movementPath(transfer.toMovementId)).data.newQty == transfer.toAfter
        && getAfter(movementPath(transfer.toMovementId)).data.change == transfer.quantity;
    }

    function allowedWebStatusTransition(previousStatus, nextStatus) {
      return previousStatus != nextStatus
        && nextStatus in ["confirmed", "processing", "shipped", "delivered", "cancelled"]
        && (
          (previousStatus == "pending"
            && nextStatus in ["confirmed", "processing", "shipped", "delivered", "cancelled"])
          || (previousStatus == "confirmed"
            && nextStatus in ["processing", "shipped", "delivered", "cancelled"])
          || (previousStatus == "processing"
            && nextStatus in ["shipped", "delivered", "cancelled"])
          || (previousStatus == "shipped"
            && nextStatus in ["delivered", "cancelled"])
        );
    }

    function validShopWebOrderUpdate() {
      return isShopAdmin()
        && hasShopPermission("orders")
        && resource.data.get("orderMethod", "website") != "pos"
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          "status", "updatedAt", "handledByShopId", "handledByShopName", "handledByUid"
        ])
        && allowedWebStatusTransition(
          resource.data.get("status", "pending"),
          request.resource.data.get("status", "")
        )
        && (
          !("handledByShopId" in resource.data)
          || resource.data.handledByShopId == currentShopId()
        )
        && request.resource.data.handledByShopId == currentShopId()
        && request.resource.data.handledByShopName
          == get(shopPath(currentShopId())).data.name
        && request.resource.data.handledByUid == request.auth.uid
        && request.resource.data.updatedAt is timestamp;
    }

    match /users/{userId} {
      allow get: if (signedIn() && request.auth.uid == userId) || isSuperAdmin();
      allow list: if isSuperAdmin();

      allow create: if signedIn()
        && request.auth.uid == userId
        && request.resource.data.keys().hasOnly([
          "firstName", "lastName", "email", "phone", "uid", "role", "createdAt", "updatedAt"
        ])
        && request.resource.data.keys().hasAll([
          "firstName", "lastName", "email", "phone", "uid", "role", "createdAt", "updatedAt"
        ])
        && request.resource.data.role == "customer"
        && request.resource.data.uid == userId
        && request.resource.data.firstName is string
        && request.resource.data.lastName is string
        && request.resource.data.email is string
        && request.resource.data.phone is string
        && request.resource.data.createdAt is timestamp
        && request.resource.data.updatedAt is timestamp;

      allow update: if (
          signedIn()
          && request.auth.uid == userId
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "firstName", "lastName", "phone", "updatedAt"
          ])
          && request.resource.data.firstName is string
          && request.resource.data.lastName is string
          && request.resource.data.phone is string
          && request.resource.data.updatedAt is timestamp
        )
        || (
          isSuperAdmin()
          && request.auth.uid != userId
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(["role", "shopId"])
          && request.resource.data.role in ["admin", "customer"]
          && (
            (request.resource.data.role == "customer"
              && !("shopId" in request.resource.data))
            || (request.resource.data.role == "admin"
              && request.resource.data.shopId is string
              && isActiveShop(request.resource.data.shopId))
          )
        );

      allow delete: if false;

      match /orders/{orderId} {
        allow get, list: if (signedIn() && request.auth.uid == userId) || isSuperAdmin();
        allow create: if signedIn() && request.auth.uid == userId;
        allow update: if (signedIn() && request.auth.uid == userId)
          || isSuperAdmin()
          || (
            hasShopPermission("orders")
            && get(orderPath(orderId)).data.handledByShopId == currentShopId()
            && get(orderPath(orderId)).data.userId == userId
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(["status", "updatedAt"])
            && request.resource.data.status == get(orderPath(orderId)).data.status
          );
        allow delete: if (signedIn() && request.auth.uid == userId) || isSuperAdmin();
      }
    }

    // Related shop and history query shapes are documented in firestore.rules.md and firestore.indexes.json.
    match /shops/{shopId} {
      allow get: if isSuperAdmin()
        || (isShopAdmin() && currentShopId() == shopId);
      allow list: if isSuperAdmin();
      allow create, update: if isSuperAdmin()
        && validShopData(shopId, request.resource.data)
        && directoryMatchesAfter(shopId, request.resource.data.name, request.resource.data.active);
      allow delete: if isSuperAdmin()
        && resource.data.isMain == false
        && resource.data.active == false
        && resource.data.status == "closing"
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "finalizing";
    }

    match /shop_directory/{shopId} {
      allow get, list: if isSuperAdmin() || hasProductPermission("editStock");
      allow create, update: if isSuperAdmin()
        && request.resource.data.keys().hasOnly(["shopId", "name", "active"])
        && request.resource.data.keys().hasAll(["shopId", "name", "active"])
        && request.resource.data.shopId == shopId
        && request.resource.data.name is string
        && request.resource.data.active is bool
        && existsAfter(shopPath(shopId))
        && getAfter(shopPath(shopId)).data.name == request.resource.data.name
        && getAfter(shopPath(shopId)).data.active == request.resource.data.active;
      allow delete: if isSuperAdmin()
        && exists(closurePath(shopId))
        && get(closurePath(shopId)).data.phase == "finalizing"
        && exists(shopPath(shopId))
        && get(shopPath(shopId)).data.status == "closing"
        && get(shopPath(shopId)).data.active == false;
    }

    match /shop_closures/{shopId} {
      allow get, list: if isSuperAdmin();
      allow create: if validShopClosureCreate(shopId, request.resource.data);
      allow update: if validShopClosureUpdate(shopId);
      allow delete: if false;

      match /items/{productId} {
        allow get, list: if isSuperAdmin();
        allow create: if validClosureItemCreate(shopId, productId, request.resource.data);
        allow update: if validClosureItemUpdate(shopId, productId);
        allow delete: if false;
      }
    }

    match /products/{productId} {
      allow get, list: if true;

      allow create: if (isSuperAdmin()
        && validNewProductData(request.resource.data))
        || (
          hasProductPermission("editProduct")
          && validNewProductData(request.resource.data)
          && request.resource.data.keys().hasOnly([
            "name", "quantities", "price", "description", "isBestSeller", "gender",
            "category", "image", "fileName", "createdAt", "vec", "vecVersion",
            "vecUpdatedAt", "stockQuantity", "inStock"
          ])
        );

      allow update: if validShopAdminProductStockDelta(productId)
        || validSuperAdminReconcileWrite()
        || validSuperAdminProductUpdate()
        || (
          hasProductPermission("editProduct")
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "name", "quantities", "price", "description", "isBestSeller", "gender",
            "category", "image", "fileName", "vec", "vecVersion", "vecUpdatedAt", "updatedAt"
          ])
        );

      allow delete: if isSuperAdmin();
    }

    match /orders/{orderId} {
      allow create: if signedIn()
        && request.resource.data.get("userId", "") == request.auth.uid
        && (!("orderMethod" in request.resource.data) || request.resource.data.orderMethod != "pos");
      allow create: if request.resource.data.get("userId", "") == "guest"
        && request.resource.data.get("orderMethod", "") != "pos";
      allow create: if validPosOrderForShop(
          request.resource.data,
          request.resource.data.shopId
        )
        && isActiveShop(request.resource.data.shopId)
        && (isSuperAdmin()
          || (isShopAdmin() && request.resource.data.shopId == currentShopId()));

      allow get: if isSuperAdmin()
        || (signedIn() && resource.data.get("userId", "") == request.auth.uid)
        || (
          isShopAdmin()
          && resource.data.get("orderMethod", "") == "pos"
          && resource.data.shopId == currentShopId()
        )
        || (
          hasShopPermission("orders")
          && resource.data.handledByShopId == currentShopId()
        );
      allow list: if isSuperAdmin()
        || (signedIn() && resource.data.get("userId", "") == request.auth.uid)
        || (
          isShopAdmin()
          && resource.data.get("orderMethod", "") == "pos"
          && resource.data.shopId == currentShopId()
        )
        || (
          hasShopPermission("orders")
          && resource.data.handledByShopId == currentShopId()
        );

      allow update: if isSuperAdmin()
        || (
          isShopAdmin()
          && resource.data.get("orderMethod", "") == "pos"
          && resource.data.shopId == currentShopId()
          && request.resource.data.shopId == currentShopId()
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(["reviewLinkIncluded"])
          && request.resource.data.reviewLinkIncluded == true
        )
        || validShopWebOrderUpdate();
      allow delete: if isSuperAdmin();
    }

    match /pos_customers/{customerId} {
      function validCustomerData(data, shopId) {
        return data.keys().hasOnly([
            "shopId", "shopName", "name", "phone", "notes", "createdBy", "createdAt", "updatedAt"
          ])
          && data.keys().hasAll([
            "shopId", "shopName", "name", "phone", "createdBy", "createdAt", "updatedAt"
          ])
          && data.shopId == shopId
          && isActiveShop(shopId)
          && data.shopName is string
          && data.shopName == get(shopPath(shopId)).data.name
          && data.name is string
          && data.name.size() > 0
          && data.name.size() <= 120
          && data.phone is string
          && data.phone.matches("^0[17][0-9]{8}$")
          && customerId == shopId + "__" + data.phone
          && (!("notes" in data) || (data.notes is string && data.notes.size() <= 500))
          && data.createdBy is string
          && data.createdAt is timestamp
          && data.updatedAt is timestamp;
      }

      allow get: if isSuperAdmin()
        || (hasShopPermission("customers")
          && customerId.matches("^" + currentShopId() + "__0[17][0-9]{8}$"));
      allow list: if isSuperAdmin()
        || (hasShopPermission("customers") && resource.data.shopId == currentShopId());
      allow create: if (
          isSuperAdmin()
          || (hasShopPermission("customers") && request.resource.data.shopId == currentShopId())
        )
        && validCustomerData(request.resource.data, request.resource.data.shopId)
        && request.resource.data.createdBy == request.auth.uid;
      allow update: if (
          isSuperAdmin()
          || (hasShopPermission("customers") && resource.data.shopId == currentShopId())
        )
        && request.resource.data.shopId == resource.data.shopId
        && request.resource.data.phone == resource.data.phone
        && request.resource.data.createdBy == resource.data.createdBy
        && request.resource.data.createdAt == resource.data.createdAt
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(["name", "notes", "updatedAt"])
        && validCustomerData(request.resource.data, resource.data.shopId);
      allow delete: if false;
    }

    match /shop_stock/{stockId} {
      function canReadStock(stockId) {
        return isSuperAdmin()
          || (isShopAdmin()
            && hasProductPermission("editStock")
            && (
              stockId.matches("^" + currentShopId() + "__.+$")
              || resource.data.get("shopId", "") == currentShopId()
            ));
      }

      function canListStock() {
        return isSuperAdmin()
          || (isShopAdmin()
            && resource.data.shopId == currentShopId());
      }

      allow get: if canReadStock(stockId);
      allow list: if canListStock();
      allow create: if request.resource.data.shopId is string
        && request.resource.data.productId is string
        && validStockRecord(stockId, request.resource.data.shopId, request.resource.data.productId, 0)
        && (
          request.resource.data.lastOperationType == "adjustment"
          || isActiveShop(request.resource.data.shopId)
        );
      allow update: if resource.data.shopId is string
        && resource.data.productId is string
        && request.resource.data.shopId == resource.data.shopId
        && request.resource.data.productId == resource.data.productId
        && validStockRecord(stockId, resource.data.shopId, resource.data.productId, resource.data.quantity)
        && (
          request.resource.data.lastOperationType == "adjustment"
          || isActiveShop(resource.data.shopId)
          || validStockResetAfter(
            resource.data.shopId, resource.data.productId, resource.data.quantity, request.resource.data
          )
          || validClosureStockAfter(
            resource.data.shopId, resource.data.productId, resource.data.quantity, request.resource.data
          )
        );
      allow delete: if isSuperAdmin()
        && resource.data.shopId is string
        && exists(closurePath(resource.data.shopId))
        && get(closurePath(resource.data.shopId)).data.phase == "finalizing"
        && exists(shopPath(resource.data.shopId))
        && get(shopPath(resource.data.shopId)).data.active == false
        && get(shopPath(resource.data.shopId)).data.status == "closing";
    }

    match /stock_movements/{movementId} {
      allow get, list: if isSuperAdmin()
        || (
          isShopAdmin()
          && resource.data.shopId == currentShopId()
          && (hasProductPermission("editStock") || hasShopPermission("dashboard"))
        );
      allow create: if validMovementCreate(movementId, request.resource.data);
      allow update, delete: if false;
    }

    match /stock_transfers/{transferId} {
      allow get, list: if isSuperAdmin();
      allow create: if validTransferRecord(transferId, request.resource.data);
      allow update, delete: if false;
    }

    match /offers/{offerId} {
      allow read: if true;
      allow create, update, delete: if isSuperAdmin() || hasShopPermission("offers");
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
        && request.resource.data.emailNormalized.matches(".+@.+\\..+")
        && emailId == request.resource.data.emailNormalized;
      allow read, delete: if isSuperAdmin();
    }
  }
}
```

## Shop transfers, stock history, and All Sales query requirements

### Rules Playground cases

Use a signed-in super-admin user document (`users/{uid}` with `role: "super_admin"`) and the following queries. List operations evaluate each returned document against the rules.

| Actor | Operation | Path | Body | Expected |
| --- | --- | --- | --- | --- |
| Super admin | list `active == true`, ordered by `name` | `/shop_directory` | — | Allow |
| Super admin | list ordered by `name` | `/shops` | — | Allow |
| Super admin | list `productId == "product-a"`, ordered by `createdAt desc` | `/stock_movements` | — | Allow |
| Super admin | list `productId == "product-a"` and `shopId == "shop-a"`, ordered by `createdAt desc` | `/stock_movements` | — | Allow |
| Super admin | list `orderMethod == "pos"` (sort by `createdAt desc` in the app) | `/orders` | — | Allow |
| Shop admin | list all shops | `/shops` | — | Deny |
| Shop admin | list all POS orders | `/orders` | — | Deny |

### Composite indexes and Firebase Console steps

Create these collection-scope composite indexes in **Firebase Console → Firestore Database → Indexes → Composite → Create index**, then wait for each status to become **Enabled**. Matching definitions are also in `firestore.indexes.json`.

| Collection | Fields, in order | Supports |
| --- | --- | --- |
| `shop_directory` | `active` Ascending, `name` Ascending | Active shop selection for transfer |
| `stock_movements` | `productId` Ascending, `createdAt` Descending, `__name__` Descending | Super-admin product stock history across shops; this is the exact shape in the current Firebase error link |
| `stock_movements` | `productId` Ascending, `shopId` Ascending, `createdAt` Descending, `__name__` Descending | Shop-scoped product stock history |
| `orders` | `shopId` Ascending, `orderMethod` Ascending, `createdAt` Descending | Shop-scoped All Sales |
| `stock_transfers` | `fromShopId` Ascending, `createdAt` Descending | Transfer history filtered by source shop |
| `stock_transfers` | `toShopId` Ascending, `createdAt` Descending | Transfer history filtered by destination shop |

Super-admin All Sales now filters orders by `orderMethod` and sorts the matching documents in the app, so it uses the single-field index and does not require an `orderMethod` + `createdAt` composite. Shop-scoped All Sales keeps its server-side sort and uses the listed composite. For date-filtered transfer history, follow the exact missing-index link shown by Firestore; the range constraint on `createdAt` can require a date-specific composite. The stock-transfer write transaction itself performs no query and requires no index. The active shop selection query is the query behind “Could not load active shops”; until its index is enabled the shop selectors and quantity field remain unavailable.

Firestore automatically appends `__name__` to each composite index using the direction of its last ordered field. It is therefore intentionally omitted from `firestore.indexes.json`; for the stock history query, that implicit direction is descending as shown in the missing-index link. Repeated fields across separate composites support different query shapes and are not duplicate indexes.

### Access-call counts

Loading the active directory is 1 client query; loading the super-admin shop list is 1 client query. Each query costs 0 client document reads if it returns no documents, otherwise one document read per returned document. Stock history is 1 client query, with one document read per returned movement. All Sales is 1 orders query for a shop admin and 2 queries for a super admin (POS orders plus the shop-name lookup); each returned document counts as one read. The super-admin POS query sorts the returned order documents locally. The transfer confirmation transaction performs 2 client reads (source and destination `shop_stock`) and 5 writes (source and destination stock, one transfer record, and two movements). It has no query/index dependency. Rules may make repeated document access calls while validating the transaction; Firestore allows at most 10 rule document access calls per write and 20 across the transaction, with repeated paths eligible for caching.

Rules publication remains manual. Do not use Firebase CLI or edit rules in the Firebase Console as part of this change.
## Access audit for shop customers and inventory totals

### Rules Playground cases

Use an authenticated user document and active shop document in the Playground context. For shop-admin cases, set `users/{uid}` to `{ role: "admin", shopId: "shop-a" }`, and `shops/shop-a.active` to `true`.

| Actor | Operation | Path | Body | Expected |
| --- | --- | --- | --- | --- |
| Shop admin with `shops/shop-a.permissions.customers == true` | list (query `shopId == "shop-a"`) | `/pos_customers` | — | Allow |
| Shop admin with customers permission false | list (same query) | `/pos_customers` | — | Deny |
| Shop admin with customers permission true | get a missing document for this shop | `/pos_customers/shop-a__0712345678` | — | Allow |
| Shop admin with customers permission true | get a customer document for another shop | `/pos_customers/shop-b__0712345678` | — | Deny |
| Shop admin with customers permission true | create | `/pos_customers/shop-a__0712345678` | `{ shopId: "shop-a", shopName: "Shop A", name: "Test Customer", phone: "0712345678", createdBy: "uid", createdAt: timestamp, updatedAt: timestamp }` | Allow |
| Shop admin with customers permission false | create (same path/body) | `/pos_customers/shop-a__0712345678` | Same body | Deny |
| Shop admin with customers permission true | create in another shop | `/pos_customers/shop-b__0712345678` | Body `shopId: "shop-b"`, matching active Shop B name | Deny |
| Super admin | list / create / update | `/pos_customers/{customerId}` | Valid customer document | Allow |
| Unauthenticated user | list / create | `/pos_customers` | Any | Deny |

For positive create tests, use timestamp values for both time fields and a matching active shop name; server timestamp sentinels resolve to timestamps at commit. A query without the `shopId == "shop-a"` constraint is expected to be denied to a shop admin because rules are not filters.
### Stock adjustment read cases

| Actor | Operation | Path | Body | Expected |
| --- | --- | --- | --- | --- |
| Active shop admin with `products.editStock == true` | get, document exists | `/shop_stock/shop-a__product-a` | Existing record belongs to `shop-a` | Allow |
| Active shop admin with `products.editStock == true` | get, document missing (new zero-stock row) | `/shop_stock/shop-a__product-a` | — | Allow; the deterministic shop-prefixed ID is checked before reading `resource.data` |
| Active shop admin with `products.editStock == true` | get another shop's document | `/shop_stock/shop-b__product-a` | — | Deny |
| Active shop admin with `products.editStock == false` | get own shop document | `/shop_stock/shop-a__product-a` | — | Deny |
| Active shop admin with `products.editStock == true` | list | `/shop_stock` | Query `shopId == "shop-a"` | Allow |
| Active shop admin with `products.editStock == true` | list | `/shop_stock` | Query `shopId == "shop-b"` | Deny |

### Stock adjustment transaction cases

Use an active shop admin with `users/uid = { role: "admin", shopId: "shop-a" }`, `shops/shop-a.active == true`, and `shops/shop-a.permissions.products.editStock == true`. The transaction atomically updates the product aggregate, creates the deterministic shop stock record, and creates its matching movement.

| Actor | Operation | Path | Body | Expected |
| --- | --- | --- | --- | --- |
| Active shop admin with stock permission | transaction update + create + create | `/products/product-a`, `/shop_stock/shop-a__product-a`, `/stock_movements/movement-a` | Existing product has no `stockQuantity`; set product `stockQuantity: 2`, `inStock: true`, `updatedAt: timestamp`; create stock `{ shopId: "shop-a", productId: "product-a", quantity: 2, updatedAt: timestamp, updatedBy: "uid", lastOperationType: "adjustment", lastOperationId: "movement-a" }`; create matching movement with `previousQty: 0`, `newQty: 2`, `change: 2`, `productTotalBefore: 0`, `productTotalAfter: 2`, `type: "Restock/Add"`, `operationId: "movement-a"`, `createdBy: "uid"`, and timestamp fields | Allow; a missing product aggregate is treated as zero |
| Active shop admin with stock permission | transaction as above, but movement `productTotalBefore: 1` | Same paths | Mismatched prior aggregate | Deny |
### Super-admin zero-stock reset cases

For these cases, authenticate as a super admin and prepare an atomic transaction with an existing product document, a stock document, and its matching movement document.

| Actor | Operation | Path | Body | Expected |
| --- | --- | --- | --- | --- |
| Super admin | transaction update + create movement | `/shop_stock/inactive-shop__product-a` and `/stock_movements/{movementId}` | Set the existing stock row quantity to `0`, `lastOperationType: "stock_reset"`, and `lastOperationId: movementId`; create a matching movement with the prior positive quantity, `newQty: 0`, negative `change`, and unchanged product aggregate totals | Allow, including for an inactive shop |
| Shop admin, even with stock permission | transaction update + create movement | Same paths and body | Same zero reset | Deny; reset is super-admin only |
| Super admin | transaction update + create movement | Same paths | Movement quantity, ID, shop, or product does not match the stock row | Deny |
| Super admin | create reset movement only | `/stock_movements/{movementId}` | No corresponding `getAfter` zeroed stock row | Deny |

A one-product add/remove transaction performs **2 client reads** (`products/{productId}` and the deterministic shop stock document) and **3 writes** (product aggregate, shop stock, movement). It is a transaction, not a batch. Rules validate at most **5 distinct document paths** across the transaction: the user, shop, product, deterministic stock row, and matching movement. Existing stock-document gets are allowed by their stored `shopId`; gets for missing zero-stock rows are authorized by the deterministic shop-prefixed ID. Repeated calls to the same document may be cached; Firestore allows at most **10 rule access calls per write** and **20 across the transaction**. No composite index is required for these direct document reads/writes.

### Composite indexes and Firebase Console steps

No composite index is needed for customer queries (`pos_customers.shopId`), product lists ordered only by name, or the reset tool’s full collection scans and direct document transactions. The app has these compound query shapes; create the listed indexes if Firebase returns a missing-index link:

1. In Firebase Console, open **Firestore Database → Indexes → Composite → Create index**. Collection `orders`, fields `shopId` **Ascending** and `orderMethod` **Ascending**, query scope **Collection**. This supports the customer page sales-history query.
2. For **POS Sales Today**, create `orders` with `orderMethod` **Ascending**, `shopId` **Ascending**, and `createdAt` **Ascending**, scope **Collection**. This supports the shop dashboard date range query; Firebase’s missing-index link may show the equality fields in this order.
3. For **All Sales** and **Recent Orders**, create `orders` with `orderMethod` **Ascending**, `shopId` **Ascending**, and `createdAt` **Descending**, scope **Collection**. This supports shop POS history queries and the dashboard limit query.
4. Create `stock_movements`: `shopId` **Ascending**, `createdAt` **Descending**, scope **Collection**. This supports shop dashboard activity and must be **Enabled** before retrying.
5. Create `stock_movements`: `productId` **Ascending**, `createdAt` **Descending**, scope **Collection**. This supports all-shop product movement history.
6. Create `stock_movements`: `productId` **Ascending**, `shopId` **Ascending**, `createdAt` **Descending**, scope **Collection**. This supports shop-scoped product movement history.
7. Create `stock_transfers`: `fromShopId` **Ascending**, `createdAt` **Descending**, scope **Collection**, and repeat with `toShopId` **Ascending**, `createdAt` **Descending**. If users filter transfers by a date range, add `createdAt` **Ascending** after the shop field in each index and follow the exact missing-index link Firebase returns.

In each case, select **Create** and wait for the index status to become **Enabled** before retrying. Equality filters are ascending; the timestamp sort is descending. Firestore may suggest an equivalent index from its error link; use that suggestion if it differs for a specific range query.

### Access-call counts

Customer create performs one direct duplicate-check read followed by one direct write; customer edits use one direct write. A stock reset transaction performs 2 client reads (`shop_stock` and `products`) and 2 writes (`shop_stock` and `stock_movements`). Its rules inspect at most 3 distinct paths for the stock update (user, shop, movement) and 4 for the movement create (user, shop, stock, product), with repeated rule reads subject to caching; total worst case is 7 path accesses, below the transaction-wide 20-call limit. Aggregate reconciliation uses batches of at most 400 product writes, one client write per mismatched product, and one shared super-admin user-document path for authorization. The reset preview and verification each read the product and full shop-stock collections once.

### Inventory quantity interpretation

`shop_stock/{shopId}__{productId}.quantity` is the shop's authoritative quantity. `products/{productId}.stockQuantity` and `inStock` are the cross-shop aggregate used by the storefront and super-admin totals. If shop quantities were reset outside the stock transaction flow, the aggregate can drift. As super admin, use the **Reconcile stock totals** preview, inspect each shop breakdown, then confirm reconciliation; it recomputes the aggregate from all `shop_stock` records, including inactive shops.

`firestore.rules` remains the canonical ruleset; this fenced copy is generated from it and is ready to paste into Firebase Console. Rules publication remains manual. No Firebase CLI, Console, emulator, or Firestore data operation was used.
