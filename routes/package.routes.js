const express = require("express");
const router = express.Router();
const packagesEp = require("../end-point/package-ep");
const auth = require('../middleware/auth.middleware');

/**
 * @openapi
 * /api/packages/get-packages:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get all marketplace packages with optional filters
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           default: Enabled
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Packages fetched successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No packages found
 */
router.get("/get-packages", auth, packagesEp.getAllPackages);

/**
 * @openapi
 * /api/packages/{packageId}/items:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get items included in a package
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: packageId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Package items fetched successfully
 *       401:
 *         description: Unauthorized
 */
router.get("/:packageId/items", auth, packagesEp.getItemsForPackage);

/**
 * @openapi
 * /api/packages/{packageId}/addons:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get active and enabled add-on packages for a main package
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: packageId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Add-on packages fetched successfully
 *       400:
 *         description: Invalid package ID
 *       401:
 *         description: Unauthorized
 */
router.get("/:packageId/addons", auth, packagesEp.getPackageAddons);

/**
 * @openapi
 * /api/packages/marketplace-item/{mpItemId}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get marketplace item details by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: mpItemId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Marketplace item fetched successfully
 *       400:
 *         description: Invalid marketplace item ID
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Marketplace item not found
 */
router.get("/marketplace-item/:mpItemId", auth, packagesEp.getMarketplaceItemDetails);

/**
 * @openapi
 * /api/packages/getChnageby/{mpItemId}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get change-by quantity step value for a marketplace item
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: mpItemId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Marketplace item step value fetched successfully
 *       400:
 *         description: Invalid marketplace item ID
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Marketplace item not found
 */
router.get("/getChnageby/:mpItemId", auth, packagesEp.getChangeByValue);

/**
 * @openapi
 * /api/packages/marketplace-package/{packageid}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get marketplace package details by package ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: packageid
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Marketplace package fetched successfully
 *       400:
 *         description: Invalid package ID
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Package not found
 */
router.get("/marketplace-package/:packageid", auth, packagesEp.getMarketplacePackage);

/**
 * @openapi
 * /api/packages/crops/all:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get all available crops / marketplace items
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: buyerType
 *         schema:
 *           type: string
 *           enum: [Retail, Wholesale]
 *     responses:
 *       200:
 *         description: Crops fetched successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No crops found
 */
router.get('/crops/all', auth, packagesEp.getAllCrops);

/**
 * @openapi
 * /api/packages/validate-items:
 *   post:
 *     tags:
 *       - Packages
 *     summary: Validate whether a package or its additional items are disabled
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               packageId:
 *                 type: integer
 *                 nullable: true
 *               itemIds:
 *                 type: array
 *                 items:
 *                   type: integer
 *     responses:
 *       200:
 *         description: Validation result returned
 *       401:
 *         description: Unauthorized
 */
router.post('/validate-items', auth, packagesEp.validatePackageItems);

/**
 * @openapi
 * /api/packages/crops/{cropId}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get crop details by crop ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: cropId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Crop fetched successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Crop not found
 */
router.get("/crops/:cropId", auth, packagesEp.getCropById);

/**
 * @openapi
 * /api/packages/package-item-by-product/{packageId}/{productId}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get package item details by package ID and product ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: packageId
 *         required: true
 *         schema:
 *           type: integer
 *       - in: path
 *         name: productId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Package item details fetched successfully
 *       400:
 *         description: Invalid packageId or productId
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Package item not found
 */
router.get("/package-item-by-product/:packageId/:productId", auth, packagesEp.getPackageItemByProductId);

/**
 * @openapi
 * /api/packages/package-item-products/{productTypeId}:
 *   get:
 *     tags:
 *       - Packages
 *     summary: Get enabled marketplace items included in a product type
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: productTypeId
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: buyerType
 *         schema:
 *           type: string
 *           default: Retail
 *     responses:
 *       200:
 *         description: Product type items fetched successfully
 *       400:
 *         description: Invalid productTypeId
 *       401:
 *         description: Unauthorized
 */
router.get("/package-item-products/:productTypeId", auth, packagesEp.getPackageItemProducts);

/**
 * @openapi
 * /api/packages/notify-update:
 *   post:
 *     tags:
 *       - Packages
 *     summary: Refresh package cache and broadcast package updates over Socket.IO
 *     security:
 *       - bearerAuth: []
 *       - serviceTokenAuth: []
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               action:
 *                 type: string
 *                 example: update
 *               packageId:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Package cache refreshed and socket broadcast emitted
 *       401:
 *         description: Unauthorized
 */
router.post("/notify-update", packagesEp.notifyPackageUpdate);

module.exports = router;
