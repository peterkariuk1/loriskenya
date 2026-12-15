# Firestore rules deployment and access audit

## Deployment status

`firestore.rules` is the canonical candidate; the fenced ruleset below is generated directly from that file and is ready to paste into Firebase Console. It has not been published or compiled in an emulator. This work has not used Firebase CLI, connected to Firestore, or changed Firestore data.

Do not publish until the access-audit findings marked **Denied** or **Not covered** are resolved or explicitly accepted. The strict rules intentionally do not make a legacy/unscoped operation work by granting wider access.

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
      return isSuperAdmin()
        || (isShopAdmin()
          && currentShopId() == shopId
          && hasProductPermission("editStock"));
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
      return movementId is string
        && existsAfter(movementPath(movementId))
        && getAfter(movementPath(movementId)).data.shopId == shopId
        && getAfter(movementPath(movementId)).data.productId == productId
        && getAfter(movementPath(movementId)).data.type in ["Restock/Add", "Remove/Correction"]
        && getAfter(movementPath(movementId)).data.previousQty == beforeQty
        && getAfter(movementPath(movementId)).data.newQty == afterQty
        && getAfter(movementPath(movementId)).data.change == afterQty - beforeQty;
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
        && (request.resource.data.stockQuantity - resource.data.stockQuantity)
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
          "initial_stock", "shop_deleted_removed"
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
          isActiveShop(movement.shopId)
          || validClosureRemovalMovement(movementId, movement)
          || validClosingShopTransferOut(movement)
        )
        && (
          (movement.type == "shop_deleted_removed"
            && validClosureRemovalMovement(movementId, movement))
          ||
          (movement.type in ["Restock/Add", "Remove/Correction"]
            && movement.operationId == movementId
            && canEditStockFor(movement.shopId)
            && adjustmentMovementAfterMatches(
              movementId, movement.shopId, movement.productId, movement.previousQty, movement.newQty
            ))
            && existsAfter(productPath(movement.productId))
            && getAfter(productPath(movement.productId)).data.stockQuantity == movement.productTotalAfter
            && get(productPath(movement.productId)).data.stockQuantity == movement.productTotalBefore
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

      allow update: if validSuperAdminReconcileWrite()
        || validSuperAdminProductUpdate()
        || (
          hasProductPermission("editProduct")
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "name", "quantities", "price", "description", "isBestSeller", "gender",
            "category", "image", "fileName", "vec", "vecVersion", "vecUpdatedAt", "updatedAt"
          ])
        )
        || validShopAdminProductStockDelta(productId);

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

      allow get, list: if isSuperAdmin()
        || (isShopAdmin() && resource.data.shopId == currentShopId());
      allow create: if (
          isSuperAdmin()
          || (isShopAdmin() && request.resource.data.shopId == currentShopId())
        )
        && validCustomerData(request.resource.data, request.resource.data.shopId)
        && request.resource.data.createdBy == request.auth.uid;
      allow update: if (
          isSuperAdmin()
          || (isShopAdmin() && resource.data.shopId == currentShopId())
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
      function canReadStock() {
        return isSuperAdmin()
          || (isShopAdmin()
            && hasProductPermission("editStock")
            && resource.data.shopId == currentShopId());
      }

      function canListStock() {
        return isSuperAdmin()
          || (isShopAdmin()
            && resource.data.shopId == currentShopId());
      }

      function validStockOperation(shopId, productId, previousQty) {
        let data = request.resource.data;
        return (
            data.lastOperationType == "sale"
            && (isSuperAdmin() || (isShopAdmin() && currentShopId() == shopId))
            && previousQty > data.quantity
            && posOrderAfterContains(
              data.lastOperationId, shopId, productId, previousQty - data.quantity
            )
          )
          || (
            data.lastOperationType == "adjustment"
            && canEditStockFor(shopId)
            && adjustmentMovementAfterMatches(
              data.lastOperationId, shopId, productId, previousQty, data.quantity
            )
          )
          || (
            data.lastOperationType in ["transfer_out", "transfer_in"]
            && isSuperAdmin()
            && transferAfterMatchesStock(
              data.lastOperationId, shopId, productId, previousQty, data.quantity, data.lastOperationType
            )
          )
          || (
            data.lastOperationType == "migration"
            && isSuperAdmin()
            && previousQty == 0
            && get(shopPath(data.shopId)).data.isMain == true
            && initialStockMovementAfterMatches(
              data.lastOperationId, data.shopId, data.productId, data.quantity
            )
          )
          || (
            data.lastOperationType in ["shop_closure", "transfer_out"]
            && validClosureStockAfter(shopId, productId, previousQty, data)
          );
      }

      allow get: if canReadStock();
      allow list: if canListStock();
      allow create: if request.resource.data.shopId is string
        && request.resource.data.productId is string
        && validStockRecord(stockId, request.resource.data.shopId, request.resource.data.productId, 0)
        && isActiveShop(request.resource.data.shopId)
        && validStockOperation(request.resource.data.shopId, request.resource.data.productId, 0);
      allow update: if resource.data.shopId is string
        && resource.data.productId is string
        && request.resource.data.shopId == resource.data.shopId
        && request.resource.data.productId == resource.data.productId
        && validStockRecord(stockId, resource.data.shopId, resource.data.productId, resource.data.quantity)
        && (
          isActiveShop(resource.data.shopId)
          || validClosureStockAfter(
            resource.data.shopId, resource.data.productId, resource.data.quantity, request.resource.data
          )
        )
        && validStockOperation(
          resource.data.shopId, resource.data.productId, resource.data.quantity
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

## Rule changes and security findings

- The initializer's stock batch was rejected because `validStockMovementData` did not allow `type: "initial_stock"` or its `shopName` field, and `validMovementCreate` had no initialization branch.
- The initialization branch now requires a super-admin, an active `isMain` shop, an unchanged product total (invalid/missing totals are treated as zero), and a matching stock/movement pair in the same commit. A migration stock write without its movement is denied, and a movement without its stock record is denied.
- `shop_stock` list reads are restricted to super-admins or an assigned-shop admin's own shop, because every shop admin can use POS. List queries must include `where("shopId", "==", assignedShopId)`. Exact-document gets require `products.editStock` and enforce the assigned-shop ID check.
- Shop transfers are super-admin-only in the UI and rules. This avoids exposing destination-shop stock through transaction exact-gets and avoids showing both shops' balances in transfer records to a shop admin. Transfer quantity and before/after fields must be integers; fractional transfers are denied.
- User self-creation is restricted to a customer-profile shape and self-updates to profile fields only. Only a super-admin can assign another user's `role`/`shopId`; self-promotion, self-shop assignment, role escalation to `super_admin`, and user deletion are denied.
- Signed-in order creation is tied to `request.auth.uid`; guests can create only guest non-POS orders. Shop-admin web-order reads are scoped by `handledByShopId == currentShopId()` and the `orders` permission; POS reads are scoped by `shopId` and `orderMethod == "pos"`. POS order/stock changes require the linked multi-shop shape.
- POS and Customers now use `pos_customers`; shop-admin queries include their assigned `shopId`, and POS orders are queried by both `shopId` and `orderMethod == "pos"`. Customer phone numbers remain part of the deterministic document ID and are not editable in place.
- The previous Dashboard, Customers, All Sales, Orders, POS customer-picker, and review-link queries included unscoped `orders`/`users` reads that conflict with these rules. Their exact errors on a brand-new shop account were not observed: no Firestore request was made. A live test must record the code/message shown in the shared error Details disclosure.
- Rules cannot make browser-computed prices, discounts, or stock/order workflows authoritative. Without a trusted server, a malicious authorized client can still attempt incomplete but individually valid client-side business operations. The rule linkage checks enforce collection boundaries and record consistency, not a trusted checkout/POS backend.

### Safe role assignment

1. Assign the first `super_admin` role once in the Firebase Console to a trusted account. No client-side flow can assign `super_admin`.
2. Registration creates only `role: "customer"` with no `shopId`.
3. Use the super-admin Shops UI to assign `role: "admin"` and an active `shopId`; removal sets `role: "customer"` and removes `shopId`.
4. Do not share Console access. No custom claims, Admin SDK, or Cloud Functions are used; each authorization reads the signed-in user's `users/{uid}` profile, and shop admins also read their assigned `shops/{shopId}` permissions.
5. Missing profiles, inactive/missing shops, unknown roles, and absent permissions deny staff access.

### Role definitions, assignments, and checks

| Role/permission | Defined or assigned | Checked |
|---|---|---|
| `customer` | `src/pages/Register.jsx` creates new accounts with `role:"customer"`; Shops removes shop-admin access by restoring this role | User rules allow only customer self-create; admin access resolver denies customer pages |
| `admin` (shop admin) | Super-admin assigns `role:"admin"` plus `shopId` in `src/components/Shops.jsx` | `src/utils/adminAccess.js` checks role and assigned active shop; rules check both profile and `shops/{shopId}` permissions |
| `super_admin` | One-time trusted manual Console assignment; never assignable in client code | `isSuperAdmin` in the client and Firestore rules check `users/{uid}.role` |
| Page permissions: `dashboard`, `offers`, `customers`, `orders` | Stored under each shop's `permissions` map by the Shops UI | `canAccessPage` in `src/utils/adminAccess.js` and `hasShopPermission` in rules |
| Product permissions: `editStock`, `editProduct` | Stored under `shops/{shopId}.permissions.products` by the Shops UI | Product UI/resolver and rules `hasProductPermission`; stock actions require `editStock`, product edits require `editProduct` |
| `source:"internal-client"` | POS/customer UI metadata, not an authorization role | No Firestore rule grants privilege based on this field |

No hard-coded admin email or UID was found. The only persisted role values are `customer`, `admin`, and `super_admin`; Firebase auth identity alone grants no staff access.

## Firestore access audit

The table accounts for every Firestore SDK call site found under `src/` and `scripts/`. Entries with several line numbers group repeated calls only when their paths/constraints and authorization are the same. A rule can permit a document operation while denying a collection query whose constraints do not prove the rule predicate.

| File and line | Collection/path | Operation and exact constraints/payload | Actor | Current candidate rules |
|---|---|---|---|---|
| `src/data/productStore.js:9` | `products` | `getDocs(query(orderBy("createdAt","desc"), limit(1000)))` | Guest/customer/staff | Allowed, public read |
| `src/data/offerStore.js:38`; `scripts/prerender.js:58` | `offers` | `getDocs(query(where("endAt",">",Timestamp.now())))` | Public storefront/prerender | Allowed, public read |
| `src/data/offerAdmin.js:23-52`; `src/components/AdminOffers.jsx:50,80,149` | `offers/{id}` | Create/set, update, delete; banner lookup `where("showInBanner","==",true)`; transaction rereads banner docs and updates the banner field | Super-admin or shop admin with `offers` | Allowed by rules for writes; public query/read allowed |
| `src/utils/reviewLink.js:10-25` | `orders/{id}` | Query `shopId == sale.shopId`, `customerPhone == sale.customerPhone`, `orderMethod == "pos"`, `reviewLinkIncluded == true`, `limit(REVIEW_LINK_MAX_PER_CLIENT)`; update `reviewLinkIncluded: true` | POS actor | Allowed for assigned-shop POS orders; legacy orders without `shopId` skip the optional review-link lookup |
| `src/components/UpdateProducts.jsx:141-161,292-300` | `products`, `shop_stock`, `shops` | Product list ordered by name; super-admin reads all stock and shops ordered by name; stock editor reads only `where("shopId","==",ownShopId)`; print query is all stock for super-admin All shops or filtered to selected/assigned shop | Super-admin; shop admin with `editStock` for own shop | Allowed; shop-admin stock list must include the assigned shop constraint; product reads public |
| `src/components/UpdateProducts.jsx:283-284` | `products` | `getDocs(query(orderBy("name")))` | Products-page actor | Allowed, public read |
| `src/components/UploadProducts.jsx:59-81,256` | `products`, `shop_stock` | Read all products; super-admin count query `where("inStock","==",true)`; stock editor reads assigned-shop rows with `where("shopId","==",ownShopId)` for counts; add product with zero global stock, product fields, optional search vector | Super-admin or shop admin with `editProduct`; stock stats only for super-admin or `editStock` | Reads allowed; shop-stock list requires the assigned-shop filter; product create allowed for super-admin or `editProduct` with zero stock |
| `src/components/ProductEditModal.jsx:119` | `products/{productId}` | Update editable product fields and search-vector metadata; no stock fields | Super-admin or shop admin with `editProduct` | Allowed; stock field changes are separately restricted |
| `src/components/UpdateProducts.jsx:350` | `products/{productId}` | `deleteDoc` | Super-admin only | Allowed only for super-admin; UI now hides Delete from shop admins |
| `src/components/UpdateProducts.jsx:365-393` | `stock_movements` | Primary: `where(productId==id)`, shop admins additionally `where(shopId==ownShop)`, `orderBy(createdAt desc)`, optional `startAfter`, `limit(50)`; fallback omits ordering/cursor but retains product/shop filters and limit | Super-admin or shop admin with stock access | Allowed with the shop constraint; super-admin may omit it. Composite index may be needed |
| `src/components/UpdateProducts.jsx:494-551` | `products/{id}`, `shop_stock/{shopId}__{productId}`, `stock_movements/{id}` | Transaction reads the product and selected shop row; updates global total, writes the shop quantity, and creates a linked `adjustment` movement with before/after totals and operation ID | Super-admin or assigned-shop admin with `editStock` | Allowed when quantities are non-negative and all three records link to the same operation; UI adjustment input accepts whole-number changes |
| `src/components/InitializeShopStock.jsx:42` | `shops` | `getDocs(query(orderBy("name")))` | Super-admin | Allowed |
| `src/components/InitializeShopStock.jsx:86-105` | `shops`, `shop_directory` | Main-shop batch updates selected/previous `isMain` flags and matching directory rows | Super-admin | Allowed when each shop/directory pair is in the same batch and the batch stays within the access-call bound |
| `src/components/InitializeShopStock.jsx:117-118` | `products`, `shop_stock` | Product collection read plus `where("shopId","==",selectedShopId)` stock query | Super-admin | Allowed; this is the read-only preflight and preview |
| `src/components/InitializeShopStock.jsx:186-218` | `shop_stock/{shopId}__{productId}`, `stock_movements/{id}` | Atomic paired create: `migration` stock row and `initial_stock` movement with shared ID, selected main shop, product totals, and `shopName` | Super-admin only | Allowed only when the pair and product-total checks pass |
| `src/components/InitializeShopStock.jsx:249-250` | `products`, `shop_stock` | Verification reads full public product collection and full stock collection | Super-admin | Allowed |
| `src/components/StockTransferPanel.jsx:59-67` | `shop_directory`, `shops` | Active directory query `where(active==true), orderBy(name)` and shops ordered by name | Super-admin only; shop admins do not mount/query the transfer panel | Allowed only for super-admin; directory composite index may be needed |
| `src/components/StockTransferPanel.jsx:109-113` | `shop_stock/{shopId}__{productId}` | Exact gets for source and destination product stock | Super-admin | Allowed for super-admin; shop admins can only exact-get own-shop stock through other stock UI |
| `src/components/StockTransferPanel.jsx:179-260` | `shop_stock`, `stock_transfers`, `stock_movements` | Transaction gets source/destination stock; writes two stock rows, one transfer, two movements | Super-admin only | Allowed when shop IDs, integer quantities, names, movement IDs, and before/after values match |
| `src/components/StockTransfers.jsx:48` | `shops` | `getDocs(query(orderBy("name")))`; retain all current shop IDs to distinguish deleted shops from inactive shops in historical transfer rows | Super-admin | Allowed |
| `src/components/StockTransfers.jsx:79-103` | `stock_transfers` | Optional shop-filter equality; optional `createdAt` lower/upper bounds; `orderBy(createdAt desc)`, cursor and page limit | Super-admin only | Allowed; composite indexes may be needed |
| `src/components/Shops.jsx:65-66,90-91` | `shops`, `users` | Shops `orderBy(name)` and unfiltered users list | Super-admin | Allowed only for super-admin |
| `src/components/Shops.jsx:182-213` | `shops`, `shop_directory` | Shop create/update and directory upsert in one batch; may clear previous main flags | Super-admin | Allowed if paired and within the rule access budget |
| `src/components/Shops.jsx:241-267` | `users/{uid}` | Super-admin updates role/shopId to assign/remove shop admin | Super-admin | Allowed for another user; cannot alter own role/shopId |
| `src/components/Sales.jsx:100-148` | `products`, `shops`, `shop_stock`, `pos_customers` | Product list ordered by name; active shops for super-admin; stock and POS customers filtered to the selected shop with `where("shopId","==",selectedShopId)` | POS actor | Public products and selected-shop stock/contact queries allowed; shop list is super-admin only |
| `src/components/Sales.jsx:250-290` | `pos_customers/{shopId}__{phone}` | Exact get before deterministic-ID create, or update only `name`/`updatedAt`; create body includes matching shop/name/phone, creator, and timestamps | Super-admin or assigned-shop POS actor | Allowed for active assigned shop; foreign-shop documents denied |
| `src/components/Sales.jsx:296-407` | `products/{id}`, `shop_stock/{shopId}__{productId}`, `stock_movements/{id}`, `orders/{id}` | Transaction reads product and selected-shop stock for each distinct cart product; updates product totals, decrements shop rows, creates linked `sale` movements, and creates POS order with `shopId`, `shopName`, and `stockLines` | Super-admin or assigned-shop POS actor | Allowed when stock is sufficient and product totals, stock rows, movements, and order all match |
| `src/pages/Register.jsx:63-72` | `users/{auth.uid}` | Create profile fields `firstName,lastName,email,phone,uid,role,createdAt,updatedAt` | New authenticated customer | Allowed only with `role:"customer"` and exact allowed fields |
| `src/pages/Profile.jsx:43,100-105` | `users/{auth.uid}` | Exact profile get; update first/last name, phone, updatedAt | Signed-in customer | Allowed; role/shop changes denied |
| `src/pages/Checkout.jsx:92` | `products/{id}` | One exact `getDoc` per cart product | Guest/customer | Allowed, public read |
| `src/pages/Checkout.jsx:195,198-202` | `users/{uid}/orders/{id}`, `orders/{id}` | Create own nested order and root web order with matching userId; guest root order uses `userId:"guest"` | Signed-in customer or guest | Allowed for own userId/guest non-POS orders |
| `src/pages/Checkout.jsx:267` | `users/{auth.uid}` | Exact profile read for checkout data | Signed-in customer | Allowed |
| `src/pages/Orders.jsx:48-51` | `users/{auth.uid}/orders` | `onSnapshot(query(orderBy("createdAt","desc")))` | Signed-in customer | Allowed for own nested orders |
| `src/pages/OrderSuccess.jsx:64-69` | `orders/{id}`, then own nested order fallback | Signed-in exact root get; fallback exact own nested get. Guest summary is now read from sessionStorage, not Firestore | Signed-in customer or guest | Signed-in own-order reads allowed; guest Firestore read is intentionally avoided to prevent exposing guest order PII |
| `src/pages/Product.jsx:123-124`; `src/components/WhatsAppOrderButton.jsx:36` | `products/{id}` | Exact public product gets | Public visitor/customer | Allowed |
| `src/components/Dashboard.jsx:34-54,68-111,118-230` | `orders`, `users`, `pos_customers`, `stock_movements`, `shop_stock`, `products` | Super-admin queries all orders, customer profiles with `role=="customer"`, and all POS contacts; shop admins query POS orders by `shopId` + `orderMethod=="pos"` and, with `orders` permission, web orders by `handledByShopId`; today/recent POS, customer, stock, and movement queries are shop-scoped; products are public | Super-admin or dashboard-permission shop admin | Allowed; empty query results render zero/empty states. Shop admins never list global `users` |
| `src/components/Customers.jsx:112-191,300-402` | `pos_customers`, `orders`, `pos_customers/{id}` | Super-admin lists contacts/orders; shop admin lists contacts by `shopId` and POS orders by `shopId` + `orderMethod=="pos"`; create uses deterministic shop/phone ID; update changes name only; no users collection access | Super-admin or assigned-shop customer-page admin | Allowed; a zero-result query is an empty state. A phone change is not attempted because phone is part of the immutable document ID |
| `src/components/AdminOrders.jsx:38-103` | `orders`, `shops` | Super-admin orders ordered by createdAt plus current shop IDs for deleted-shop labels; shop admin query `where("handledByShopId","==",ownShopId)` ordered by createdAt | Super-admin or orders-permission shop admin | Allowed by the updated read rule; a new shop with no assigned orders receives an empty result |
| `src/components/AllSales.jsx:37-54` | `orders`, `shops` | Super-admin query `orderMethod=="pos"` plus current shop IDs for deleted-shop labels; shop admin adds `shopId==ownShopId`; ordered by createdAt descending | Super-admin or assigned-shop POS actor | Allowed; a new shop with no POS sales receives an empty result |
| `src/components/Customers.jsx:112-191` | `pos_customers`, `orders`, `shops` | Super-admin lists contacts/orders and current shop IDs; shop admin lists contacts by `shopId` and POS orders by `shopId` + `orderMethod=="pos"` | Super-admin or assigned-shop customer-page admin | Allowed; historical shop names are labeled deleted only when their IDs are absent from the current `shops` collection |
| `src/components/Dashboard.jsx:68-159` | `orders`, `stock_movements`, `shops` | Super-admin recent activity reads current shop IDs and all recent movements/orders; shop admin reads POS orders and movements scoped to own shop | Super-admin or dashboard-permission shop admin | Allowed; lookup failures surface in the recent-activity error state |
| `src/components/UpdateProducts.jsx:304-325,365-393` | `products`, `shop_stock`, `shops`, `stock_movements` | Existing super-admin shops read supplies IDs for historical movement labels; history remains filtered by product and, for shop admins, own shop | Super-admin or shop admin with stock access | Allowed; shop admins do not receive cross-shop history |
| `src/data/shopClosure.js:43-566` | `shops`, `shop_directory`, `shop_closures`, `shop_stock`, `products`, `stock_movements`, `stock_transfers`, `users` | Super-admin plans, seeds work items, processes one item per transaction, cleans up source stock and assigned admins, and verifies completion; no historical orders, movements, transfers, or POS contacts are deleted | Super-admin | Allowed only with the linked closure phases and operation-specific after-state; see the deletion Playground cases below |
| `src/components/Footer.jsx:57-63` | `newsletter_emails/{emailNormalized}` | `setDoc` validated email fields; ID is normalized email | Guest/customer | Allowed create/update; reads/deletes are super-admin-only |
| `src/components/ListProducts.jsx:22-23` | `products` | `getDocs(query(orderBy("name")))` | Public/products page | Allowed |
| `scripts/prerender.js:57-58` | `products`, `offers` | Products ordered by createdAt desc/limit 1000; offers `endAt > Timestamp.now()` | Build prerender process | Allowed public reads; do not run the prerender as a substitute for Firebase rules testing |
| `src/context/AdminAuthContext.jsx:41-45,72-75` | `users/{auth.uid}`, `shops/{profile.shopId}` | `onSnapshot` exact user profile, then exact assigned shop | Signed-in account | Own profile and own assigned shop allowed; super-admin can read any shop |

### Access calls, batches, and transactions

Rules access-call limits are 10 document access calls per individual operation and 20 across a transaction/batch; repeated access to the same path is cached. These are static path-set estimates, not emulator measurements.

| Operation | Firestore requests/writes | Estimated distinct rules paths | Limit/result |
|---|---|---:|---|
| Initializer preview | 1 products query + 1 selected-shop `shop_stock` query; shop list was previously loaded separately | No write-rule evaluation | Reads product docs returned + stock docs returned (an empty query can still incur a minimum query charge) |
| Initializer batch | 5 stock creates + 5 product updates + 5 movement creates = 15 writes | At most 17 distinct access paths: 3 per product plus shared super-admin profile and shop; product+stock+movement write pair is atomic | 5 products per batch; under 20. Each write stays under the per-operation 10-call limit |
| Initializer verification | 1 products query + 1 full `shop_stock` query | No write-rule evaluation | Reads all returned product and stock documents; super-admin only |
| Reconcile write batch | Up to 400 product updates (stockQuantity, inStock, updatedAt only) | 1 shared super-admin profile path; repeated authorization path is cached | 400 is below Firestore's 500-write limit and the 20-call rules limit; one batch is atomic |
| Set-main-shop batch | Up to 9 shop/directory pairs = 18 writes | At most 19: up to two distinct after-state paths per pair plus shared user path | UI rejects more than 9 pairs before writing |
| Stock adjustment transaction | 2 reads (product + selected shop stock); 3 writes (product + shop stock + movement) | At most 5 distinct paths: actor profile, shop, product, shop stock, movement | Under the 20-call transaction limit; each write remains below 10 calls. Product update is limited to `stockQuantity`, `inStock`, and `updatedAt`, with product delta equal to this shop row's delta |
| Stock transfer transaction (super-admin only) | 2 stock reads; 2 stock writes + 1 transfer + 2 movement writes | About 9 unique rule paths (two shops, actor, product, two stock rows, two movements, transfer) | Under the 20-call transaction limit; confirm in emulator before publication |
| POS sale transaction | 2 reads per distinct cart product; 3 writes per distinct product (product + shop stock + movement), plus order and optional POS customer writes | At most `distinct product count + 3` distinct rules paths: each changed shop-stock row, actor profile, active shop, and shared POS order; matching repeated paths are cached | Rules access limit permits at most 17 distinct product lines (20 calls). Each individual write remains below 10 calls. The transaction also remains under Firestore's 500-write limit. The client does not split a sale; larger carts require a trusted server transaction, which this task forbids, so the UI must reject more than 17 distinct products |
| Offer banner transaction | One query for `showInBanner==true`, then reads matching docs and optional target; writes cleared offers + selected offer | Authorization reads are shared user/shop paths; client transaction reads/writes scale with existing banner docs | Expected one active banner; there is no query/transaction cap in current client code |
| Shop deletion lock transaction | 3 client reads (`shops/{source}`, `shop_directory/{source}`, `shop_closures/{source}`); updates the shop and directory and creates the closure root | At most 5 distinct rule paths: actor profile, source shop, source directory, closure root, and optional destination shop; each write uses at most 5 | Under the 20-call transaction limit; main-shop deletion and existing closure roots are denied |
| Shop deletion work-item seeding | One existing-items query, then batches of at most 5 `shop_closures/{source}/items/{productId}` creates | At most 12 distinct rule paths per batch: actor profile + closure root + 5 source stock rows + 5 product docs; at most 4 per write | Under the 20-call batch limit; batches are deliberately capped at 5 |
| Shop deletion per-product processing (remove) | 4 client transaction reads (closure, item, source stock, product); 5 writes (product, source stock, movement, item, closure counter) | At most 7 distinct rule paths: actor, source shop, closure, item, source stock, product, movement | Under the 20-call transaction limit; one product commits atomically |
| Shop deletion per-product processing (transfer) | 5 client transaction reads (closure, item, source stock, product, destination stock); 7 writes (two stock rows, transfer, two movements, item, closure counter) | At most 10 distinct rule paths: actor, both shops, closure, item, product, two stock rows, and two movements; the transfer-create rule is the maximum individual operation at 10 | At the per-operation limit and under the 20-call transaction limit; one product commits atomically |
| Shop deletion cleanup | Deletes source stock rows in batches of at most 100; separately demotes assigned users in batches of at most 100; deletes shop and directory together | Stock-delete batch: 3 shared paths (actor, closure, source shop). User batch: 1 shared actor path. Shop/directory delete batch: at most 3 (actor, closure, source shop) | Within the 20-call batch limit; individual operations remain below 10. A batch contains at most 100 writes |
| Shop deletion verification | 5–7 read queries plus exact checks for the shop and directory; then one closure-root update | Queries are super-admin authorized; completion update checks the actor and closure resource | Reads are outside a transaction; verification does not add a batch. A mismatch leaves the closure in `finalizing` for explicit investigation |

No Cloud Functions or server-side transactions are introduced. The client-side shop-closure transactions are counted in the table above. The initializer's small batch size is derived from stock/movement/product after-state checks, not the 500-write SDK maximum.

Rules access analysis above counts repeated document paths once, including the before/after reads of a shop-stock path. For a shop-admin sale, each distinct product adds one stock path and the transaction shares the actor profile, active shop, and POS order paths. This gives a maximum of 17 distinct product lines under the 20-call transaction limit. If future product rules add a per-line movement lookup, lower this cap. Larger sales need a trusted server transaction; none is added, so the client rejects more than 17 distinct products. The super-admin branch remains trusted for choosing stock totals, while still requiring a derived `inStock` value.

### Stock aggregate rules and test cases

Shop-admin product stock changes may affect only `stockQuantity`, `inStock`, and `updatedAt`. Rules compare the product total delta with that shop's `shop_stock/{shopId}__{productId}` delta and require `inStock == (stockQuantity > 0)`. The stock adjustment movement must agree with both deltas. Super-admin reconciliation has an explicit product-write branch and updates only the aggregate fields plus `updatedAt`. Other super-admin product writes remain unrestricted by field list, but any write that touches stock fields must keep their types valid and `inStock` derived. Edit-product admins cannot change stock fields. Rules cannot prove a super-admin reconciliation summed every shop row.

Reconciliation reads unfiltered `products` and `shop_stock` collections; no composite index is required. In Firebase Console, do not create a new index for this action. Existing query index steps are listed below.

| Actor | Operation, path, and representative body | Expected |
|---|---|---|
| Shop admin `/users/cashier` with `editStock`, own shop `s1` | Atomic POS sale: product `/products/p1` changes total `10 -> 8`, `inStock:true`, `updatedAt:<timestamp>`; own `/shop_stock/s1__p1` quantity changes `5 -> 3`; order `/orders/o1` has `stockLines:{p1:2}`; matching sale movement records `change:-2` | Allow |
| Shop admin `/users/cashier` with `editStock`, own shop `s1` | Atomic add: product total `10 -> 13`; `/shop_stock/s1__p1` quantity `5 -> 8`; matching `Restock/Add` movement has `change:3` and product totals `10 -> 13` | Allow |
| Same shop admin and paths | Product total changes `10 -> 13` while shop quantity changes `5 -> 7` (delta mismatch) | Deny |
| Same shop admin and paths | Product sets `inStock:true` while `stockQuantity:0` | Deny |
| Edit-product admin | Update `/products/p1` with `stockQuantity:0` or `inStock:false` | Deny |
| Super-admin `/users/super1` | Reconcile update `/products/p1` with `{stockQuantity:12,inStock:true,updatedAt:<timestamp>}` | Allow through the explicit reconciliation branch |
| Customer or guest | Create/update any `/products/p1` stock field or any `/shop_stock/{id}` document | Deny |

The Playground evaluates one target document at a time and cannot model linked writes. Run positive and negative delta cases as one atomic transaction in a non-production project too.

## Shop deletion audit and resume procedure

The client uses `shop_closures/{sourceShopId}` as its durable plan and one child work item per positive-stock product. A shop is locked in the same transaction that creates its `preparing` plan. Work is seeded in batches of five, then each product's stock changes, movement records, transfer (when selected), work-item status, and completed counter commit atomically. Cleanup removes stock and demotes assigned shop admins in resumable batches of 100. The shop and directory are deleted together only in `finalizing`; historical orders, stock movements, stock transfers, and POS customers are not deleted or rewritten.

Option `remove` reduces the public `products.stockQuantity` by the removed shop quantity. Option `transfer` moves the quantity to the active destination and leaves the public product total unchanged. The main shop cannot be deleted. A transfer destination must remain active and retain its original name until the plan completes; if it was deactivated or renamed, restore it before resuming.

### Shop-deletion Rules Playground cases

Use `/users/super1` with `role:"super_admin"` and sample documents in a non-production project. Playground single-document tests only evaluate the path/body; the linked multi-document cases must also be exercised as one atomic transaction/batch in a non-production app environment before publication.

| Actor | Operation, path and representative body | Expected |
|---|---|---|
| Super-admin `/users/super1` | One transaction updates `/shops/west` to `{name:"West",active:false,isMain:false,status:"closing",permissions:<existing valid map>,createdAt:<timestamp>,updatedAt:<timestamp>}`, updates `/shop_directory/west` to `{shopId:"west",name:"West",active:false}`, and creates `/shop_closures/west` as `{sourceShopId:"west",sourceShopName:"West",option:"remove",destinationShopId:null,destinationShopName:null,phase:"preparing",totalProducts:1,totalUnits:5,completedProducts:0,createdBy:"super1",createdByName:"Admin",createdAt:<timestamp>,updatedAt:<timestamp>}` | Allow as the linked transaction |
| Super-admin `/users/super1` | Same transaction, but source shop is main/active after-state, directory is not deactivated, closure `sourceShopId` differs from its document ID, or option is not `remove`/`transfer` | Deny |
| Super-admin `/users/super1` | Create `/shop_closures/west/items/p1` with `{productId:"p1",productName:"Rose",productImage:"",quantity:5,status:"pending",sourceMovementId:"m1",destinationMovementId:"m2",transferId:"t1",createdBy:"super1",createdAt:<timestamp>}` while `/shop_closures/west.phase=="preparing"`, `/shop_stock/west__p1.quantity==5`, and `/products/p1` exists | Allow |
| Super-admin `/users/super1` | Same work-item path but source quantity differs, product is absent, item ID differs from `productId`, or actor is not super-admin | Deny |
| Super-admin `/users/super1` | Option `remove`: one transaction updates product total `12 -> 7` and stock `/shop_stock/west__p1` `5 -> 0`, creates `/stock_movements/m1` with `{shopId:"west",productId:"p1",change:-5,previousQty:5,newQty:0,productTotalBefore:12,productTotalAfter:7,type:"shop_deleted_removed",operationId:"m1"}` and matching metadata, updates the work item to `status:"processed"` with those before/after values, and increments the closure counter | Allow only as one linked transaction |
| Super-admin `/users/super1` | Option `transfer`: one transaction updates source stock `5 -> 0`, destination `/shop_stock/cbd__p1` `2 -> 7`, creates `/stock_transfers/t1` with `{productId:"p1",productName:"Rose",fromShopId:"west",fromShopName:"West",toShopId:"cbd",toShopName:"CBD",quantity:5,fromBefore:5,fromAfter:0,toBefore:2,toAfter:7,fromMovementId:"m1",toMovementId:"m2",closureId:"west",createdBy:"super1",createdByName:"Admin",createdAt:<timestamp>,note:"Shop West deleted"}`, writes matching `transfer_out`/`transfer_in` movements, marks the work item processed, and increments the closure counter | Allow only as one linked transaction when destination `cbd` is active |
| Shop admin `/users/shop1` or customer | Create/update closure root, work item, closed-shop stock row, closure movement/transfer; read any closure/work item | Deny |
| Super-admin `/users/super1` | Delete `/shop_stock/west__p1` while closure is `finalizing` and `/shops/west` is inactive with `status:"closing"`; delete `/shops/west` and `/shop_directory/west` together while the same closure remains `finalizing` | Allow |
| Super-admin `/users/super1` | Delete shop stock while closure is processing, delete a main/active shop, delete only one shop/directory side, or delete closure/work-item history | Deny |
| Super-admin `/users/super1` | Update `/users/shop1` from `{role:"admin",shopId:"west"}` to `{role:"customer"}` and delete `shopId` during cleanup | Allow; unrelated user fields must remain unchanged |
| Super-admin `/users/super1` | Change closure phase directly from `preparing` to `complete`, skip `processing`/`finalizing`, or mark complete while `completedProducts < totalProducts` | Deny |

### Composite indexes - shop deletion

No new composite indexes are required by the deletion workflow. Its shop-stock queries filter by `shopId` (including a two-ID `in` query), its assigned-user and closure-transfer queries use one equality field, and its products/closure-item queries are unfiltered; these use single-field indexes. In Firebase Console, open **Firestore Database -> Indexes -> Composite** and confirm no unfinished composite index is needed for these queries. Retain the existing `stock_transfers` indexes listed above for filtered transfer history. If Firestore displays a `FAILED_PRECONDITION` index link in a non-production run, create exactly that collection/field/direction combination in the Console and wait for it to build before repeating the test.

### Manual interruption and resume test

Run only in a non-production project after the reviewed rules are manually published. Pause POS and all stock adjustments for the test shops.

1. Create an active non-main source shop with at least 11 products of positive stock and an active destination with some existing stock. Record product totals and shop rows. Confirm the main shop is not selectable for deletion.
2. Select **Transfer all stock**, verify the destination, exact source/destination before-and-after values, and type the source shop name. Review the confirmation before committing.
3. Interrupt the browser after the plan is prepared and some work items are seeded; reload Admin -> Shops and use **Review and resume**. Confirm that work is not duplicated and the plan enters `processing`.
4. Interrupt during processing after some products finish; resume again. Confirm completed products are skipped and the closure counter advances only for products committed in the resumed run.
5. Interrupt during final cleanup; resume and verify the source shop/directory are removed, source stock rows are gone, destination quantities increased exactly once, public product totals are unchanged, assigned admins became customers without `shopId`, and the closure reaches `complete`.
6. Repeat in staging with **permanently remove stock**. Verify the public totals decrease by the source quantities and movements record the removed quantities. Also test a zero-stock source shop; it should complete with zero product work items.
7. Verify old orders, stock movements, transfers, and POS customers are unchanged and render `(deleted shop) <name>` wherever the current shop lookup confirms the referenced shop no longer exists.
8. Test denial for the main shop, a mismatched typed name, a closed/inactive destination, fractional/negative quantities, and a stock change after the plan is prepared. Record the actual runtime error code/message from the test project; do not infer it from static rule review.

## Manual app smoke script

Run only in a non-production project after publishing the reviewed rules. Use a super-admin plus separate product-only and stock-only shop admins; a second stock-only account assigned to a different shop is needed to verify isolation.

1. As super-admin, create an active non-main shop and assign a new shop admin with dashboard, customers, orders, and product stock access. Before adding any shop data, visit Dashboard, Customers, All Sales, Orders, Products, stock history, Offers, and POS. Empty collections must show their specific empty copy and zero dashboard counts; if a request fails, expand Details and record its actual code/message instead of treating it as empty. Transfers remain super-admin-only.
2. As super-admin, open **Admin -> Initialize Stock**, select the active main shop, and load the preview. Check that the summary says at most 5 product pairs / 10 writes per batch and estimates no more than 17 rules access calls. Read-only preflight cannot prove write authorization; the first atomic commit is the definitive check.
3. Pause POS at all shops, confirm the preview, and run initialization. Verify each created `${shopId}__${productId}` stock row has a paired `initial_stock` movement with the same operation ID, including zero-stock products. Check final product totals against summed shop-stock quantities.
4. Rerun initialization. Existing stock IDs must be skipped and not overwritten. Use a test dataset of 11 products to verify batches of 5, 5, and 1 (10, 10, and 2 writes).
5. As a stock-only admin, open Products and inspect one product. Confirm stock history loads and the stock query is constrained to that admin's shop. Confirm the transfer panel and transfer page are unavailable. In Network tools, verify no collection-wide or other-shop stock query occurs.
6. As a product-only admin, open Products. Confirm stock columns, stock history, and transfer panel are absent, while product edit is available. Confirm no request to `shop_stock` occurs. Delete and Add Product controls must be hidden unless permitted.
7. As super-admin, use Print with All shops and then one shop. Verify the print rows and shop selector match the chosen scope. As each shop admin, verify the shop is fixed and only its stock is included.
8. Print grouped by gender then category with enough rows to span pages; confirm the table header repeats, rows do not split, headings are not orphaned, and optional top-level page breaks work. Also test name-only printing.
9. As a shop admin, verify the transfer page and product transfer panel are unavailable and no transfer or foreign-shop stock request is sent. As super-admin, run a valid transfer and verify two stock rows, one transfer, and two matching movements in one transaction. A fractional transfer must be rejected.

Steps 4-6 require distinct shop-admin accounts for product-only and stock-only permission checks. Transfer verification requires a super-admin; shop admins are no longer allowed to transfer stock or read transfer history.

## Composite indexes - Firebase Console steps

In Firebase Console, open **Firestore Database -> Indexes -> Composite -> Create index**. Select the collection and fields/directions below. Wait for each index to finish building before testing the corresponding query. Firestore's error link for a finalized query takes precedence if it requests a different field order.

1. `shop_directory`: `active` Ascending, `name` Ascending (transfer selector).
2. `stock_movements`: `shopId` Ascending, `createdAt` Descending (shop-admin Dashboard recent movements); `productId` Ascending, `shopId` Ascending, `createdAt` Descending (shop-admin product history); also `productId` Ascending, `createdAt` Descending (super-admin product history).
3. `stock_transfers`: `fromShopId` Ascending, `createdAt` Descending; separately `toShopId` Ascending, `createdAt` Descending. Keep `createdAt` Descending after the equality field for the date-filtered paginated history queries.
4. `orders`: `shopId` Ascending, `orderMethod` Ascending, `createdAt` Descending (scoped POS recent sales); also `shopId` Ascending, `orderMethod` Ascending, `createdAt` Ascending (today's POS date range). `handledByShopId` Ascending, `createdAt` Descending (assigned web-order history).
5. `orders`: `shopId` Ascending, `customerPhone` Ascending, `orderMethod` Ascending, `reviewLinkIncluded` Ascending (shop-scoped review-link eligibility lookup).

Single-field indexes (for example `offers.endAt`, `shops.name`, `products.name`, `shop_stock.shopId`, and users' individual fields) are normally automatic. Do not create indexes for queries that the application does not issue.

## Rules Playground test cases

Use test identities and documents in a non-production project. For transaction-linked cases, the Playground cannot model all companion writes; validate the atomic app operation against an emulator/test project before production publication.

| Collection | Actor, operation, path/body or constraints | Expected |
|---|---|---|
| `users` | Customer `create users/{ownUid}` with exact registration fields and `role:"customer"`; no `shopId` | Allow |
| `users` | Customer creates self as `admin`/`super_admin`, adds `shopId`, or updates `role`/`shopId` | Deny |
| `users` | Customer updates own first/last name and phone only | Allow |
| `users` | Super-admin assigns another user `role:"admin"` and an active `shopId`; remove by changing to customer and deleting `shopId` | Allow |
| `users` | Shop admin lists users or super-admin changes own role/shop assignment | Deny |
| `shops` | Super-admin creates/updates valid shop and paired directory document in one batch | Allow |
| `shops` | Shop admin gets assigned active shop; gets another shop or lists shops | Allow own get; deny other get/list |
| `shop_directory` | Super-admin lists/updates matching directory entry; edit-stock admin queries `active==true` ordered by name | Allow |
| `shop_directory` | Unauthenticated or shop admin without `editStock` reads; any shop admin writes | Deny |
| `products` | Guest gets/lists products; editProduct admin changes product description/price/category | Allow |
| `products` | Product-only admin changes `stockQuantity`/`inStock`; non-admin writes; shop admin deletes | Deny |
| `products` | New product has zero `stockQuantity` and `inStock:false`; editProduct permission and permitted field set | Allow |
| `shop_stock` | Super-admin creates `shop_stock/{shopId}__{productId}` with `lastOperationType:"migration"` and matching `lastOperationId` stock movement in same batch; target active main shop and valid existing product total | Allow |
| `shop_stock` | **Exact failing-write regression:** super-admin creates `shop_stock/{shopId}__{productId}` with the initializer body (`shopId`, `productId`, integer `quantity`, timestamp `updatedAt`, `updatedBy`, `lastOperationType:"migration"`, `lastOperationId` equal to paired movement ID) plus matching movement body | Allow |
| `shop_stock` | Super-admin creates migration stock without movement, for inactive/non-main shop, or with a mismatched movement ID/quantity | Deny |
| `shop_stock` | Shop admin with `editStock` lists `where("shopId","==",ownShopId)` | Allow |
| `shop_stock` | Shop admin without `dashboard` or `editStock` lists `where("shopId","==",ownShopId)` for POS | Allow |
| `shop_stock` | Dashboard-only shop admin lists with no shop filter or `where("shopId","==",anotherShopId)` | Deny |
| `shop_stock` | Shop admin lists another shop or uses unfiltered collection query | Deny |
| `shop_stock` | Dashboard-only shop admin exact-gets `/shop_stock/ownShop__product`; body: existing row with `shopId:"ownShop"` | Deny; exact gets require `editStock` |
| `shop_stock` | Edit-stock shop admin exact-gets stock for own shop | Allow |
| `shop_stock` | Edit-stock shop admin exact-gets another shop's stock, including a transfer destination | Deny |
| `products`, `shop_stock`, `stock_movements` | Signed-in admin `/users/cashier` belongs to `ownShop` and has `editStock`; transaction updates `/products/p1` from total 10 to 13 with only `stockQuantity`, `inStock`, `updatedAt`; updates `/shop_stock/ownShop__p1` quantity 2 to 5; creates matching `Restock/Add` movement with change 3 and product totals 10 -> 13 | Allow when all three writes are one transaction and shop is active |
| `products`, `shop_stock`, `stock_movements` | Same actor and paths, but product delta is +3 while shop quantity delta is +2, or the stock movement/product fields disagree | Deny |
| `stock_movements` | **Exact failing-write regression:** super-admin creates `stock_movements/{movementId}` with `type:"initial_stock"`, matching `shop_stock`, `operationId==movementId`, `previousQty:0`, `newQty==change`, unchanged product totals, active `isMain` shop and valid `shopName` | Allow |
| `stock_movements` | Non-super-admin creates `initial_stock`; initial movement lacks paired stock; any actor updates/deletes movement | Deny |
| `stock_movements` | Shop stock editor creates a transfer movement, omits linked companion records, or reads another shop's movement | Deny |
| `stock_movements` | Super-admin creates transfer movements paired with the transfer and both stock writes | Allow |
| `stock_transfers` | Super-admin creates a valid transaction with source/destination stock and two matching movements; super-admin reads transfer | Allow |
| `stock_transfers` | Any shop admin creates or reads transfer; fractional quantity; wrong shop, names, before/after, or movement IDs; update/delete | Deny |
| `pos_customers` | Shop admin creates/updates/list-queries own shop customer using ID `${shopId}__${phone}` and normalized `07/01` phone | Allow |
| `pos_customers` | Shop admin reads/writes another shop; customer/guest writes; malformed phone or mismatched ID | Deny |
| `pos_customers` | Admin with `shopId:"annex"` runs `list /pos_customers` constrained by `where("shopId","==","annex")`; collection contains no matches | Allow with empty result |
| `pos_customers` | Same actor lists without a shop constraint or with `shopId:"cbd"` | Deny |
| `orders` | Guest creates non-POS order with `userId:"guest"`; signed-in customer creates with own UID | Allow |
| `orders` | Signed-in user creates order for another UID; guest creates POS order | Deny |
| `orders` | Assigned-shop admin with `role:"admin"`, `shopId:"annex"` queries POS orders with `where("shopId","==","annex")` and `where("orderMethod","==","pos")`; no matches | Allow with empty result |
| `orders` | Same actor queries all orders with no shop/order constraints | Deny |
| `orders` | Admin at `/users/admin1` with `shopId:"annex"` and `permissions.orders:true` runs `list /orders` constrained by `where("handledByShopId","==","annex")`; no matches | Allow with empty result |
| `orders` | Same actor queries `handledByShopId=="cbd"` or lists all orders with no constraints | Deny |
| `stock_movements` | Dashboard admin lists with `where("shopId","==","annex")`, ordered by `createdAt desc`; no matches | Allow with empty result |
| `stock_movements` | Stock admin history query filters by `productId:"p1"` and `shopId:"annex"` and orders by `createdAt desc` | Allow |
| `orders`, `products`, `shop_stock`, `stock_movements` | Signed-in POS admin `/users/cashier` belongs to active `ownShop`; transaction creates `/orders/o1` with `stockLines:{"p1":2}`, updates product total 10 -> 8 with only the three allowed aggregate fields, updates `/shop_stock/ownShop__p1` 5 -> 3, and creates matching sale movement | Allow |
| `orders` | Shop admin queries POS orders with own `shopId` and `orderMethod=="pos"`; web orders with own `handledByShopId` and orders permission | Allow |
| `orders` | Shop admin lists unscoped/all-shop orders or changes POS/web status outside shop/allowed transition | Deny |
| `offers` | Unauthenticated reads; shop-admin with `offers` creates/updates/deletes | Allow |
| `offers` | Shop admin without offers permission writes | Deny |
| `newsletter_emails` | Guest creates `newsletter_emails/{normalizedEmail}` with only validated fields | Allow |
| `newsletter_emails` | Invalid email, extra field, mismatched document ID, or non-super-admin read/delete | Deny |

The initializer regression case must test the paired writes together: a Rules Playground single-document test of only one side should deny, because the rules require the matching after-state document in the same batch.

## Rollback ruleset

This is the role-hardened single-shop rollback from the prior runbook. It is not the original unsafe rules that let a user self-assign `role`. Review against the Console's saved pre-deployment export before using it.

This rollback removes multi-shop inventory and shop-deletion permissions. Do not publish it while any `shop_closures/{shopId}` document is in `preparing`, `processing`, or `finalizing`: the app would be unable to resume the operation, potentially leaving a shop inactive and partially cleaned. Complete or explicitly recover every open closure first, and use the Firebase Console's saved export as the source of truth for the rollback. This snippet is not a compatible replacement for the current multi-shop rules.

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

## Publication and test order

1. Review and manually publish the entire canonical ruleset in Firebase Console.
2. Run the positive and negative Rules Playground cases above, especially the two paired `initial_stock` writes, closure lock, item processing, cleanup, and self-role-escalation denial.
3. In a non-production project, use the initializer preview and verify its selected shop is active and main; check batch size and estimated rule calls.
4. Pause POS at all shops; run the initializer and inspect batch-level failures and final product-vs-stock totals.
5. Run the shop-deletion interruption/resume script above in staging; do not begin a production deletion until the transfer and removal cases both finish and verify cleanly.
6. Do not enable stock sales/adjustments/customer operations until their legacy client payloads and queries are migrated to the scoped linked shapes documented above.

No Rules Playground, emulator, Console, or data operation was run during this code change.
