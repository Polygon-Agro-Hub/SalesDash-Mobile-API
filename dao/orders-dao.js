const db = require("../startup/database");
const orderSmsHelper = require("../services/order-sms-helper");
const QRCode = require("qrcode");
const uploadFileToS3 = require("../middleware/s3upload");

exports.processOrder = async (orderData, salesAgentId) => {
  console.time("process-order");
  const orderPlacedDate = new Date();
  let connection;
  let transactionStarted = false;

  try {
    // Get connection from pool
    connection = await db.collectionofficer.promise().getConnection();

    // Start transaction
    await connection.beginTransaction();
    transactionStarted = true;

    // STEP 1: Get user details from marketplaceusers
    const userDetails = await getUserDetails(connection, orderData.userId);

    // STEP 2: Insert main order record FIRST
    const orderId = await insertMainOrder(
      connection,
      orderData,
      salesAgentId,
      userDetails,
    );

    // STEP 3: Insert into processorders table SECOND
    const rawScheduleType = orderData.sheduleType || orderData.scheduleType;
    let normScheduleType = "One Time";
    if (
      rawScheduleType === "Once a Week" ||
      rawScheduleType === "Twice a Week"
    ) {
      normScheduleType = rawScheduleType;
    }

    let processOrderId;
    let processOrderIds = [];

    const epsdProcessOrderIds = [];

    const isRecurring =
      normScheduleType === "Once a Week" || normScheduleType === "Twice a Week";

    if (isRecurring) {
      const rawDates = [];
      if (
        Array.isArray(orderData.calculatedOrders) &&
        orderData.calculatedOrders.length > 0
      ) {
        for (const o of orderData.calculatedOrders) {
          const d = o.dateStr || o.date;
          const ymd = formatDateYmdLocal(d);
          if (ymd) rawDates.push(ymd);
        }
      }

      if (rawDates.length === 0) {
        const daysArr =
          orderData.selectedDays ||
          orderData.recurringDays ||
          (normScheduleType === "Twice a Week" ? ["Tu", "Sa"] : ["Tu"]);
        const numWeeks =
          parseInt(orderData.validityPeriod || orderData.validityWeeks, 10) ||
          4;
        const minDate = new Date();
        const isWholesaleBuyer =
          String(orderData.buyerType || userDetails?.buyerType || "").toLowerCase() === "wholesale" ||
          Number(orderData.isWholesale) === 1;
        const isAlacarte = !isWholesaleBuyer && Number(orderData.isPackage) !== 1;
        const recurringExtraDays = isAlacarte || isWholesaleBuyer ? 2 : 3;
        minDate.setDate(minDate.getDate() + recurringExtraDays);
        minDate.setHours(0, 0, 0, 0);

        daysArr.forEach((d) => {
          const targetDay = DAY_MAP[d] !== undefined ? DAY_MAP[d] : 2;
          const firstDate = new Date(minDate);
          while (firstDate.getDay() !== targetDay) {
            firstDate.setDate(firstDate.getDate() + 1);
          }
          for (let w = 0; w < numWeeks; w++) {
            const nextDate = new Date(firstDate);
            nextDate.setDate(firstDate.getDate() + w * 7);
            const ymd = formatDateYmdLocal(nextDate);
            if (ymd) rawDates.push(ymd);
          }
        });
      }

      const allScheduleDateStrings = Array.from(new Set(rawDates)).sort((a, b) =>
        a.localeCompare(b),
      );
      if (allScheduleDateStrings.length === 0) {
        throw new Error("No valid schedule dates found for recurring order");
      }

      const firstScheduleDateStr = allScheduleDateStrings[0];
      const lastScheduleDateStr =
        allScheduleDateStrings[allScheduleDateStrings.length - 1];
      const firstScheduleDate = parseLocalYmdDate(firstScheduleDateStr);
      const totalOrderCount = allScheduleDateStrings.length;
      const remainingOrderCount = Math.max(0, totalOrderCount - 1);

      // Insert only the 1st scheduled processorders row; remaining deliveries are tracked in ordersubcriptions
      const meta = { skipQrCodeIfUnconfirmed: true };
      const firstProcessOrderId = await insertProcessOrder(
        connection,
        orderId,
        orderData,
        firstScheduleDate,
        userDetails,
        meta,
      );
      processOrderIds.push(firstProcessOrderId);
      if (meta.isEpsdDate) epsdProcessOrderIds.push(firstProcessOrderId);
      processOrderId = firstProcessOrderId;

      await createOrderSubscription(connection, {
        orderId,
        lastSheduleDate: lastScheduleDateStr,
        allSheduleDates: allScheduleDateStrings,
        allocatedAmount: null,
        usedallocated: null,
        packPrice: null,
        ordCount: totalOrderCount,
        remainOrdCount: remainingOrderCount,
        grpStatus: "Active",
      });
    } else {
      // One Time
      const date1 = parseDateValue(orderData.sheduleDate);

      // meta receives qualifiesForAutoConfirm / isEpsdDate from insertProcessOrder
      const meta = { onlyGenerateQrIfEpsdAndCash: true };
      processOrderId = await insertProcessOrder(
        connection,
        orderId,
        orderData,
        date1,
        userDetails,
        meta,
      );
      processOrderIds = [processOrderId];
      if (meta.isEpsdDate) epsdProcessOrderIds.push(processOrderId);
    }

    await assignCenterToOrder(connection, orderId, orderData, userDetails);

    // STEP 4: Insert address data based on building type
    await insertAddressData(connection, orderId, orderData, userDetails);

    await updateSalesAgentStars(connection, salesAgentId);

    await updateUserCreditInfo(connection, orderData.userId);

    // STEP 5: Process order based on isPackage flag
    if (orderData.isPackage === 1) {
      // Package order - Insert into orderpackage table for each processOrderId
      for (const pId of processOrderIds) {
        await insertOrderPackage(connection, pId, orderData);
      }

      // Insert additional items for each process order (Delivery 1 = Delivery 2 = Delivery 3...)
      for (const pId of processOrderIds) {
        if (orderData.items && orderData.items.length > 0) {
          await insertAdditionalItems(
            connection,
            orderId,
            orderData.items,
            pId,
          );
        }

        if (orderData.additionalItems && orderData.additionalItems.length > 0) {
          await insertAdditionalItems(
            connection,
            orderId,
            orderData.additionalItems,
            pId,
          );
        }
      }
    } else {
      // Regular order (isPackage = 0) - Insert items for each process order
      for (const pId of processOrderIds) {
        await processRegularOrderItems(connection, orderId, orderData, pId);
      }
    }

    const isCardPayment =
      orderData.paymentMethod &&
      String(orderData.paymentMethod).toLowerCase().includes("card");

    let reminderRows = [];
    if (isCardPayment && epsdProcessOrderIds.length > 0) {
      const polygonNotificationService = require("../services/polygon-notification-service");

      const [procRows] = await connection.query(
        `SELECT id, invNo, sheduleDate FROM processorders WHERE id IN (?)`,
        [epsdProcessOrderIds],
      );
      reminderRows = procRows || [];

      for (const row of reminderRows) {
        const { title, message } =
          polygonNotificationService.buildPaymentReminderContent({
            processOrderId: row.id,
            invNo: row.invNo,
            scheduledDate: row.sheduleDate,
            orderPlacedDate,
          });

        await connection.query(
          `INSERT INTO collection_officer.ordernotfication
             (orderId, Title, message, isRead, createdAt)
           VALUES (?, ?, ?, 0, NOW())`,
          [row.id, title, message],
        );
      }
    }

    // Commit transaction if everything succeeded
    await connection.commit();
    transactionStarted = false;

    // STEP 6: Send order confirmation SMS after successful order processing
    try {
      await sendOrderConfirmationSMS(
        orderId,
        processOrderId,
        orderData.userId,
        userDetails,
        orderData,
        connection,
      );
    } catch (smsError) {
      // Log SMS error but don't fail the entire order since it's already committed
      console.error("Failed to send order confirmation SMS:", smsError);
    }

    // STEP 7: Push + Socket only (DB row already inserted inside the transaction above)
    if (reminderRows.length > 0) {
      try {
        const polygonNotificationService = require("../services/polygon-notification-service");
        for (const row of reminderRows) {
          polygonNotificationService
            .notifyPolygonPaymentReminder({
              processOrderId: row.id,
              invNo: row.invNo,
              scheduledDate: row.sheduleDate,
              orderPlacedDate,
              userId: orderData.userId,
              skipDbInsert: true,
            })
            .catch((err) =>
              console.warn(
                `⚠️ [Payment Reminder] push/socket failed for ${row.id}:`,
                err?.message,
              ),
            );
        }
      } catch (notifErr) {
        console.warn("⚠️ [Payment Reminder] dispatch failed:", notifErr?.message);
      }
    }

    let primaryInvoiceNumber = null;
    if (processOrderId) {
      const [invRows] = await connection.execute(
        `SELECT invNo FROM collection_officer.processorders WHERE id = ? LIMIT 1`,
        [processOrderId],
      );
      if (invRows.length > 0) {
        primaryInvoiceNumber = invRows[0].invNo;
      }
    }

    console.timeEnd("process-order");
    return {
      orderId,
      processOrderId,
      processOrderIds,
      invoiceNumber: primaryInvoiceNumber,
    };
  } catch (error) {
    console.error("Error in processOrder:", error);

    // Rollback transaction if connection exists and transaction was started
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Critical Error: Failed to rollback transaction:",
          rollbackError,
        );
      }
    }

    throw new Error(`Order processing failed: ${error.message}`);
  } finally {
    // Release connection back to pool
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error("Error releasing connection:", releaseError);
      }
    }
  }
};

// Helper function to get user details from marketplaceusers
async function getUserDetails(connection, userId) {
  const [userResult] = await connection.query(
    `SELECT id, salesAgent, googleId, cusId, title, firstName, lastName, 
         phoneCode, phoneNumber, buyerType, email
         FROM marketplaceusers WHERE id = ?`,
    [userId],
  );

  if (!userResult || userResult.length === 0) {
    throw new Error(`User not found with ID: ${userId}`);
  }

  return userResult[0];
}

// Helper function to get building type integer value
function getBuildingTypeInt(buildingType) {
  const buildingTypeMapping = {
    house: 1,
    House: 1,
    1: 1,
    1: 1,
    apartment: 2,
    Apartment: 2,
    2: 2,
    2: 2,
    condo: 3,
    Condo: 3,
    3: 3,
    3: 3,
    office: 4,
    Office: 4,
    4: 4,
    4: 4,
  };
  return buildingTypeMapping[buildingType] || 1;
}

const DAY_MAP = { Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6, Su: 0 };


function parseDateValue(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  if (typeof val === "string") {
    const parsed = new Date(val);
    if (!isNaN(parsed.getTime())) return parsed;
    const match = val.match(/^(\d{1,2})\s([A-Za-z]{3})\s(\d{4})$/);
    if (match) {
      const monthNames = [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "May",
        "Jun",
        "Jul",
        "Aug",
        "Sep",
        "Oct",
        "Nov",
        "Dec",
      ];
      const m = monthNames.indexOf(match[2]);
      if (m !== -1) {
        return new Date(parseInt(match[3], 10), m, parseInt(match[1], 10));
      }
    }
  }
  return null;
}

async function assignCenterToOrder(
  connection,
  orderId,
  orderData,
  userDetails,
) {
  try {
    let city = null;

    // Step 1: Get city based on deliveryAddress
    if (orderData.deliveryAddress && orderData.deliveryAddress.city) {
      city = orderData.deliveryAddress.city;
    }

    if (!city) {
      console.warn(
        `No city found for userId ${orderData.userId}, skipping center assignment.`,
      );
      return;
    }

    // Step 2: Match city in collection_officer.deliverycharge → get id
    const [deliveryChargeResult] = await connection.query(
      "SELECT id FROM collection_officer.deliverycharge WHERE city = ? LIMIT 1",
      [city],
    );

    if (!deliveryChargeResult || deliveryChargeResult.length === 0) {
      console.warn(
        `No delivery charge found for city "${city}", skipping center assignment.`,
      );
      return;
    }

    const deliveryChargeId = deliveryChargeResult[0].id;

    // Step 3: Get companyCenterId from centerowncity (this is the FK to distributedcompanycenter)
    const [centerOwnCityResult] = await connection.query(
      "SELECT companyCenterId FROM collection_officer.centerowncity WHERE cityId = ? LIMIT 1",
      [deliveryChargeId],
    );

    if (!centerOwnCityResult || centerOwnCityResult.length === 0) {
      console.warn(
        `No center found for deliveryChargeId ${deliveryChargeId}, skipping center assignment.`,
      );
      return;
    }

    // Step 4: Use companyCenterId 
    const companyCenterId = centerOwnCityResult[0].companyCenterId;

    await connection.query(
      "UPDATE orders SET assignCoMCenId = ? WHERE id = ?",
      [companyCenterId, orderId],
    );
  } catch (error) {
    console.error("Error in assignCenterToOrder:", error);
  }
}

async function insertMainOrder(
  connection,
  orderData,
  salesAgentId,
  userDetails,
) {
  const {
    userId,
    orderApp = "Dash",
    delivaryMethod = "Delivery",
    centerId = null,
    isCoupon = 0,
    couponValue = 0,
    total,
    fullTotal,
    discount = 0,
    sheduleType = "One Time",
    scheduleType,
    sheduleDate,
    sheduleTime,
    validityPeriod,
    validityWeeks,
    selectedDays,
    recurringDays,
    isPackage,
    deliveryCharge = 0,
    isFinalizeImdt = 0,
    isPaySMS = 0,
  } = orderData;

  const rawScheduleType = sheduleType || scheduleType;
  let normScheduleType = "One Time";
  if (rawScheduleType === "Once a Week" || rawScheduleType === "Twice a Week") {
    normScheduleType = rawScheduleType;
  }

  const isRecurring =
    normScheduleType === "Once a Week" || normScheduleType === "Twice a Week";
  const parsedValidityPeriod = isRecurring
    ? parseInt(validityPeriod || validityWeeks, 10) || null
    : null;

  const rawDays = selectedDays || recurringDays;
  let parsedSelectedDays = null;
  if (isRecurring && rawDays) {
    if (typeof rawDays === "string") {
      parsedSelectedDays = rawDays;
    } else if (Array.isArray(rawDays)) {
      parsedSelectedDays = JSON.stringify(rawDays);
    }
  }

  // Normalize a phone number: strip country code / leading 0, return last 9 digits
  const normalizePhone = (raw) => {
    if (!raw) return null;
    // Remove spaces, dashes, parentheses
    let digits = String(raw).replace(/[\s\-().+]/g, "");
    // Strip leading country code 94 (Sri Lanka) if longer than 9 digits
    if (digits.startsWith("94") && digits.length > 9) {
      digits = digits.slice(2);
    }
    // Strip leading 0
    if (digits.startsWith("0")) {
      digits = digits.slice(1);
    }
    // Always return the last 9 digits
    return digits.slice(-9);
  };

  const orderTitle = (
    orderData.deliveryAddress?.billingTitle ||
    userDetails.title ||
    ""
  )
    .trim()
    .replace(/\.$/, "");
  const orderFullName = orderData.deliveryAddress?.billingName
    ? orderData.deliveryAddress.billingName.trim()
    : `${userDetails.firstName} ${userDetails.lastName}`.trim();

  // phonecode1 is always "+94"
  const orderPhonecode1 = "+94";
  const orderPhone1 = normalizePhone(
    orderData.deliveryAddress?.billingPhone1 || userDetails.phoneNumber,
  );

  // Optional second phone
  const orderPhonecode2 =
    orderData.deliveryAddress?.billingPhone2 || orderData.phone2 ? "+94" : null;
  const orderPhone2 = normalizePhone(
    orderData.deliveryAddress?.billingPhone2 || orderData.phone2 || null,
  );

  // Get longitude and latitude from userDetails / deliveryAddress
  const longitude =
    orderData.deliveryAddress?.longitude || userDetails.longitude || null;
  const latitude =
    orderData.deliveryAddress?.latitude || userDetails.latitude || null;

  // Use House or Apartment for buildingType in orders table
  const rawBuildingType = orderData.deliveryAddress?.type || "House";
  const buildingTypeIntForOrder = getBuildingTypeInt(rawBuildingType);
  const buildingTypeForOrder =
    buildingTypeIntForOrder === 2 ||
      buildingTypeIntForOrder === 3 ||
      buildingTypeIntForOrder === 4
      ? "Apartment"
      : "House";

  // Format date if needed
  let formattedDate = sheduleDate;
  if (
    sheduleDate &&
    typeof sheduleDate === "string" &&
    sheduleDate.match(/^\d{1,2}\s[A-Za-z]{3}\s\d{4}$/)
  ) {
    const dateParts = sheduleDate.split(" ");
    const day = parseInt(dateParts[0], 10);
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const month = monthNames.indexOf(dateParts[1]) + 1;
    const year = parseInt(dateParts[2], 10);
    formattedDate = `${year}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
  }

  // Insert order record with user data from marketplaceusers table INCLUDING longitude, latitude, validityPeriod, and selectedDays (sheduleDate is stored only in processorders)
  const [result] = await connection.query(
    `INSERT INTO orders (
          userId,  orderApp, delivaryMethod, centerId, buildingType,
          title, fullName, phonecode1, phone1, phonecode2, phone2,
          sheduleType, validityPeriod, selectedDays, sheduleTime, isPackage, 
          longitude, latitude, isFinalizeImdt, isPaySMS, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      userId,
      orderApp,
      delivaryMethod,
      centerId,
      buildingTypeForOrder,
      orderTitle,
      orderFullName,
      orderPhonecode1,
      orderPhone1,
      orderPhonecode2,
      orderPhone2,
      normScheduleType,
      parsedValidityPeriod,
      parsedSelectedDays,
      sheduleTime,
      isPackage,
      longitude,
      latitude,
      isFinalizeImdt ? 1 : 0,
      isPaySMS ? 1 : 0,
    ],
  );

  return result.insertId;
}

async function generateQRCode(text) {
  try {
    // Generate QR code as buffer
    const qrCodeBuffer = await QRCode.toBuffer(text, {
      errorCorrectionLevel: "M",
      type: "png",
      quality: 0.92,
      margin: 1,
      width: 300,
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    });

    // Upload to R2 using existing middleware
    const fileName = `${text}.png`;
    const keyPrefix = "qrcodes/invoices";

    const publicUrl = await uploadFileToS3(qrCodeBuffer, fileName, keyPrefix);

    return publicUrl;
  } catch (error) {
    console.error("Error generating QR code:", error);
    throw new Error(`QR Code generation failed: ${error.message}`);
  }
}

const BONUS_PER_TIER = 250;
const TIER_THRESHOLD = 25000;

async function updateUserCreditInfo(connection, userId) {
  // Lock the user row so two concurrent requests can't double-apply a bonus
  const [userRows] = await connection.query(
    `SELECT creditLimit, creditLimitBonusTier
       FROM marketplaceusers WHERE id = ? FOR UPDATE`,
    [userId],
  );
  if (!userRows.length) throw new Error(`User not found with ID: ${userId}`);

  const currentCreditLimit = parseFloat(userRows[0].creditLimit || 0);
  const currentTierCount = Math.floor(
    parseFloat(userRows[0].creditLimitBonusTier || 0) / TIER_THRESHOLD,
  );

  // Count total delivered amount from processorders
  const [rows] = await connection.query(
    `SELECT COALESCE(SUM(p.fullTotal), 0) AS deliveredTotal
       FROM processorders p
       JOIN orders o ON p.orderid = o.id
      WHERE o.userId = ?
        AND p.status IN ('Delivered', 'Picked up')`,
    [userId],
  );
  const deliveredTotal = parseFloat(rows[0].deliveredTotal || 0);

  const earnedTierCount = Math.floor(deliveredTotal / TIER_THRESHOLD);
  const finalTierCount = Math.max(currentTierCount, earnedTierCount);
  const newTiersCrossed = finalTierCount - currentTierCount;

  const finalCreditLimit =
    currentCreditLimit + newTiersCrossed * BONUS_PER_TIER;
  const finalTierValue = finalTierCount * TIER_THRESHOLD;

  // Only write when a new tier was crossed
  if (newTiersCrossed > 0) {
    await connection.query(
      `UPDATE marketplaceusers
          SET creditLimit = ?, creditLimitBonusTier = ?
        WHERE id = ?`,
      [finalCreditLimit, finalTierValue, userId],
    );
  }

  return {
    deliveredTotal,
    creditLimit: finalCreditLimit,
    creditLimitBonusTier: finalTierValue,
  };
}

function getColomboNow(dateObj = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  });
  const parts = formatter.formatToParts(dateObj);
  const getPart = (type) =>
    parseInt(parts.find((p) => p.type === type).value, 10);
  const hourVal = getPart("hour");
  const hour = hourVal === 24 ? 0 : hourVal;
  return {
    year: getPart("year"),
    month: getPart("month") - 1,
    day: getPart("day"),
    hour,
    isAfterCutoff: hour >= 18,
  };
}

function formatDateYmdLocal(val) {
  if (!val) return null;
  if (typeof val === "string") {
    const isoMatch = val.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
  }
  const parsed = val instanceof Date ? val : parseDateValue(val);
  if (!parsed || isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalYmdDate(ymd) {
  const [year, month, day] = String(ymd).split("-").map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

/**
 * Generates an invoice number on a separate pool connection when available so the
 * stored procedure's internal COMMIT does not prematurely commit the outer order transaction.
 */
async function generateInvoiceNumber(fallbackConnection) {
  const poolPromise =
    db.collectionofficer && typeof db.collectionofficer.promise === "function"
      ? db.collectionofficer.promise()
      : null;

  if (poolPromise && typeof poolPromise.getConnection === "function") {
    const invConn = await poolPromise.getConnection();
    try {
      await invConn.query("CALL generate_invoice_number(@new_inv_no)");
      const [invNoResult] = await invConn.query("SELECT @new_inv_no AS inv_no");
      return invNoResult[0].inv_no;
    } finally {
      invConn.release();
    }
  }

  await fallbackConnection.query("CALL generate_invoice_number(@new_inv_no)");
  const [invNoResult] = await fallbackConnection.query(
    "SELECT @new_inv_no AS inv_no",
  );
  return invNoResult[0].inv_no;
}

/**
 * Persists the recurring delivery schedule metadata for an order.
 */
async function createOrderSubscription(connection, subscriptionData) {
  const {
    orderId,
    lastSheduleDate,
    allSheduleDates,
    allocatedAmount = null,
    usedallocated = null,
    packPrice = null,
    ordCount,
    remainOrdCount,
    grpStatus = "Active",
  } = subscriptionData;

  const [result] = await connection.query(
    `INSERT INTO ordersubcriptions (
      orderId, lastSheduleDate, allSheduleDates, allocatedAmount, usedallocated, packPrice, ordCount, remainOrdCount, grpStatus
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      orderId,
      lastSheduleDate || null,
      JSON.stringify(Array.isArray(allSheduleDates) ? allSheduleDates : []),
      allocatedAmount,
      usedallocated,
      packPrice,
      ordCount,
      remainOrdCount,
      grpStatus,
    ],
  );

  return result.insertId;
}

async function insertProcessOrder(
  connection,
  orderId,
  orderData,
  targetScheduleDate = null,
  userDetails = null,
  meta = {},
) {
  try {
    const paymentMethodValue =
      orderData.paymentMethod &&
        orderData.paymentMethod.toLowerCase().includes("card")
        ? "Card"
        : "Cash";

    const isPaidValue = 0;
    const amountValue = 0.0;

    // Determine buyer type
    const isWholesale =
      String(orderData.buyerType || userDetails?.buyerType || "").toLowerCase() === "wholesale" ||
      Number(orderData.isWholesale) === 1;

    const isPackageOrder = Number(orderData.isPackage) === 1;
    const isAlacarteOnly = !isWholesale && !isPackageOrder;

    const colomboNow = getColomboNow();
    const isAfterCutoff = colomboNow.isAfterCutoff;
    const extraDays = isAlacarteOnly
      ? (isAfterCutoff ? 3 : 2)
      : isWholesale
        ? (isAfterCutoff ? 3 : 2)
        : (isAfterCutoff ? 4 : 3);
    const epsd = new Date(
      colomboNow.year,
      colomboNow.month,
      colomboNow.day + extraDays,
    );
    epsd.setHours(0, 0, 0, 0);

    const schedDate = targetScheduleDate ? new Date(targetScheduleDate) : null;
    let isEpsdDate = false;
    if (schedDate && !isNaN(schedDate.getTime())) {
      const schedNormalized = new Date(
        schedDate.getFullYear(),
        schedDate.getMonth(),
        schedDate.getDate(),
      );
      schedNormalized.setHours(0, 0, 0, 0);
      const todayNormalized = new Date(
        colomboNow.year,
        colomboNow.month,
        colomboNow.day,
      );
      todayNormalized.setHours(0, 0, 0, 0);
      const diffDays = Math.round(
        (schedNormalized.getTime() - todayNormalized.getTime()) /
        (1000 * 60 * 60 * 24),
      );

      if (isAlacarteOnly) {

        if (!isAfterCutoff && diffDays === 2) {
          isEpsdDate = true;
        } else if (isAfterCutoff && diffDays === 3) {
          isEpsdDate = true;
        }
      } else if (isWholesale) {

        if (!isAfterCutoff && diffDays === 2) {
          isEpsdDate = true;
        } else if (isAfterCutoff && diffDays === 3) {
          isEpsdDate = true;
        }
      } else {

        if (!isAfterCutoff && diffDays === 3) {
          isEpsdDate = true;
        } else if (isAfterCutoff && diffDays === 4) {
          isEpsdDate = true;
        }
      }
    }

    const isFinalizeImmediate =
      orderData.isFinalizeImdt !== undefined &&
        orderData.isFinalizeImdt !== null
        ? Number(orderData.isFinalizeImdt) === 1
        : !isPackageOrder;

    const isAutoConfirmType = !isPackageOrder || isFinalizeImmediate;


    const qualifiesForAutoConfirm = isAutoConfirmType && isEpsdDate;
    if (meta) {
      meta.qualifiesForAutoConfirm = qualifiesForAutoConfirm;

      meta.isEpsdDate = isEpsdDate;
    }


    const isConfirmedValue =
      qualifiesForAutoConfirm && paymentMethodValue !== "Card" ? 1 : 0;

    const isCouponVal = orderData.isCoupon ? 1 : 0;
    const couponTypeVal = orderData.couponType || null;
    const couponValueVal = parseFloat(orderData.couponValue) || 0.0;
    const totalVal =
      orderData.total !== undefined && orderData.total !== null
        ? parseFloat(orderData.total)
        : null;
    const fullTotalVal =
      orderData.fullTotal !== undefined && orderData.fullTotal !== null
        ? parseFloat(orderData.fullTotal)
        : null;
    const discountVal =
      orderData.discount !== undefined && orderData.discount !== null
        ? parseFloat(orderData.discount)
        : 0.0;
    const deliveryChargeVal =
      orderData.deliveryCharge !== undefined &&
        orderData.deliveryCharge !== null
        ? parseFloat(orderData.deliveryCharge)
        : 0.0;

    let shouldSkipQrCode = false;
    if (meta && meta.onlyGenerateQrIfEpsdAndCash) {
      shouldSkipQrCode = !(isEpsdDate && paymentMethodValue === "Cash");
    } else if (meta && meta.skipQrCodeIfUnconfirmed && isConfirmedValue !== 1) {
      shouldSkipQrCode = true;
    }
    let lastInsertError = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      const invNo = await generateInvoiceNumber(connection);
      const qrCodeDataURL = shouldSkipQrCode ? null : await generateQRCode(invNo);

      try {
        const [result] = await connection.query(
          `INSERT INTO processorders (
    orderid, invNo, transactionId, paymentMethod, ispaid, amount, creditPaid, moneyPaid, status, qrCode, sheduleDate,
    isConfirmed,
    isCoupon, couponType, couponValue, total, fullTotal, discount, deliveryCharge, createdAt
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [
            orderId,
            invNo,
            orderData.transactionId || "",
            paymentMethodValue,
            isPaidValue,
            amountValue,
            0.0,
            0.0,
            "Ordered",
            qrCodeDataURL,
            targetScheduleDate ? new Date(targetScheduleDate) : null,
            isConfirmedValue,
            isCouponVal,
            couponTypeVal,
            couponValueVal,
            totalVal,
            fullTotalVal,
            discountVal,
            deliveryChargeVal,
          ],
        );

        return result.insertId;
      } catch (insertError) {
        lastInsertError = insertError;
        if (insertError && insertError.code === "ER_DUP_ENTRY" && attempt < 2) {
          console.warn(
            `Duplicate invoice number ${invNo} on attempt ${attempt + 1}; retrying with new invoice number`,
          );
          continue;
        }
        throw insertError;
      }
    }

    throw lastInsertError || new Error("Failed to insert process order after retries");
  } catch (error) {
    console.error("Error in insertProcessOrder:", error);
    throw new Error(`Failed to insert process order: ${error.message}`);
  }
}

// Helper function to insert address data (house/apartment)
async function insertAddressData(connection, orderId, orderData, userDetails) {
  // If custom deliveryAddress is specified in orderData, use it directly
  if (orderData.deliveryAddress) {
    const address = orderData.deliveryAddress;
    const typeInt = getBuildingTypeInt(address.type);

    if (typeInt === 1) {
      await connection.query(
        "INSERT INTO orderhouse (orderid, houseNo, streetName, city, saveAs) VALUES (?, ?, ?, ?, ?)",
        [
          orderId,
          address.houseNo || "",
          address.streetName || "",
          address.city || "",
          address.label || address.billingName || "",
        ],
      );
    } else if (typeInt === 2 || typeInt === 3 || typeInt === 4) {
      await connection.query(
        "INSERT INTO orderapartment (orderid, buildingNo, buildingName, unitNo, floorNo, houseNo, streetName, city, saveAs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          orderId,
          address.buildingNo || "",
          address.buildingName || "",
          address.unitNo || "",
          address.floorNo || "",
          address.houseNo || "",
          address.streetName || "",
          address.city || "",
          address.label || address.billingName || "",
        ],
      );
    }
  }
}

// Helper function to update sales agent stars (Legacy)
async function updateSalesAgentStarsLegacy(connection, salesAgentId) {
  if (!salesAgentId) {
    return;
  }

  try {
    await connection.query(
      "UPDATE salesagents SET stars = stars + 1 WHERE id = ?",
      [salesAgentId],
    );
  } catch (error) {
    console.error("Error updating sales agent stars:", error);
  }
}

// Helper function to insert package order into orderpackage table using processOrderId
async function insertOrderPackage(connection, processOrderId, orderData) {
  const { packageId, addOnPackages } = orderData;

  if (!packageId) {
    throw new Error(
      "Package ID is required for package orders (isPackage = 1)",
    );
  }

  const qty = parseInt(orderData.qty, 10) > 0 ? parseInt(orderData.qty, 10) : 1;

  // Now using processOrderId instead of orderId
  await connection.query(
    "INSERT INTO orderpackage (orderid, packageId, qty, createdAt) VALUES (?, ?, ?, NOW())",
    [processOrderId, packageId, qty],
  );

  // Also insert any selected add-on packages into orderpackage
  if (Array.isArray(addOnPackages) && addOnPackages.length > 0) {
    for (const addon of addOnPackages) {
      const addonId = Number(addon?.packageId ?? addon?.id ?? addon);
      if (!addonId || addonId === Number(packageId)) continue;
      const addonQty = parseInt(addon?.qty, 10) > 0 ? parseInt(addon.qty, 10) : 1;
      await connection.query(
        "INSERT INTO orderpackage (orderid, packageId, qty, createdAt) VALUES (?, ?, ?, NOW())",
        [processOrderId, addonId, addonQty],
      );
    }
  }
}

// Helper function to process regular order items (isPackage = 0)
async function processRegularOrderItems(
  connection,
  orderId,
  orderData,
  processOrderId = null,
) {
  const items =
    orderData.items && orderData.items.length > 0
      ? orderData.items
      : orderData.additionalItems && orderData.additionalItems.length > 0
        ? orderData.additionalItems
        : null;

  if (!items || items.length === 0) {
    return;
  }

  await insertAdditionalItems(connection, orderId, items, processOrderId);
}

async function insertAdditionalItems(
  connection,
  orderId,
  items,
  proOrderId = null,
) {
  if (!items || items.length === 0) return;

  for (const item of items) {
    const price = item.price || 0;
    const discount = item.discount || 0;
    const normalPrice = price + discount;

    await connection.query(
      "INSERT INTO orderadditionalitems ( proOrderId, productId, qty, unit, price, discount, normalPrice, createdAt) VALUES ( ?, ?, ?, ?, ?, ?, ?, NOW())",
      [
        proOrderId,
        item.productId || item.id,
        item.qty || item.quantity,
        item.unit || item.unitType,
        price,
        discount,
        normalPrice,
      ],
    );
  }
}

// Enhanced helper function to send order confirmation SMS with dedicated orderSmsHelper
async function sendOrderConfirmationSMS(
  orderId,
  processOrderId,
  userId,
  userDetails,
  orderData,
  connection,
) {
  try {
    // Format phone number
    const phoneNumber = `${userDetails.phoneCode}${userDetails.phoneNumber}`;

    // Get the invoice number from processorders table using processOrderId
    const [invoiceResult] = await connection.query(
      "SELECT invNo FROM processorders WHERE id = ?",
      [processOrderId],
    );

    const invoiceNo =
      invoiceResult && invoiceResult[0]
        ? invoiceResult[0].invNo
        : processOrderId;

    // Delivery date (One Time or first recurring order date)
    const rawDeliveryDate =
      orderData.sheduleDate ||
      (Array.isArray(orderData.calculatedOrders) &&
        (orderData.calculatedOrders[0]?.date ||
          orderData.calculatedOrders[0]?.dateStr));

    const isPackageOrder = Number(orderData.isPackage) === 1 ? 1 : 0;
    const isFinalizeImdt =
      orderData.isFinalizeImdt !== undefined &&
        orderData.isFinalizeImdt !== null
        ? Number(orderData.isFinalizeImdt)
        : 0;

    // Call the dedicated SMS helper function
    const isWholesaleBuyer =
      String(orderData.buyerType || userDetails?.buyerType || "").toLowerCase() === "wholesale" ||
      Number(orderData.isWholesale) === 1;

    const smsResult = await orderSmsHelper.sendOrderConfirmationSMSHelper({
      phoneNumber,
      invoiceNo,
      deliveryDate: rawDeliveryDate,
      paymentMethod: orderData.paymentMethod,
      isPackage: isPackageOrder,
      isFinalizeImdt,
      orderPlacedTime: new Date(),
      isWholesale: isWholesaleBuyer,
    });

    if (smsResult && smsResult.success) {
      return smsResult;
    } else {
      console.error(`❌ Failed to send SMS to ${phoneNumber}:`, smsResult);
      throw new Error("SMS sending failed");
    }
  } catch (error) {
    console.error("Error sending order confirmation SMS:", error);
    // Re-throw the error so the calling function can decide how to handle it
    throw error;
  }
}

exports.sendOrderConfirmationSMS = sendOrderConfirmationSMS;

exports.getDataCustomerId = async (customerId) => {
  let connection;

  try {
    // Get connection from pool
    connection = await db.collectionofficer.promise().getConnection();

    // First query to get basic customer info including phoneCode and phoneNumber
    const customerSql = `
            SELECT 
                id,
                cusId,
                salesAgent,
                title,
                firstName,
                lastName,
                phoneCode,
                phoneNumber,
                buyerType,
                email
            FROM marketplaceusers
            WHERE id = ?
        `;

    const [customerResults] = await connection.execute(customerSql, [
      customerId,
    ]);

    if (customerResults.length === 0) {
      return { message: "No customer found with this ID" };
    }

    const customer = customerResults[0];

    // Combine phoneCode and phoneNumber into a single phoneNumber field
    if (customer.phoneCode && customer.phoneNumber) {
      customer.phoneNumber = `${customer.phoneCode}${customer.phoneNumber}`;
    } else if (customer.phoneNumber && !customer.phoneCode) {
      // If only phoneNumber exists, keep it as is
      customer.phoneNumber = customer.phoneNumber;
    } else if (customer.phoneCode && !customer.phoneNumber) {
      // If only phoneCode exists, set phoneNumber to just the code
      customer.phoneNumber = `${customer.phoneCode}`;
    } else {
      // If neither exists, set to empty string
      customer.phoneNumber = "";
    }

    // Remove the separate phoneCode field since we've combined it
    delete customer.phoneCode;

    return customer;
  } catch (err) {
    console.error("Database error:", err);
    throw err;
  } finally {
    // Always release the connection back to the pool
    if (connection) {
      connection.release();
    }
  }
};

// Get user's total of successfully delivered orders and compute credit balance
exports.getDeliveredOrdersTotal = async (userId) => {
  let connection;
  try {
    connection = await db.collectionofficer.promise().getConnection();

    const [rows] = await connection.query(
      `SELECT creditLimit
       FROM marketplaceusers
       WHERE id = ?`,
      [userId],
    );

    // User not found
    if (!rows.length) return null;

    return { creditLimit: parseFloat(rows[0].creditLimit || 0) };
  } catch (err) {
    console.error("Error in getDeliveredOrdersTotal:", err);
    throw err;
  } finally {
    if (connection) connection.release();
  }
};

exports.getOrderById = async (orderId) => {
  let connection;

  try {
    // Get connection from pool
    connection = await db.collectionofficer.promise().getConnection();

    // Check if orderId matches a processorders.id
    const [procRows] = await connection.execute(
      `SELECT id, orderId FROM collection_officer.processorders WHERE id = ? LIMIT 1`,
      [orderId],
    );

    let targetProcessId = null;

    if (procRows.length > 0) {
      targetProcessId = procRows[0].id;
    } else {
      // If orderId is a parent orders.id, resolve the FIRST scheduled process order
      const [firstProcRows] = await connection.execute(
        `SELECT id FROM collection_officer.processorders WHERE orderId = ? ORDER BY sheduleDate ASC, id ASC LIMIT 1`,
        [orderId],
      );
      if (firstProcRows.length > 0) {
        targetProcessId = firstProcRows[0].id;
      }
    }

    const whereClause = targetProcessId ? `WHERE p.id = ?` : `WHERE o.id = ?`;
    const queryParam = targetProcessId ? targetProcessId : orderId;

    const sql = `
             SELECT
                o.id AS orderId,
                o.userId,
                o.title AS orderTitle,
                o.fullName AS orderFullName,
                o.phonecode1 AS orderPhoneCode1,  
o.phone1 AS orderPhone1,           
o.phonecode2 AS orderPhoneCode2,  
o.phone2 AS orderPhone2,   
                o.sheduleType,
                o.validityPeriod,
                o.selectedDays,
                o.sheduleTime,
                o.createdAt,
                p.total,
                p.discount,
                p.deliveryCharge,
                p.fullTotal,
                o.isPackage,
                o.delivaryMethod,
                c.title,
                c.firstName,
                c.lastName,
                c.phoneNumber,
                c.buyerType,
                p.id AS processId,
                p.invNo AS invoiceNumber,
                p.status As status,
                p.reportStatus As reportStatus,
                p.paymentMethod,
                p.creditPaid,
                p.moneyPaid,
                p.isPaid,
                p.sheduleDate AS processSheduleDate,
                oai.qty,
                oai.productId,
                oai.unit,
                oai.price,
                oai.discount AS itemDiscount,
                op.id AS orderPackageId,
                op.packageId,
                op.qty AS packageQty,
                mpp.displayName AS packageDisplayName,
                mpp.productPrice AS packagePrice,
                mpp.packingFee AS packagePackingFee,
                mpp.serviceFee AS packageServiceFee,
                mpp.packageFee,
                mpp.status AS packageStatus
            FROM orders o
            JOIN marketplaceusers c ON o.userId = c.id
            LEFT JOIN processorders p ON o.id = p.orderId
            LEFT JOIN orderadditionalitems oai ON oai.proOrderId = p.id
            LEFT JOIN orderpackage op ON op.orderId = p.id
            LEFT JOIN marketplacepackages mpp ON mpp.id = op.packageId
            ${whereClause}
            ORDER BY p.sheduleDate ASC, p.id ASC, op.id ASC
        `;

    const [orderResults] = await connection.execute(sql, [queryParam]);

    if (orderResults.length === 0) {
      return { message: "No order found with the given ID" };
    }

    const order = orderResults[0];
    const parentOrderId = order.orderId;

    let formattedAddress = "";
    let buildingType = "";
    let buildingDetails = {};

    // Filter out null/undefined items and create unique additional items array (deduplicate by productId)
    const seenProductIds = new Set();
    const additionalItems = [];
    for (const item of orderResults) {
      if (
        item.productId !== null &&
        item.productId !== undefined &&
        !seenProductIds.has(item.productId)
      ) {
        seenProductIds.add(item.productId);
        additionalItems.push({
          productId: item.productId,
          qty: parseFloat(item.qty) || 0,
          unit: item.unit || "",
          price: parseFloat(item.price) || 0,
          discount: parseFloat(item.itemDiscount) || 0,
        });
      }
    }

    // Determine building type + address from orderhouse / orderapartment tables (by parentOrderId)
    const [houseRows] = await connection.execute(
      `SELECT houseNo, streetName, city FROM orderhouse WHERE orderid = ? LIMIT 1`,
      [parentOrderId],
    );

    if (houseRows.length > 0) {
      buildingType = "House";
      const addr = houseRows[0];

      buildingDetails = {
        houseNo: addr.houseNo || "",
        streetName: addr.streetName || "",
        city: addr.city || "",
      };

      formattedAddress =
        `${addr.houseNo || ""}, ${addr.streetName || ""}, ${addr.city || ""}`.trim();
      formattedAddress = formattedAddress
        .replace(/,\s*,/g, ",")
        .replace(/\s+/g, " ")
        .replace(/,\s*$/, "")
        .trim();
    } else {
      const [apartmentRows] = await connection.execute(
        `SELECT buildingNo, buildingName, unitNo, floorNo, houseNo, streetName, city FROM orderapartment WHERE orderid = ? LIMIT 1`,
        [parentOrderId],
      );

      if (apartmentRows.length > 0) {
        buildingType = "Apartment";
        const addr = apartmentRows[0];

        buildingDetails = {
          buildingNo: addr.buildingNo || "",
          buildingName: addr.buildingName || "",
          unitNo: addr.unitNo || "",
          floorNo: addr.floorNo || "",
          houseNo: addr.houseNo || "",
          streetName: addr.streetName || "",
          city: addr.city || "",
        };

        formattedAddress = [
          addr.houseNo,
          addr.floorNo,
          addr.buildingNo,
          addr.buildingName,
          addr.unitNo,
          addr.streetName,
          addr.city,
        ]
          .map((v) => (v ?? "").toString().trim())
          .filter((v) => v.length > 0)
          .join(", ");
      }
    }

    // Get package details and add-on packages if it's a package order
    let packageDetails = [];
    let packageInfo = null;
    let addOnPackages = [];

    if (order.isPackage === 1) {
      const processPackages = [];
      const seenPackageIds = new Set();
      for (const row of orderResults) {
        if (
          row.processId === order.processId &&
          row.packageId !== null &&
          row.packageId !== undefined &&
          !seenPackageIds.has(row.packageId)
        ) {
          seenPackageIds.add(row.packageId);
          processPackages.push({
            packageId: row.packageId,
            displayName: row.packageDisplayName,
            packageFee: row.packageFee,
            qty:
              parseInt(row.packageQty, 10) > 0
                ? parseInt(row.packageQty, 10)
                : 1,
            status: row.packageStatus,
          });
        }
      }

      if (processPackages.length > 0) {
        const pkgIds = processPackages.map((pkg) => pkg.packageId);
        const pkgPlaceholders = pkgIds.map(() => "?").join(",");
        const packageDetailsSql = `
                    SELECT
                        pd.id,
                        pd.packageId,
                        pd.productTypeId,
                        pd.qty,
                        pt.typeName AS productTypeName
                    FROM packagedetails pd
                    JOIN producttypes pt ON pt.id = pd.productTypeId
                    WHERE pd.packageId IN (${pkgPlaceholders})
                    ORDER BY pd.id ASC
                `;

        const [packageDetailsResults] = await connection.execute(
          packageDetailsSql,
          pkgIds,
        );

        const detailsByPackageId = {};
        for (const detail of packageDetailsResults || []) {
          if (!detailsByPackageId[detail.packageId]) {
            detailsByPackageId[detail.packageId] = [];
          }
          detailsByPackageId[detail.packageId].push({
            id: detail.id,
            packageId: detail.packageId,
            productTypeId: detail.productTypeId,
            productTypeName: detail.productTypeName,
            qty: detail.qty,
          });
        }

        const [mainPkg, ...addonPkgs] = processPackages;
        packageDetails = detailsByPackageId[mainPkg.packageId] || [];

        packageInfo = {
          packageId: mainPkg.packageId,
          displayName: mainPkg.displayName,
          packageFee: mainPkg.packageFee,
          qty: mainPkg.qty,
          status: mainPkg.status,
          packageDetails: packageDetails,
        };

        addOnPackages = addonPkgs.map((addon) => ({
          packageId: addon.packageId,
          displayName: addon.displayName,
          packageFee: addon.packageFee,
          qty: addon.qty,
          status: addon.status,
          packageDetails: detailsByPackageId[addon.packageId] || [],
        }));
      } else {
        console.warn("⚠️ Package order but no packageId found");
      }
    }

    // Get product details for additional items if they exist
    let enhancedAdditionalItems = [];
    if (additionalItems.length > 0) {
      const productIds = additionalItems.map((item) => item.productId);
      const placeholders = productIds.map(() => "?").join(",");

      const productDetailsSql = `
    SELECT
      mi.id,
      mi.displayName,
      mi.varietyId,
      mi.normalPrice,
      mi.discountedPrice,
      mi.discount
    FROM marketplaceitems mi
    WHERE mi.id IN (${placeholders})
  `;

      const [productResults] = await connection.execute(
        productDetailsSql,
        productIds,
      );

      // Map additional items with product details
      enhancedAdditionalItems = additionalItems.map((item) => {
        const productDetail = productResults.find(
          (p) => p.id === item.productId,
        );
        return {
          ...item,
          displayName: productDetail
            ? productDetail.displayName
            : "Unknown Product",
          varietyId: productDetail ? productDetail.varietyId : null,
          marketplacetablenormalPrice: productDetail
            ? parseFloat(productDetail.normalPrice) || 0
            : 0,
          marketplacetablediscountedPrice: productDetail
            ? parseFloat(productDetail.discountedPrice) || 0
            : 0,
          marketplacetablediscount: productDetail
            ? parseFloat(productDetail.discount) || 0
            : 0,
        };
      });
    }

    // Return order data
    const result = {
      orderId: order.orderId,
      processId: order.processId,
      userId: order.userId,
      scheduleType: order.sheduleType,
      scheduleDate: order.processSheduleDate,
      processScheduleDate: order.processSheduleDate,
      validityPeriod: order.validityPeriod,
      selectedDays: order.selectedDays,
      scheduleTime: order.sheduleTime,
      createdAt: order.createdAt,
      total: order.total,
      discount: order.discount,
      deliveryCharge: order.deliveryCharge,
      fullTotal: order.fullTotal,
      isPackage: order.isPackage,
      buyerType: order.buyerType,
      delivaryMethod: order.delivaryMethod,
      customerInfo: {
        title: order.orderTitle,
        fullName: order.orderFullName,
        firstName: order.firstName,
        lastName: order.lastName,
        phoneCode: order.orderPhoneCode1 || "+94",
        phoneNumber: order.orderPhone1 || order.phoneNumber,
        phoneCode2: order.orderPhoneCode2 || "",
        phoneNumber2: order.orderPhone2 || "",
        buildingType: buildingType,
        buyerType: order.buyerType,
      },
      fullAddress: formattedAddress,
      buildingDetails: buildingDetails,
      orderStatus: {
        invoiceNumber: order.invoiceNumber,
        status: order.status,
        reportStatus: order.reportStatus,
        paymentMethod: order.paymentMethod,
        isPaid: order.isPaid,
        creditPaid: order.creditPaid,
        moneyPaid: order.moneyPaid,
      },
      additionalItems: enhancedAdditionalItems,
    };

    if (packageInfo) {
      result.packageInfo = packageInfo;
    }
    result.addOnPackages = addOnPackages;

    return result;
  } catch (err) {
    console.error("Database error:", err);
    throw err;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

exports.getOrderByCustomerId = (
  customerId,
  page = 1,
  limit = 5,
  status = null,
) => {
  return new Promise((resolve, reject) => {
    const offset = (page - 1) * limit;

    // Build WHERE clause conditionally
    const statusClause = status ? `AND p.status = ?` : "";
    const countParams = status ? [customerId, status] : [customerId];

    const countSql = `
      SELECT COUNT(*) as totalCount
      FROM orders o
      LEFT JOIN collection_officer.processorders p ON o.id = p.orderId
      WHERE o.userId = ?
      ${statusClause}
    `;

    db.collectionofficer.query(countSql, countParams, (err, countResult) => {
      if (err) return reject(err);
      const totalCount = countResult[0].totalCount;
      if (totalCount === 0) {
        return resolve({ message: "No orders found for this customer" });
      }

      const orderParams = status
        ? [customerId, status, limit, offset]
        : [customerId, limit, offset];

      const ordersSql = `
  SELECT 
    o.id AS orderId,
    p.id AS processId,
    o.userId,
    o.sheduleType,
    p.sheduleDate AS sheduleDate,
    p.sheduleDate AS processSheduleDate,
    o.validityPeriod,
    o.selectedDays,
    o.sheduleTime,
    o.createdAt,
    p.total,
    p.discount,
    p.fullTotal,
    p.invNo AS InvNo,
    p.isPaid,
    p.reportStatus AS reportStatus,
    p.paymentMethod AS paymentMethod,
    p.status AS status
  FROM orders o
  LEFT JOIN collection_officer.processorders p ON o.id = p.orderId
  WHERE o.userId = ?
  ${statusClause}
  ORDER BY COALESCE(p.sheduleDate, o.createdAt) DESC, p.id DESC
  LIMIT ? OFFSET ?
`;

      db.collectionofficer.query(
        ordersSql,
        orderParams,
        (err, orderResults) => {
          if (err) return reject(err);
          resolve({ orders: orderResults, totalCount });
        },
      );
    });
  });
};


const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const placeholders = (arr) => arr.map(() => "?").join(",");

exports.getAllOrderDetails = async (
  salesAgentId,
  page = 1,
  limit = 10,
  filters = {},
) => {
  let connection;

  try {
    connection = await db.collectionofficer.promise().getConnection();

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const offset = (pageNum - 1) * limitNum;

    const { search = "", dateFrom = "", dateTo = "" } = filters;


    const where = [];
    const params = [];

    if (salesAgentId) {
      where.push("m.salesAgent = ?");
      params.push(salesAgentId);
    }

    if (search) {

      const escaped = search.replace(/[\\%_]/g, "\\$&");
      where.push("p.invNo LIKE ?");
      params.push(`%${escaped}%`);
    }

    if (DATE_RE.test(dateFrom) && DATE_RE.test(dateTo)) {
      where.push("DATE(p.sheduleDate) BETWEEN ? AND ?");
      params.push(dateFrom, dateTo);
    }

    const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";

    const fromSql = `
      FROM orders o
      LEFT JOIN collection_officer.processorders p ON o.id = p.orderId
      LEFT JOIN collection_officer.marketplaceusers m ON o.userId = m.id
    `;


    const [countResult] = await connection.execute(
      `SELECT COUNT(*) AS totalCount ${fromSql} ${whereSql}`,
      params,
    );
    const totalCount = countResult[0].totalCount;


    const sql = `
      SELECT
        o.id AS orderId,
        o.userId,
        o.sheduleType,
        p.sheduleDate AS sheduleDate,
        p.sheduleDate AS processSheduleDate,
        o.validityPeriod,
        o.selectedDays,
        o.sheduleTime,
        o.createdAt,
        p.total,
        p.discount,
        p.fullTotal,
        p.deliveryCharge,
        m.salesAgent,
        o.buildingType,
        p.id AS processId,
        p.invNo AS InvNo,
        p.isPaid,
        p.reportStatus AS reportStatus,
        p.paymentMethod AS paymentMethod,
        p.status AS status
      ${fromSql}
      ${whereSql}
      ORDER BY COALESCE(p.sheduleDate, o.createdAt) DESC, p.id DESC, o.id DESC
      LIMIT ${limitNum} OFFSET ${offset}
    `;

    const [orderResults] = await connection.execute(sql, params);

    if (orderResults.length === 0) {
      return { orders: [], totalCount };
    }


    const houseIds = [
      ...new Set(
        orderResults
          .filter((o) => o.buildingType === "House")
          .map((o) => o.userId),
      ),
    ];
    const apartmentIds = [
      ...new Set(
        orderResults
          .filter((o) => o.buildingType === "Apartment")
          .map((o) => o.userId),
      ),
    ];

    const houseMap = new Map();
    if (houseIds.length) {
      const [rows] = await connection.execute(
        `SELECT customerId, houseNo, streetName, city
         FROM house
         WHERE customerId IN (${placeholders(houseIds)})`,
        houseIds,
      );
      for (const r of rows) {
        if (!houseMap.has(r.customerId)) houseMap.set(r.customerId, r);
      }
    }

    const apartmentMap = new Map();
    if (apartmentIds.length) {
      const [rows] = await connection.execute(
        `SELECT customerId, buildingNo, buildingName, unitNo, floorNo,
                houseNo, streetName, city
         FROM apartment
         WHERE customerId IN (${placeholders(apartmentIds)})`,
        apartmentIds,
      );
      for (const r of rows) {
        if (!apartmentMap.has(r.customerId)) apartmentMap.set(r.customerId, r);
      }
    }

    const processedOrders = orderResults.map((order) => {
      let formattedAddress = "";

      if (order.buildingType === "House") {
        const addr = houseMap.get(order.userId);
        if (addr) {
          formattedAddress =
            `${addr.houseNo || ""} ${addr.streetName || ""}, ${addr.city || ""}`
              .replace(/\s+/g, " ")
              .trim();
        }
      } else if (order.buildingType === "Apartment") {
        const addr = apartmentMap.get(order.userId);
        if (addr) {
          formattedAddress =
            `${addr.buildingName || ""} ${addr.buildingNo || ""}, Unit ${addr.unitNo || ""}, Floor ${addr.floorNo || ""}, ${addr.houseNo || ""} ${addr.streetName || ""}, ${addr.city || ""}`
              .replace(/\s+/g, " ")
              .replace(/, Unit ,/, ",")
              .replace(/, Floor ,/, ",")
              .trim()
              .replace(/,\s*$/, "");
        }
      }

      return { ...order, fullAddress: formattedAddress };
    });

    return { orders: processedOrders, totalCount };
  } catch (err) {
    console.error("Database error:", err);
    throw err;
  } finally {
    if (connection) connection.release();
  }
};

exports.reportOrder = (orderId, reportStatus) => {
  return new Promise((resolve, reject) => {
    db.collectionofficer.query(
      `SELECT id FROM collection_officer.processorders WHERE id = ? LIMIT 1`,
      [orderId],
      (checkErr, checkResult) => {
        if (checkErr) return reject(checkErr);

        const isProcessId = checkResult && checkResult.length > 0;
        const updateSql = isProcessId
          ? `UPDATE collection_officer.processorders SET reportStatus = ? WHERE id = ?`
          : `UPDATE collection_officer.processorders SET reportStatus = ? WHERE orderId = ?`;

        db.collectionofficer.query(
          updateSql,
          [reportStatus, orderId],
          (err, result) => {
            if (err) {
              return reject(err);
            }

            // Check if any row was affected
            if (result.affectedRows === 0) {
              return resolve({
                message: "Order not found or could not be updated",
              });
            }

            // Return success
            resolve({
              success: true,
              message: "Order report status updated successfully",
              orderId: orderId,
              reportStatus: reportStatus,
            });
          },
        );
      },
    );
  });
};

exports.cancelOrder = (orderId) => {
  return new Promise((resolve, reject) => {
    db.collectionofficer.getConnection((connErr, connection) => {
      if (connErr) return reject(connErr);

      connection.beginTransaction((txErr) => {
        if (txErr) {
          connection.release();
          return reject(txErr);
        }

        const selectSql = `
          SELECT id, orderId AS parentOrderId, status, paymentMethod, isPaid, amount, invNo
          FROM collection_officer.processorders
          WHERE id = ? OR orderId = ?
          ORDER BY (id = ?) DESC
          LIMIT 1
          FOR UPDATE
        `;

        connection.query(
          selectSql,
          [orderId, orderId, orderId],
          (selectErr, selectResult) => {
            if (selectErr) {
              return connection.rollback(() => {
                connection.release();
                reject(selectErr);
              });
            }

            if (selectResult.length === 0) {
              return connection.rollback(() => {
                connection.release();
                resolve({ success: false, message: "Order not found" });
              });
            }

            const orderRow = selectResult[0];
            const actualId = orderRow.id;
            const parentOrderId = orderRow.parentOrderId;

            if (orderRow.status === "Cancelled") {
              return connection.rollback(() => {
                connection.release();
                resolve({ success: false, message: "Order already cancelled" });
              });
            }

            const shouldRefund =
              orderRow.paymentMethod === "Card" &&
              (orderRow.isPaid === 1 || orderRow.isPaid === true);

            const refundAmount = parseFloat(orderRow.amount) || 0;

            const updateOrderSql = shouldRefund
              ? `UPDATE collection_officer.processorders
               SET status = 'Cancelled', isPaid = 0, amount = 0.00, moneyPaid = 0
               WHERE id = ?`
              : `UPDATE collection_officer.processorders
               SET status = 'Cancelled'
               WHERE id = ?`;

            connection.query(
              updateOrderSql,
              [actualId],
              (updateErr, updateResult) => {
                if (updateErr) {
                  return connection.rollback(() => {
                    connection.release();
                    reject(updateErr);
                  });
                }

                if (updateResult.affectedRows === 0) {
                  return connection.rollback(() => {
                    connection.release();
                    resolve({
                      success: false,
                      message: "Order not found or already cancelled",
                    });
                  });
                }

                // Best-effort: update driver order status if assigned
                connection.query(
                  `UPDATE collection_officer.driverorders SET drvStatus = 'Cancelled' WHERE orderId = ?`,
                  [actualId],
                  () => { },
                );

                const finishWithNotification = (refundErr) => {
                  if (refundErr) {
                    return connection.rollback(() => {
                      connection.release();
                      reject(refundErr);
                    });
                  }

                  const dashNotificationSql = `
    INSERT INTO collection_officer.dashnotification (orderId, title, readStatus, createdAt)
    VALUES (?, ?, ?, NOW())
  `;

                  const orderNotificationSql = `
    INSERT INTO collection_officer.ordernotfication (orderId, Title, message, isRead, createdAt)
    VALUES (?, ?, ?, ?, NOW())
  `;

                  const invoiceNumber = orderRow.invNo || orderId;
                  const notificationMessage = `Your order #${invoiceNumber} has been cancelled successfully.`;

                  connection.query(
                    dashNotificationSql,
                    [actualId, "Order is Cancelled", 0],
                    (dashNotifErr) => {
                      connection.query(
                        orderNotificationSql,
                        [actualId, "Order Cancelled", notificationMessage, 0],
                        (orderNotifErr) => {

                          const notifErr = dashNotifErr || orderNotifErr;
                          connection.commit((commitErr) => {
                            connection.release();
                            if (commitErr) return reject(commitErr);

                            // Trigger real-time Polygon customer notification
                            const polygonNotificationService = require("../services/polygon-notification-service");
                            polygonNotificationService
                              .notifyPolygonOrderCancelled(
                                actualId,
                                invoiceNumber,
                              )
                              .catch(() => { });

                            // Trigger background push notification to the assigned Sales Agent
                            const salesdashNotificationService = require("../services/salesdash-notification-service");
                            salesdashNotificationService
                              .notifyDashOrderCancelled(actualId, invoiceNumber)
                              .catch(() => { });

                            resolve({
                              success: true,
                              message: notifErr
                                ? "Order cancelled successfully but notification failed"
                                : "Order cancelled successfully",
                              orderId,
                              refunded: shouldRefund,
                              refundAmount: shouldRefund ? refundAmount : 0,
                              notificationInserted: !notifErr,
                              ...(notifErr
                                ? {
                                  error:
                                    (dashNotifErr && dashNotifErr.message) ||
                                    (orderNotifErr && orderNotifErr.message),
                                }
                                : {}),
                            });
                          });
                        },
                      );
                    },
                  );
                };

                if (!shouldRefund) {
                  return finishWithNotification(null);
                }


                const userIdSql = `SELECT userId FROM collection_officer.orders WHERE id = ?`;
                connection.query(
                  userIdSql,
                  [parentOrderId],
                  (userErr, userResult) => {
                    if (userErr) return finishWithNotification(userErr);
                    if (userResult.length === 0 || !userResult[0].userId) {
                      return finishWithNotification(
                        new Error("Could not resolve userId for refund"),
                      );
                    }
                    const userId = userResult[0].userId;

                    const refundSql = `
                UPDATE collection_officer.marketplaceusers
                SET creditBalance = creditBalance + ?
                WHERE id = ?
              `;
                    connection.query(
                      refundSql,
                      [refundAmount, userId],
                      (creditErr) => {
                        finishWithNotification(creditErr || null);
                      },
                    );
                  },
                );
              },
            );
          },
        );
      });
    });
  });
};

exports.getOrderCountBySalesAgent = async (salesAgentId) => {
  try {
    const connection = await db.collectionofficer.promise().getConnection();
    try {
      // First get all customers assigned to this sales agent
      const customersQuery = `
                SELECT id, firstName, lastName, salesAgent
                FROM marketplaceusers 
                WHERE salesAgent = ?
            `;

      const [customerRows] = await connection.query(customersQuery, [
        salesAgentId,
      ]);

      if (customerRows.length === 0) {
        return {
          salesAgentId: salesAgentId,
          customerCount: 0,
          orderCount: 0,
          message: "No customers assigned to this sales agent",
        };
      }

      // Get customer IDs
      const customerIds = customerRows.map((customer) => customer.id);

      // Get order count for current month only
      const orderCountQuery = `
                SELECT COUNT(*) as orderCount
                FROM orders 
                WHERE userId IN (${customerIds.map(() => "?").join(",")})
                AND YEAR(createdAt) = YEAR(CURDATE())
                AND MONTH(createdAt) = MONTH(CURDATE())
            `;

      const [orderRows] = await connection.query(orderCountQuery, customerIds);

      return {
        salesAgentId: salesAgentId,
        customerCount: customerRows.length,
        orderCount: orderRows[0]?.orderCount || 0,
        month: new Date().getMonth() + 1,
        year: new Date().getFullYear(),
        customers: customerRows,
      };
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error in getOrderCountBySalesAgent:", error);
    throw error;
  }
};

exports.getTodayStats = async (salesAgentId) => {
  try {
    const connection = await db.collectionofficer.promise().getConnection();

    try {
      // Get current date in YYYY-MM-DD format
      const today = new Date();
      const formattedDate = `${today.getFullYear()}-${(today.getMonth() + 1).toString().padStart(2, "0")}-${today.getDate().toString().padStart(2, "0")}`;

      // Get today's stats
      const [rows] = await connection.query(
        "SELECT target, completed, numOfStars FROM salesagentstars WHERE salesagentId = ? AND date = ?",
        [salesAgentId, formattedDate],
      );

      // Return default values if no record found
      if (rows.length === 0) {
        return {
          target: 10,
          completed: 0,
          numOfStars: 0,
          progress: 0,
        };
      }

      // Calculate progress (between 0 and 1)
      const progress =
        rows[0].target > 0
          ? Math.min(rows[0].completed / rows[0].target, 1)
          : 0;

      return {
        target: rows[0].target,
        completed: rows[0].completed,
        numOfStars: rows[0].numOfStars,
        progress,
      };
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error in getTodayStats:", error);
    throw new Error(`Failed to get today's stats: ${error.message}`);
  }
};

exports.getMonthlyStats = async (salesAgentId) => {
  try {
    const connection = await db.collectionofficer.promise().getConnection();

    try {
      // Get current month range
      const today = new Date();
      const year = today.getFullYear();
      const month = today.getMonth() + 1;
      const firstDay = `${year}-${month.toString().padStart(2, "0")}-01`;
      const lastDay =
        month === 12
          ? `${year + 1}-01-01`
          : `${year}-${(month + 1).toString().padStart(2, "0")}-01`;

      // Get sum of numOfStars and targetAchievedDays for the current month
      const [rows] = await connection.query(
        "SELECT SUM(numOfStars) as totalStars, COUNT(CASE WHEN completed >= target AND target > 0 THEN 1 END) as targetAchievedDays FROM salesagentstars WHERE salesagentId = ? AND date >= ? AND date < ?",
        [salesAgentId, firstDay, lastDay],
      );

      return {
        totalStars: rows[0].totalStars || 0,
        targetAchievedDays: rows[0].targetAchievedDays || 0,
      };
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error in getMonthlyStats:", error);
    throw new Error(`Failed to get monthly stats: ${error.message}`);
  }
};

exports.getTotalDeliveredValueBySalesAgent = async (salesAgentId) => {
  try {
    const connection = await db.collectionofficer.promise().getConnection();
    try {
      const [rows] = await connection.query(
        `SELECT COALESCE(SUM(p.fullTotal), 0) AS totalDeliveredAmount
         FROM collection_officer.processorders p
         JOIN collection_officer.orders o ON p.orderid = o.id
         JOIN collection_officer.marketplaceusers m ON o.userId = m.id
        WHERE m.salesAgent = ?
          AND m.isActive = 1
          AND p.status IN ('Delivered', 'Picked up')`,
        [salesAgentId],
      );
      return parseFloat(rows[0]?.totalDeliveredAmount || 0);
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error in getTotalDeliveredValueBySalesAgent:", error);
    throw error;
  }
};

exports.getCombinedStats = async (salesAgentId) => {
  try {
    const dailyStats = await exports.getTodayStats(salesAgentId);
    const monthlyStats = await exports.getMonthlyStats(salesAgentId);
    const totalDeliveredValue = await exports.getTotalDeliveredValueBySalesAgent(salesAgentId);

    return {
      daily: dailyStats,
      monthly: monthlyStats,
      totalDeliveredValue,
    };
  } catch (error) {
    console.error("Error in getCombinedStats:", error);
    throw new Error(`Failed to get combined stats: ${error.message}`);
  }
};

exports.getAllAgentStats = async (salesAgentId) => {
  try {
    const connection = await db.collectionofficer.promise().getConnection();

    try {
      // Get today's stats
      const today = new Date();
      const formattedDate = `${today.getFullYear()}-${(today.getMonth() + 1).toString().padStart(2, "0")}-${today.getDate().toString().padStart(2, "0")}`;

      const [todayStats] = await connection.query(
        "SELECT target, completed, numOfStars FROM salesagentstars WHERE salesAgentId = ? AND date = ?",
        [salesAgentId, formattedDate],
      );

      // Calculate today's progress
      const dailyStats =
        todayStats.length > 0
          ? {
            target: todayStats[0].target,
            completed: todayStats[0].completed,
            numOfStars: todayStats[0].numOfStars,
            progress:
              todayStats[0].target > 0
                ? Math.min(todayStats[0].completed / todayStats[0].target, 1)
                : 0,
          }
          : {
            target: 10,
            completed: 0,
            numOfStars: 0,
            progress: 0,
          };

      // Get total number of stars for the agent (all time)
      const [totalStarsResult] = await connection.query(
        "SELECT SUM(numOfStars) as totalStars FROM salesagentstars WHERE salesAgentId = ?",
        [salesAgentId],
      );

      // Get count of total entries for this agent
      const [totalEntriesResult] = await connection.query(
        "SELECT COUNT(*) as totalEntries FROM salesagentstars WHERE salesAgentId = ?",
        [salesAgentId],
      );

      return {
        daily: dailyStats,
        monthly: {
          totalStars: totalStarsResult[0].totalStars || 0,
        },
        totalEntries: totalEntriesResult[0].totalEntries || 0,
      };
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error in getAllAgentStats:", error);
    throw new Error(`Failed to get agent stats: ${error.message}`);
  }
};

async function updateSalesAgentStars(connection, salesAgentId) {
  try {
    if (!salesAgentId) return;

    // Get current date in YYYY-MM-DD format
    const today = new Date();
    const formattedDate = `${today.getFullYear()}-${(today.getMonth() + 1).toString().padStart(2, "0")}-${today.getDate().toString().padStart(2, "0")}`;

    // Check if a record exists for this sales agent on the current date
    const [existingRows] = await connection.query(
      "SELECT id, completed, target, numOfStars FROM salesagentstars WHERE salesagentId = ? AND date = ?",
      [salesAgentId, formattedDate],
    );

    if (existingRows.length > 0) {
      // Record exists, update the completed count by incrementing it
      const currentRecord = existingRows[0];
      const currentCompleted = currentRecord.completed || 0;
      const newCompleted = currentCompleted + 1;
      const targetValue = currentRecord.target || 0;

      // Determine if numOfStars should be updated
      let numOfStars = currentRecord.numOfStars || 0;
      if (newCompleted === targetValue) {
        numOfStars = 1;
      }

      await connection.query(
        "UPDATE salesagentstars SET completed = ?, numOfStars = ? WHERE id = ?",
        [newCompleted, numOfStars, currentRecord.id],
      );
    } else {
      await connection.query(
        "INSERT INTO salesagentstars (salesagentId, date, completed, target, numOfStars) VALUES (?, ?, ?, ?, ?)",
        [salesAgentId, formattedDate, 1, 0, 0], // Initialize with defaults
      );
    }
  } catch (error) {
    console.error("Error updating sales agent stars:", error);
  }
}

exports.getReturnReason = async (orderId) => {
  let connection;
  try {
    // Get connection from pool
    connection = await db.collectionofficer.promise().getConnection();

    // Check if orderId matches processorders.id
    const [procRows] = await connection.query(
      `SELECT id FROM collection_officer.processorders WHERE id = ? LIMIT 1`,
      [orderId],
    );

    const filterField =
      procRows && procRows.length > 0 ? "po.id" : "po.orderId";

    // Single query with joins to get return reason directly
    const returnReasonSql = `
            SELECT rr.rsnEnglish as returnReason , dro.note as otherReason
            FROM collection_officer.processorders po
            INNER JOIN collection_officer.driverorders do ON do.orderId = po.id
            INNER JOIN collection_officer.driverreturnorders dro ON dro.drvOrderId = do.id
            INNER JOIN collection_officer.returnreason rr ON rr.id = dro.returnReasonId
            WHERE ${filterField} = ?
            ORDER BY dro.createdAt DESC
            LIMIT 1
        `;

    const [result] = await connection.query(returnReasonSql, [orderId]);

    if (!result || result.length === 0) {
      return { message: "Return reason not found" };
    }

    return {
      returnReason: result[0].returnReason,
      otherReason: result[0].otherReason || null,
    };
  } catch (err) {
    console.error("Database error in getReturnReason:", err);
    throw err;
  } finally {
    // Always release the connection back to the pool
    if (connection) {
      connection.release();
    }
  }
};

exports.getHold = async (orderId) => {
  let connection;
  try {
    connection = await db.collectionofficer.promise().getConnection();

    // Check if orderId matches processorders.id
    const [procRows] = await connection.query(
      `SELECT id FROM collection_officer.processorders WHERE id = ? LIMIT 1`,
      [orderId],
    );

    const filterField =
      procRows && procRows.length > 0 ? "po.id" : "po.orderId";

    const holdCheckSql = `
      SELECT 
        po.orderId        AS businessOrderId,
        dho.id            AS holdRecordId,
        dho.drvOrderId,
        dho.restartedTime,
        dho.createdAt     AS holdCreatedAt,
        hr.rsnEnglish     AS holdReason
      FROM collection_officer.processorders po
      LEFT JOIN collection_officer.driverorders  do  ON po.id      = do.orderId
      LEFT JOIN collection_officer.driverholdorders dho ON do.id   = dho.drvOrderId
      LEFT JOIN collection_officer.holdreason     hr  ON dho.holdReasonId = hr.id
      WHERE ${filterField} = ?
        AND dho.id IS NOT NULL
      ORDER BY dho.createdAt ASC
    `;

    const [rows] = await connection.query(holdCheckSql, [orderId]);

    if (!rows || rows.length === 0) {
      return { success: true, data: [] };
    }

    const holdEvents = rows.map((row) => ({
      holdRecordId: row.holdRecordId,
      isHold: row.restartedTime === null,
      holdReason: row.holdReason ?? null,
      otherReason: null,
      restartedTime: row.restartedTime ?? null,
      holdCreatedAt: row.holdCreatedAt,
    }));

    return { success: true, data: holdEvents };
  } catch (err) {
    console.error("Database error in getHold:", err);
    throw err;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

exports.checkOrderPaymentStatus = async (orderId) => {
  let connection;
  try {
    connection = await db.collectionofficer.promise().getConnection();

    const paymentCheckSql = `
      SELECT 
        o.id,
        o.userId,
        po.orderId,
        po.isPaid,
        po.amount,
        mu.cusId
      FROM collection_officer.processorders po
      LEFT JOIN collection_officer.orders o ON o.id = po.orderId
      LEFT JOIN collection_officer.marketplaceusers mu ON mu.id = o.userId
      WHERE po.orderId = ?
      LIMIT 1
    `;

    const [rows] = await connection.query(paymentCheckSql, [orderId]);

    if (!rows || rows.length === 0) {
      return { success: true, data: { isPaid: 0, amount: 0, cusId: null } };
    }

    const row = rows[0];
    const amount = Number(row.amount) || 0;
    const isPaid = Number(row.isPaid) === 1 && amount > 0 ? 1 : 0;

    return {
      success: true,
      data: {
        isPaid,
        amount,
        cusId: row.cusId ?? null,
      },
    };
  } catch (err) {
    console.error("Database error in checkOrderPaymentStatus:", err);
    throw err;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

exports.getDailyTargets = async (
  salesAgentId,
  month,
  year,
  page = 1,
  limit = 5,
) => {
  let connection;

  try {
    connection = await db.collectionofficer.promise().getConnection();

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 100);
    const offset = (pageNum - 1) * limitNum;

    // first day of the month -> first day of next month (index friendly)
    const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const endDate = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;

    const whereSql = `
      WHERE s.salesAgentId = ?
        AND s.date >= ?
        AND s.date < ?
    `;
    const params = [salesAgentId, startDate, endDate];

    // ---------- total count ----------
    const [countResult] = await connection.execute(
      `SELECT COUNT(*) AS totalCount
       FROM collection_officer.salesagentstars s
       ${whereSql}`,
      params,
    );
    const totalCount = countResult[0].totalCount;

    // ---------- page of daily records ----------
    const [rows] = await connection.execute(
      `SELECT
         s.id,
         DATE_FORMAT(s.date, '%Y-%m-%d') AS date,
         s.target,
         s.completed,
         s.numOfStars
       FROM collection_officer.salesagentstars s
       ${whereSql}
       ORDER BY s.date DESC, s.id DESC
       LIMIT ${limitNum} OFFSET ${offset}`,
      params,
    );

    return { records: rows, totalCount };
  } catch (err) {
    console.error("Database error:", err);
    throw err;
  } finally {
    if (connection) connection.release();
  }
};


exports.getCustomersTotalValueSummary = async (salesAgentId, { page = 1, limit = 5, filter = "all" } = {}) => {
  let connection;
  try {
    connection = await db.collectionofficer.promise().getConnection();

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.max(parseInt(limit, 10) || 5, 1);
    const offset = (pageNum - 1) * limitNum;

    // 1. Grand total of delivered / picked up orders for all customers of this sales agent
    const [totalRows] = await connection.query(
      `SELECT COALESCE(SUM(p.fullTotal), 0) AS grandTotal
       FROM collection_officer.processorders p
       JOIN collection_officer.orders o ON p.orderid = o.id
       JOIN collection_officer.marketplaceusers m ON o.userId = m.id
       WHERE m.salesAgent = ?
         AND m.isActive = 1
         AND p.status IN ('Delivered', 'Picked up')`,
      [salesAgentId]
    );
    const grandTotalValue = parseFloat(totalRows[0]?.grandTotal || 0);

    // 2. Customer counts by category
    const [countsRows] = await connection.query(
      `SELECT
         COUNT(*) AS allCount,
         COALESCE(SUM(CASE WHEN m.buyerType = 'Wholesale' THEN 0 ELSE 1 END), 0) AS retailCount,
         COALESCE(SUM(CASE WHEN m.buyerType = 'Wholesale' THEN 1 ELSE 0 END), 0) AS wholesaleCount
       FROM collection_officer.marketplaceusers m
       WHERE m.salesAgent = ?
         AND m.isActive = 1`,
      [salesAgentId]
    );

    const allCount = parseInt(countsRows[0]?.allCount || 0, 10);
    const retailCount = parseInt(countsRows[0]?.retailCount || 0, 10);
    const wholesaleCount = parseInt(countsRows[0]?.wholesaleCount || 0, 10);

    // 3. Filter condition
    let filterSql = "";
    if (filter === "retail") {
      filterSql = " AND (m.buyerType = 'Retail' OR m.buyerType IS NULL)";
    } else if (filter === "wholesale") {
      filterSql = " AND m.buyerType = 'Wholesale'";
    }

    // 4. Total filtered count
    const [filterCountRows] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM collection_officer.marketplaceusers m
       WHERE m.salesAgent = ?
         AND m.isActive = 1
         ${filterSql}`,
      [salesAgentId]
    );
    const totalRecords = parseInt(filterCountRows[0]?.total || 0, 10);
    const totalPages = Math.ceil(totalRecords / limitNum) || 1;

    // 5. Paginated customers with completed sales sum and count
    const [customerRows] = await connection.query(
      `SELECT
         m.id,
         m.cusId,
         m.title,
         m.firstName,
         m.lastName,
         m.phoneCode,
         m.phoneNumber,
         m.buyerType,
         m.companyName,
         m.created_at AS createdAt,
         COALESCE(sales.totalCompletedSales, 0) AS totalCompletedSales,
         COALESCE(sales.completedOrdersCount, 0) AS completedOrdersCount
       FROM collection_officer.marketplaceusers m
       LEFT JOIN (
         SELECT
           o.userId,
           SUM(p.fullTotal) AS totalCompletedSales,
           COUNT(p.id) AS completedOrdersCount
         FROM collection_officer.processorders p
         JOIN collection_officer.orders o ON p.orderid = o.id
         WHERE p.status IN ('Delivered', 'Picked up')
         GROUP BY o.userId
       ) sales ON sales.userId = m.id
       WHERE m.salesAgent = ?
         AND m.isActive = 1
         ${filterSql}
       ORDER BY m.firstName ASC, m.lastName ASC, m.id ASC
       LIMIT ? OFFSET ?`,
      [salesAgentId, limitNum, offset]
    );

    const customers = customerRows.map((c) => {
      const fullPhone = `${c.phoneCode || ""}${c.phoneNumber || ""}`;
      return {
        id: c.id,
        cusId: c.cusId,
        title: c.title,
        firstName: c.firstName,
        lastName: c.lastName,
        phoneNumber: fullPhone,
        buyerType: c.buyerType || "Retail",
        companyName: c.companyName || null,
        createdAt: c.createdAt,
        totalCompletedSales: parseFloat(c.totalCompletedSales || 0),
        completedOrdersCount: parseInt(c.completedOrdersCount || 0, 10),
      };
    });

    return {
      grandTotalValue,
      counts: {
        all: allCount,
        retail: retailCount,
        wholesale: wholesaleCount,
      },
      customers,
      pagination: {
        currentPage: pageNum,
        totalPages,
        totalRecords,
        limit: limitNum,
      },
    };
  } catch (err) {
    console.error("Error in getCustomersTotalValueSummary:", err);
    throw err;
  } finally {
    if (connection) connection.release();
  }
};

exports.checkConfirmedSubscriptionOnDateDao = async (userId, scheduleDate) => {
  const promiseDb = db.collectionofficer.promise();
  const dateStr = formatDateYmdLocal(scheduleDate);
  if (!userId || !dateStr) {
    return {
      hasConfirmedSubscription: false,
      orderId: null,
      processOrderId: null,
      sheduleDate: dateStr || null,
    };
  }

  const [rows] = await promiseDb.query(
    `
    SELECT
      o.id AS orderId,
      po.id AS processOrderId,
      DATE_FORMAT(po.sheduleDate, '%Y-%m-%d') AS sheduleDate,
      o.ordType,
      po.status,
      po.isConfirmed
    FROM collection_officer.processorders po
    INNER JOIN collection_officer.orders o ON o.id = po.orderId
    WHERE o.userId = ?
      AND LOWER(TRIM(COALESCE(o.ordType, ''))) IN ('subscription', 'subscribtion', 'subcription')
      AND po.status = 'Ordered'
      AND COALESCE(po.isConfirmed, 0) = 1
      AND DATE(po.sheduleDate) = DATE(?)
    ORDER BY po.id DESC
    LIMIT 1
    `,
    [userId, dateStr],
  );

  if (!rows || rows.length === 0) {
    return {
      hasConfirmedSubscription: false,
      orderId: null,
      processOrderId: null,
      sheduleDate: dateStr,
    };
  }

  return {
    hasConfirmedSubscription: true,
    orderId: rows[0].orderId,
    processOrderId: rows[0].processOrderId,
    sheduleDate: rows[0].sheduleDate || dateStr,
  };
};
