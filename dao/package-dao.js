const db = require("../startup/database");

exports.getAllPackages = async (filters = {}) => {
  return new Promise((resolve, reject) => {
    let query = `
        SELECT DISTINCT 
            mp.id, 
            mp.displayName, 
            mp.image, 
            mp.status, 
            mp.created_at AS createdAt, 
            mp.description, 
            mp.productPrice, 
            mp.packingFee, 
            mp.serviceFee,
            mp.packageFee,
            mp.isValid,
            mp.packageType,
            DATE_FORMAT(mp.startDate, '%Y-%m-%d') AS startDate,
            DATE_FORMAT(mp.endDate, '%Y-%m-%d') AS endDate,
            COUNT(dpi.id) as itemCount
        FROM marketplacepackages mp
        INNER JOIN definepackage dp ON mp.id = dp.packageId
        INNER JOIN definepackageitems dpi ON dp.id = dpi.definePackageId
        WHERE mp.isValid = 1
          AND mp.useOfPack = ?
        `;

    const queryParams = [filters.useOfPack || "Main"];

    // Add status filter
    if (filters.status) {
      query += ` AND mp.status = ?`;
      queryParams.push(filters.status);
    }

    // Add price range filters
    if (filters.minPrice !== null && filters.minPrice !== undefined) {
      query += ` AND mp.productPrice >= ?`;
      queryParams.push(filters.minPrice);
    }

    if (filters.maxPrice !== null && filters.maxPrice !== undefined) {
      query += ` AND mp.productPrice <= ?`;
      queryParams.push(filters.maxPrice);
    }

    // Add search filter (searches in displayName and description)
    if (filters.search) {
      query += ` AND (mp.displayName LIKE ? OR mp.description LIKE ?)`;
      const searchTerm = `%${filters.search}%`;
      queryParams.push(searchTerm, searchTerm);
    }

    // Group by to handle DISTINCT with COUNT
    query += ` GROUP BY mp.id, mp.displayName, mp.image, mp.status, mp.created_at, mp.description, mp.productPrice, mp.packingFee, mp.serviceFee, mp.packageFee, mp.isValid, mp.packageType, mp.startDate, mp.endDate`;

    // Add ordering
    query += ` ORDER BY mp.displayName ASC`;

    // Add pagination
    if (filters.limit) {
      query += ` LIMIT ? OFFSET ?`;
      queryParams.push(filters.limit, filters.offset || 0);
    }

    db.collectionofficer.query(query, queryParams, (error, results) => {
      if (error) {
        console.error("Error fetching packages:", error);
        reject(error);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getItemsByPackageId = async (packageId) => {
  return new Promise((resolve, reject) => {
    const query = `
        SELECT 
            pt.typeName AS name, 
            pd.id,
            pd.qty,
            pd.productTypeId
        FROM producttypes pt
        INNER JOIN packagedetails pd ON  pd.productTypeId = pt.id 
        WHERE pd.packageId = ?
        `;

    db.collectionofficer.query(query, [packageId], (error, results) => {
      if (error) {
        console.error("Error fetching items for package:", error);
        reject(error);
      } else {
        resolve(results);
      }
    });
  });
};

exports.getMarketplaceItemDetails = async (mpItemId) => {
  return new Promise((resolve, reject) => {
    const query = `
        SELECT 
          id,
          displayName,
          normalPrice, 
          discountedPrice, 
          unitType, 
          startValue, 
          changeby
        FROM marketplaceitems
        WHERE id = ?;
        `;

    db.collectionofficer.query(query, [mpItemId], (error, results) => {
      if (error) {
        console.error("Error fetching marketplace item details:", error);
        reject(error);
      } else {
        resolve(results.length > 0 ? results[0] : null);
      }
    });
  });
};

exports.getMarketplacePackage = async (packageId) => {
  return new Promise((resolve, reject) => {
    const query = `
        SELECT 
          id,
          displayName,
          description,
          packageType,
          DATE_FORMAT(startDate, '%Y-%m-%d') AS startDate,
          DATE_FORMAT(endDate, '%Y-%m-%d') AS endDate
        FROM marketplacepackages
        WHERE id = ?;
        `;

    db.collectionofficer.query(query, [packageId], (error, results) => {
      if (error) {
        console.error("Error fetching package details:", error);
        reject(error);
      } else {
        resolve(results.length > 0 ? results[0] : null);
      }
    });
  });
};

exports.getAllCrops = async (queryParams) => {
  try {
    const isWholesale =
      queryParams?.buyerType &&
      String(queryParams.buyerType).toLowerCase() === "wholesale";

    const category = isWholesale ? "wholesale" : "retail";

    const query = `
      SELECT 
        mpi.id, mpi.varietyId, mpi.displayName, mpi.category,
        mpi.normalPrice, mpi.discountedPrice, mpi.discount,
        mpi.promo, mpi.unitType, mpi.startValue, mpi.changeby, mpi.tags
      FROM marketplaceitems mpi
      WHERE LOWER(mpi.category) = ?
        AND mpi.isEnable = 1
      ORDER BY mpi.displayName ASC;
    `;
    const [results] = await db.collectionofficer.promise().query(query, [category]);
    return results;
  } catch (error) {
    console.error("Error fetching crops:", error);
    throw new Error("Database error: " + error.message);
  }
};

exports.getCropById = async (id) => {
  try {
    const query = `
            SELECT 
                id, varietyId, displayName, category, 
                normalPrice, discountedPrice, discount, 
                promo, unitType, startValue, changeby, displayType 
            FROM marketplaceitems 
            WHERE id = ?;
        `;

    const [results] = await db.collectionofficer.promise().query(query, [id]);

    return results[0];
  } catch (error) {
    console.error("Error fetching crop by ID:", error);
    throw new Error("Database error: " + error.message);
  }
};

exports.getPackageItemByProductId = async (packageId, productId) => {
  return new Promise((resolve, reject) => {
    const query = `
        SELECT 
          pd.id,
          pd.packageId,
          pd.mpItemId,
          pd.quantity,
          pd.quantityType,
          pd.price,
          pd.discount,
          pd.discountedPrice,
          mi.displayName,
          mi.normalPrice as marketplacePrice,
          mi.discountedPrice as marketplaceDiscountedPrice,
          mi.unitType,
          mi.startValue,
          mi.changeby
        FROM collection_officer.packagedetails pd
        LEFT JOIN marketplaceitems mi ON pd.mpItemId = mi.id
        WHERE pd.packageId = ? AND pd.mpItemId = ?;
        `;

    db.collectionofficer.query(query, [packageId, productId], (error, results) => {
      if (error) {
        console.error("Error fetching package item details:", error);
        reject(error);
      } else {
        if (results.length > 0) {
          const result = results[0];
          resolve({
            id: result.id,
            packageId: result.packageId,
            mpItemId: result.mpItemId,
            name: result.displayName,
            displayName: result.displayName,
            quantity: result.quantity,
            quantityType: result.quantityType,
            price: result.price,
            discount: result.discount,
            discountedPrice: result.discountedPrice,
            normalPrice: result.marketplacePrice,
            unitType: result.unitType,
            startValue: result.startValue,
            changeby: result.changeby,
          });
        } else {
          resolve(null);
        }
      }
    });
  });
};

exports.getChangeByValue = async (mpItemId) => {
  return new Promise((resolve, reject) => {
    const query = `
        SELECT 
          id,       
          discountedPrice, 
          unitType, 
          startValue, 
          changeby,
          maxQuantity
        FROM marketplaceitems
        WHERE id = ?;
        `;

    db.collectionofficer.query(query, [mpItemId], (error, results) => {
      if (error) {
        console.error("Error fetching marketplace item details:", error);
        reject(error);
      } else {
        resolve(results.length > 0 ? results[0] : null);
      }
    });
  });
};

exports.checkDisabledItems = async (packageId, itemIds) => {
  const result = {
    packageDisabled: false,
    disabledItems: []
  };

  if (packageId) {
    // 1. Check if package itself is disabled
    const packageQuery = `SELECT status FROM marketplacepackages WHERE id = ?`;
    const [packages] = await db.collectionofficer.promise().query(packageQuery, [packageId]);
    if (packages.length > 0 && packages[0].status === "Disabled") {
      result.packageDisabled = true;
    }
  }

  if (itemIds && itemIds.length > 0) {
    const placeholders = itemIds.map(() => "?").join(",");
    const itemsQuery = `
      SELECT id, displayName
      FROM marketplaceitems
      WHERE id IN (${placeholders}) AND isEnable = 0
    `;
    const [disabledItems] = await db.collectionofficer.promise().query(itemsQuery, itemIds);
    if (disabledItems.length > 0) {
      result.disabledItems.push(...disabledItems.map(item => ({ id: item.id, displayName: item.displayName })));
    }
  }

  return result;
};

exports.getPackageAddons = async (mainPackageId) => {
  const addonsQuery = `
    SELECT
      mp.id,
      mp.displayName,
      mp.image,
      mp.description,
      mp.productPrice,
      mp.packingFee,
      mp.serviceFee,
      mp.packageFee,
      mp.packageType,
      mp.status,
      mp.isValid,
      mp.useOfPack,
      COALESCE((
        SELECT SUM((COALESCE(mi.discountedPrice, 0) - COALESCE(mi.pkgBasePrice, 0)) * COALESCE(dpi.qty, 0))
        FROM definepackage dp
        INNER JOIN definepackageitems dpi ON dp.id = dpi.definePackageId
        INNER JOIN marketplaceitems mi ON dpi.productId = mi.id
        WHERE dp.packageId = mp.id
      ), 0) AS savings
    FROM packageaddon pa
    INNER JOIN marketplacepackages mp ON pa.subId = mp.id
    WHERE pa.mainId = ?
      AND mp.isValid = 1
      AND mp.status = 'Enabled'
    ORDER BY mp.displayName ASC
  `;

  const [addons] = await db.collectionofficer
    .promise()
    .query(addonsQuery, [mainPackageId]);

  if (!addons || addons.length === 0) {
    return [];
  }

  const addonIds = addons.map((a) => a.id);
  const placeholders = addonIds.map(() => "?").join(",");

  const itemsQuery = `
    SELECT
      pd.packageId,
      pt.typeName AS name,
      pd.qty,
      pd.productTypeId
    FROM packagedetails pd
    INNER JOIN producttypes pt ON pd.productTypeId = pt.id
    WHERE pd.packageId IN (${placeholders})
    ORDER BY pd.id ASC
  `;

  const [itemRows] = await db.collectionofficer
    .promise()
    .query(itemsQuery, addonIds);

  const itemsByPackage = {};
  for (const row of itemRows) {
    if (!itemsByPackage[row.packageId]) {
      itemsByPackage[row.packageId] = [];
    }
    itemsByPackage[row.packageId].push({
      name: row.name,
      qty: row.qty,
      productTypeId: row.productTypeId,
    });
  }

  return addons.map((addon) => {
    const rawSavings = parseFloat(addon.savings) || 0;
    return {
      ...addon,
      savings: rawSavings > 0 ? rawSavings : 0,
      items: itemsByPackage[addon.id] || [],
    };
  });
};

/**
 * Returns unique enabled marketplace items belonging to a product type
 * for the "what's included" info popup on package/add-on items.
 */
exports.getPackageItemProducts = async (productTypeId, buyerType = "Retail") => {
  const query = `
    SELECT
      m.id,
      m.displayName
    FROM marketplaceitems m
    WHERE m.productTypeId = ?
      AND LOWER(m.category) = LOWER(?)
      AND (m.isEnable = 1 OR m.isEnable IS NULL)
    ORDER BY m.displayName ASC
  `;

  const [rows] = await db.collectionofficer
    .promise()
    .query(query, [productTypeId, buyerType || "Retail"]);

  const seen = new Set();
  return (rows || []).filter((row) => {
    const key = String(row.displayName || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

