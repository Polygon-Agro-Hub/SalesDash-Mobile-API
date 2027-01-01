const asyncHandler = require("express-async-handler");
const packageDAO = require("../dao/package-dao");
const packageCache = require("../services/package-cache");

exports.getAllPackages = asyncHandler(async (req, res) => {
  try {
    // Extract query parameters for filtering
    const filters = {
      status: req.query.status || "Enabled",
      minPrice: req.query.minPrice ? parseFloat(req.query.minPrice) : null,
      maxPrice: req.query.maxPrice ? parseFloat(req.query.maxPrice) : null,
      search: req.query.search || null,
      limit: req.query.limit ? parseInt(req.query.limit) : null,
      offset: req.query.offset ? parseInt(req.query.offset) : 0,
    };

    // Always fetch directly from MySQL database without serving stale cached dates
    const packages = await packageDAO.getAllPackages(filters);

    if (!packages || packages.length === 0) {
      return res.status(404).json({
        message: "No packages found",
        data: [],
        total: 0,
      });
    }

    res.setHeader("X-Cache", "MISS");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.status(200).json({
      message: "Packages fetched successfully",
      data: packages,
      total: packages.length,
      filters: filters,
      cached: false,
    });
  } catch (error) {
    console.error("Error fetching packages:", error);
    res.status(500).json({
      message: "Failed to fetch packages",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

exports.getItemsForPackage = asyncHandler(async (req, res) => {
  const { packageId } = req.params;

  try {
    const items = await packageDAO.getItemsByPackageId(packageId);

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    if (!items || items.length === 0) {
      return res
        .status(200)
        .json({ message: "No items found for this package", data: [] });
    }

    res
      .status(200)
      .json({ message: "Items fetched successfully", data: items });
  } catch (error) {
    console.error("Error fetching items:", error);
    res.status(500).json({ message: "Failed to fetch items" });
  }
});

exports.getMarketplaceItemDetails = asyncHandler(async (req, res) => {
  const { mpItemId } = req.params;
  // Validate mpItemId
  if (!mpItemId || isNaN(mpItemId)) {
    return res.status(400).json({ message: "Invalid marketplace item ID" });
  }
  try {
    // Get marketplace item details
    const marketplaceItem =
      await packageDAO.getMarketplaceItemDetails(mpItemId);

    // Check if marketplace item exists
    if (!marketplaceItem) {
      return res.status(404).json({ message: "Marketplace item not found" });
    }

    res.status(200).json({
      message: "Marketplace item fetched successfully",
      data: marketplaceItem, 
    });
  } catch (error) {
    console.error("Error fetching marketplace item:", error);
    res
      .status(500)
      .json({
        message: "Failed to fetch marketplace item",
        error: error.message,
      });
  }
});

exports.getMarketplacePackage = asyncHandler(async (req, res) => {
  const { packageid } = req.params;
  // Validate mpItemId
  if (!packageid || isNaN(packageid)) {
    return res.status(400).json({ message: "Invalid package item ID" });
  }
  try {
    // Get marketplace item details
    const marketplaceIPackage =
      await packageDAO.getMarketplacePackage(packageid);

    // Check if marketplace item exists
    if (!marketplaceIPackage) {
      return res.status(404).json({ message: "Marketplace item not found" });
    }

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.status(200).json({
      message: "Marketplace item fetched successfully",
      data: marketplaceIPackage,
    });
  } catch (error) {
    console.error("Error fetching marketplace item:", error);
    res
      .status(500)
      .json({
        message: "Failed to fetch marketplace item",
        error: error.message,
      });
  }
});

exports.getAllCrops = asyncHandler(async (req, res) => {
  const { buyerType } = req.query;

  try {
    const crops = await packageDAO.getAllCrops({ buyerType });

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    if (!crops || crops.length === 0) {
      return res.status(404).json({ message: "No crops found" });
    }

    res.status(200).json({
      message: "Crops fetched successfully",
      data: crops,
    });
  } catch (error) {
    console.error("❌ Error fetching crops:", error);
    res
      .status(500)
      .json({ message: "Failed to fetch crops", error: error.message });
  }
});

exports.getCropById = async (req, res) => {
  const cropId = req.params.cropId;

  try {
    const crop = await packageDAO.getCropById(cropId);

    if (!crop) {
      return res.status(404).json({ message: "Crop not found" });
    }

    res.status(200).json({
      message: "Crop fetched successfully",
      data: crop,
    });
  } catch (error) {
    console.error(" Error fetching crop:", error);
    res
      .status(500)
      .json({ message: "Failed to fetch crop", error: error.message });
  }
};

exports.getPackageItemByProductId = asyncHandler(async (req, res) => {
  const { packageId, productId } = req.params;

  // Validate parameters
  if (!packageId || isNaN(packageId)) {
    return res.status(400).json({ message: "Invalid package ID" });
  }

  if (!productId || isNaN(productId)) {
    return res.status(400).json({ message: "Invalid product ID" });
  }

  try {
    // Get package item details using packageId and productId (mpItemId)
    const packageItemDetails = await packageDAO.getPackageItemByProductId(
      packageId,
      productId,
    );

    // Check if package item exists
    if (!packageItemDetails) {
      return res.status(404).json({
        message: `Package item not found for packageId: ${packageId}, productId: ${productId}`,
      });
    }

    // Send successful response with the package item details
    res.status(200).json({
      message: "Package item details fetched successfully",
      data: packageItemDetails,
    });
  } catch (error) {
    console.error("Error fetching package item details:", error);
    res.status(500).json({
      message: "Failed to fetch package item details",
      error: error.message,
    });
  }
});

exports.getChangeByValue = asyncHandler(async (req, res) => {
  const { mpItemId } = req.params;

  if (!mpItemId || isNaN(mpItemId)) {
    return res.status(400).json({ message: "Invalid marketplace item ID" });
  }
  try {
    const marketplaceItem = await packageDAO.getChangeByValue(mpItemId);

    if (!marketplaceItem) {
      return res.status(404).json({ message: "Marketplace item not found" });
    }

    res.status(200).json({
      message: "Marketplace item fetched successfully",
      data: marketplaceItem,
    });
  } catch (error) {
    console.error("Error fetching marketplace item:", error);
    res
      .status(500)
      .json({
        message: "Failed to fetch marketplace item",
        error: error.message,
      });
  }
});

exports.validatePackageItems = asyncHandler(async (req, res) => {
  const { packageId, itemIds } = req.body;
  try {
    const result = await packageDAO.checkDisabledItems(packageId, itemIds);
    const hasDisabled = result.packageDisabled || result.disabledItems.length > 0;
    res.status(200).json({
      success: true,
      hasDisabled,
      data: result
    });
  } catch (error) {
    console.error("Error validating package items:", error);
    res.status(500).json({
      success: false,
      message: "Internal Server Error"
    });
  }
});

// Broadcast package updates to all connected mobile clients
exports.notifyPackageUpdate = asyncHandler(async (req, res) => {
  try {
    const io = req.app.get("io");
    const payload = req.body || {};

    // 1. Refresh in-memory cache with fresh data from database
    let freshPackages = [];
    try {
      freshPackages = await packageCache.refreshPackageCache();
    } catch (cacheErr) {
      console.warn("⚠️ [PackageService] Could not refresh cache, invalidating instead:", cacheErr.message);
      packageCache.clearPackageCache();
    }

    // 2. Emit real-time WebSocket event to all connected SalesDash apps with updated data
    if (io) {
      const broadcastData = freshPackages && freshPackages.length > 0 ? freshPackages : payload;
      io.emit("packagesUpdated", broadcastData);
      io.emit("packageUpdated", broadcastData);
    }

    res.status(200).json({
      success: true,
      message: "Package cache refreshed and socket broadcast emitted successfully",
      count: freshPackages.length,
      action: payload.action || "update",
    });
  } catch (error) {
    console.error("Error broadcasting package update:", error);
    res.status(500).json({
      success: false,
      message: "Failed to broadcast package update",
    });
  }
});

exports.getPackageAddons = asyncHandler(async (req, res) => {
  const { packageId } = req.params;

  if (!packageId || isNaN(packageId)) {
    return res.status(400).json({ message: "Invalid package ID", data: [] });
  }

  try {
    const addons = await packageDAO.getPackageAddons(Number(packageId));

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    return res.status(200).json({
      message:
        addons.length > 0
          ? "Add-on packages fetched successfully"
          : "No active add-on packages found",
      data: addons,
    });
  } catch (error) {
    console.error("Error fetching add-on packages:", error);
    return res.status(500).json({
      message: "Failed to fetch add-on packages",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

exports.getPackageItemProducts = asyncHandler(async (req, res) => {
  const productTypeId = parseInt(req.params.productTypeId, 10);
  const buyerType = req.query.buyerType || "Retail";

  if (!Number.isInteger(productTypeId) || productTypeId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid productTypeId",
      data: [],
    });
  }

  try {
    const products = await packageDAO.getPackageItemProducts(
      productTypeId,
      buyerType,
    );

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    return res.status(200).json({
      success: true,
      message: "Product type items fetched successfully",
      data: products,
    });
  } catch (error) {
    console.error("Error fetching product type items:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch product type items",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});


