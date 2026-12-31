const orderDao = require("../dao/orders-dao");
const { orderValidationSchema } = require("../validation/orders-validation");

exports.createOrder = async (req, res) => {
  try {
    try {
      await orderValidationSchema.validateAsync(req.body);
    } catch (validationError) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        error: validationError.details
          ? validationError.details[0].message
          : validationError.message,
      });
    }

    const salesAgentId = req.user.id;
    const { orderData } = req.body;

    // Validate required fields
    if (!orderData || !salesAgentId) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields",
        error: "orderData and salesAgentId are required",
      });
    }

    if (!orderData.userId) {
      return res.status(400).json({
        success: false,
        message: "Missing user information",
        error: "userId is required in orderData",
      });
    }

    const result = await orderDao.processOrder(orderData, salesAgentId);

    res.status(201).json({
      success: true,
      message: "Order created successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error creating order:", error);

    // Handle specific error types
    if (error.message.includes("User not found")) {
      return res.status(404).json({
        success: false,
        message: "User not found",
        error: "The specified user does not exist in the system",
      });
    }

    if (
      error.message.includes("connection") ||
      error.message.includes("ECONNREFUSED")
    ) {
      return res.status(503).json({
        success: false,
        message: "Database connection failed",
        error: "Unable to connect to the database. Please try again later.",
      });
    }

    if (
      error.message.includes("Transaction") ||
      error.message.includes("rollback")
    ) {
      return res.status(500).json({
        success: false,
        message: "Transaction failed",
        error: "Order processing was interrupted. Please try again.",
      });
    }

    if (error.message.includes("QR Code")) {
      return res.status(500).json({
        success: false,
        message: "QR code generation failed",
        error: "Failed to generate invoice QR code. Please contact support.",
      });
    }

    // Default error response
    res.status(500).json({
      success: false,
      message: "Failed to create order",
      error:
        error.message ||
        "An unexpected error occurred while processing your order",
    });
  }
};

exports.getAllOrderDetails = async (req, res) => {
  try {
    const salesAgentId = req.user.id;

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);

    const search = String(req.query.search || "").trim();
    const dateFrom = String(req.query.dateFrom || "").trim();
    const dateTo = String(req.query.dateTo || "").trim();

    const result = await orderDao.getAllOrderDetails(salesAgentId, page, limit, {
      search,
      dateFrom,
      dateTo,
    });

    const totalPages = Math.ceil(result.totalCount / limit);

    res.status(200).json({
      success: true,
      count: result.orders.length,
      totalCount: result.totalCount,
      currentPage: page,
      totalPages,
      hasMore: page < totalPages,
      data: result.orders,
    });
  } catch (error) {
    console.error("Error fetching all order details:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
      error: error.message,
    });
  }
};

exports.getOrderById = async (req, res) => {
  try {
    const orderId = req.params.orderId;

    // Validate orderId
    if (!orderId || isNaN(parseInt(orderId))) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const order = await orderDao.getOrderById(orderId);

    if (order.message) {
      return res.status(404).json({
        success: false,
        message: order.message,
      });
    }

    res.status(200).json({
      success: true,
      data: order,
    });
  } catch (error) {
    console.error("Error fetching order by ID:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
      error: error.message,
    });
  }
};

exports.getOrderByCustomerId = async (req, res) => {
  try {
    const customerId = req.params.id;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 5;
    const status = req.query.status || null; // ← NEW

    if (!customerId || isNaN(parseInt(customerId))) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid customer ID" });
    }
    if (page < 1 || limit < 1) {
      return res.status(400).json({
        success: false,
        message: "Page and limit must be positive integers",
      });
    }

    const result = await orderDao.getOrderByCustomerId(
      customerId,
      page,
      limit,
      status,
    ); 

    if (result.message) {
      return res.status(404).json({ success: false, message: result.message });
    }

    res.status(200).json({
      success: true,
      data: result.orders,
      totalCount: result.totalCount,
      currentPage: page,
      totalPages: Math.ceil(result.totalCount / limit),
      hasMore: page * limit < result.totalCount,
    });
  } catch (error) {
    console.error("Error fetching orders by customer ID:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
      error: error.message,
    });
  }
};

exports.getCustomerDetailsCustomerId = async (req, res) => {
  try {
    const customerId = req.params.id;

    // Validate customerId
    if (!customerId || isNaN(parseInt(customerId))) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID",
      });
    }

    // Make sure to import orderDao correctly
    const customerData = await orderDao.getDataCustomerId(customerId);

    if (customerData.message) {
      return res.status(404).json({
        success: false,
        message: customerData.message,
      });
    }

    res.status(200).json({
      success: true,
      data: customerData,
    });
  } catch (error) {
    console.error("Error fetching customer details by ID:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch customer details",
      error: error.message,
    });
  }
};

exports.cancelOrder = async (req, res) => {
  try {
    const orderId = req.params.orderId;

    // Validate orderId
    if (!orderId || isNaN(parseInt(orderId))) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    // Call DAO to cancel the order
    const result = await orderDao.cancelOrder(orderId);

    if (result.message && !result.success) {
      return res.status(404).json({
        success: false,
        message: result.message,
      });
    }

    res.status(200).json({
      success: true,
      message: "Order cancelled successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error cancelling order:", error);
    res.status(500).json({
      success: false,
      message: "Failed to cancel order",
      error: error.message,
    });
  }
};

exports.reportOrder = async (req, res) => {
  try {
    const orderId = req.params.orderId;
    const { reportStatus } = req.body;

    // Validate orderId and reportStatus
    if (!orderId || isNaN(parseInt(orderId))) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    if (!reportStatus) {
      return res.status(400).json({
        success: false,
        message: "Report status is required",
      });
    }

    // Call DAO to update the order report status
    const result = await orderDao.reportOrder(orderId, reportStatus);

    if (result.message && !result.success) {
      return res.status(404).json({
        success: false,
        message: result.message,
      });
    }

    res.status(200).json({
      success: true,
      message: "Order report status updated successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error updating report status:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update report status",
      error: error.message,
    });
  }
};

exports.getExistingCustomersDeliveredTotal = async (req, res) => {
  try {
    const salesAgentId = req.user.id;
    if (!salesAgentId) {
      return res.status(400).json({ success: false, message: "Sales agent ID is required" });
    }
    const total = await orderDao.getTotalDeliveredValueBySalesAgent(salesAgentId);
    return res.status(200).json({ success: true, data: { totalDeliveredValue: total } });
  } catch (error) {
    console.error("Error in getExistingCustomersDeliveredTotal:", error);
    return res.status(500).json({ success: false, message: "Failed to get total delivered value", error: error.message });
  }
};

exports.getAgentStats = async (req, res) => {
  try {
    const salesAgentId = req.user.id;

    if (!salesAgentId) {
      return res.status(400).json({
        success: false,
        message: "Sales agent ID is required",
      });
    }

    // Get combined stats for the agent
    const stats = await orderDao.getCombinedStats(salesAgentId);

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error("Error in getAgentStats:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get sales agent stats",
      error: error.message,
    });
  }
};

exports.getAgentAllStars = async (req, res) => {
  try {
    const salesAgentId = req.user.id;

    if (!salesAgentId) {
      return res.status(400).json({
        success: false,
        message: "Sales agent ID is required",
      });
    }

    const stats = await orderDao.getAllAgentStats(salesAgentId);

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error("Error in getAgentAllStars:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get sales agent stars data",
      error: error.message,
    });
  }
};

exports.getOrderCountBySalesAgent = async (req, res) => {
  try {
    const salesAgentId = req.user.id;
    const result = await orderDao.getOrderCountBySalesAgent(salesAgentId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Error in getOrderCountBySalesAgent:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch order count by sales agent",
      error: error.message,
    });
  }
};

exports.getReturnReason = async (req, res) => {
  try {
    const orderId = req.params.orderId;

    // Validate orderId
    if (!orderId || isNaN(parseInt(orderId))) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    // Get return reason
    const returnReasonData = await orderDao.getReturnReason(orderId);

    if (returnReasonData.message) {
      return res.status(404).json({
        success: false,
        message: returnReasonData.message,
      });
    }

    res.status(200).json({
      success: true,
      data: returnReasonData,
    });
  } catch (error) {
    console.error("Error fetching return reason:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch return reason",
      error: error.message,
    });
  }
};

exports.getHold = async (req, res) => {
  try {
    const orderId = req.params.orderId;
    if (!orderId || isNaN(parseInt(orderId))) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid order ID" });
    }

    const result = await orderDao.getHold(orderId);

    return res.status(200).json({
      success: true,
      data: result.data,
    });
  } catch (error) {
    console.error("Error fetching hold status:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch hold status",
      error: error.message,
    });
  }
};

exports.getDeliveredOrdersTotal = async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (isNaN(userId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid user ID" });
    }

    const result = await orderDao.getDeliveredOrdersTotal(userId);

    if (!result) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Error in getDeliveredOrdersTotal:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch credit limit",
      error: error.message,
    });
  }
};

exports.checkOrderPaymentStatus = async (req, res) => {
  const { orderId } = req.params;
  try {
    const result = await orderDao.checkOrderPaymentStatus(orderId);
    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getDailyTargets = async (req, res) => {
  try {
    const salesAgentId = req.user.id;

    const now = new Date();
    const month = parseInt(req.query.month, 10) || now.getMonth() + 1; // 1-12
    const year = parseInt(req.query.year, 10) || now.getFullYear();

    if (month < 1 || month > 12 || year < 2000 || year > 2100) {
      return res.status(400).json({
        success: false,
        message: "Invalid month or year",
      });
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), 100);

    const result = await orderDao.getDailyTargets(
      salesAgentId,
      month,
      year,
      page,
      limit,
    );

    const totalPages = Math.max(Math.ceil(result.totalCount / limit), 1);

    res.status(200).json({
      success: true,
      count: result.records.length,
      totalCount: result.totalCount,
      currentPage: page,
      totalPages,
      hasMore: page < totalPages,
      data: result.records,
    });
  } catch (error) {
    console.error("Error fetching daily targets:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch daily targets",
      error: error.message,
    });
  }
};

exports.getCustomersTotalValueSummary = async (req, res) => {
  try {
    const salesAgentId = req.user.id;
    if (!salesAgentId) {
      return res.status(400).json({ success: false, message: "Sales agent ID is required" });
    }
    const { page, limit, filter } = req.query;
    const result = await orderDao.getCustomersTotalValueSummary(salesAgentId, { page, limit, filter });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Error in getCustomersTotalValueSummary:", error);
    return res.status(500).json({ success: false, message: "Failed to get customers total value summary", error: error.message });
  }
};

exports.checkConfirmedSubscriptionOnDate = async (req, res) => {
  try {
    const { userId, scheduleDate } = req.query;
    if (!userId || !scheduleDate) {
      return res.status(400).json({
        success: false,
        message: "userId and scheduleDate are required",
      });
    }

    const result = await orderDao.checkConfirmedSubscriptionOnDateDao(
      Number(userId),
      String(scheduleDate),
    );

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Error checking confirmed subscription on date:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to check confirmed subscription on date",
      error: error.message,
    });
  }
};
