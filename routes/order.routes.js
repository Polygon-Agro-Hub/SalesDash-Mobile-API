const express = require('express');
const router = express.Router();
const orderEp = require('../end-point/order-ep');
const auth = require('../middleware/auth.middleware');
const timeout = require('../middleware/timeout.middleware');

/**
 * @openapi
 * /api/orders/create-order:
 *   post:
 *     tags:
 *       - Orders
 *     summary: Create a one-time or recurring order for an owned customer
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderData
 *             properties:
 *               orderData:
 *                 type: object
 *                 required:
 *                   - userId
 *                   - isPackage
 *                   - total
 *                   - fullTotal
 *                   - discount
 *                   - deliveryCharge
 *                   - sheduleTime
 *                   - paymentMethod
 *                 properties:
 *                   userId:
 *                     type: integer
 *                   isPackage:
 *                     type: integer
 *                     enum: [0, 1]
 *                   packageId:
 *                     type: integer
 *                   total:
 *                     type: number
 *                   fullTotal:
 *                     type: number
 *                   discount:
 *                     type: number
 *                   deliveryCharge:
 *                     type: number
 *                   sheduleType:
 *                     type: string
 *                     enum: [One Time, Once a Week, Twice a Week]
 *                   sheduleDate:
 *                     type: string
 *                     nullable: true
 *                   validityPeriod:
 *                     type: integer
 *                     nullable: true
 *                   selectedDays:
 *                     type: array
 *                     items:
 *                       type: string
 *                   calculatedOrders:
 *                     type: array
 *                     items:
 *                       type: object
 *                   sheduleTime:
 *                     type: string
 *                   paymentMethod:
 *                     type: string
 *                   isPaid:
 *                     type: integer
 *                     enum: [0, 1]
 *                   isFinalizeImdt:
 *                     type: integer
 *                     enum: [0, 1]
 *                   isConfirmed:
 *                     type: integer
 *                     enum: [0, 1]
 *                   buyerType:
 *                     type: string
 *                   isWholesale:
 *                     type: integer
 *                     enum: [0, 1]
 *                   deliveryAddress:
 *                     type: object
 *                     nullable: true
 *                   items:
 *                     type: array
 *                     items:
 *                       type: object
 *                       required:
 *                         - productId
 *                         - qty
 *                         - unit
 *                         - price
 *                       properties:
 *                         productId:
 *                           type: integer
 *                         qty:
 *                           type: number
 *                         unit:
 *                           type: string
 *                         price:
 *                           type: number
 *                         discount:
 *                           type: number
 *     responses:
 *       201:
 *         description: Order created successfully
 *       400:
 *         description: Validation failed or missing required fields
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: User not found
 *       500:
 *         description: Failed to create order
 */
router.post('/create-order', timeout(120000), auth, orderEp.createOrder);

/**
 * @openapi
 * /api/orders/get-orders:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get paginated orders for customers managed by the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Invoice number search string
 *       - in: query
 *         name: dateFrom
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: dateTo
 *         schema:
 *           type: string
 *           format: date
 *     responses:
 *       200:
 *         description: Orders retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/get-orders', auth, orderEp.getAllOrderDetails);

/**
 * @openapi
 * /api/orders/get-order/{orderId}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get detailed information for an order or process order ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Order details fetched successfully
 *       400:
 *         description: Invalid order ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Order not found
 */
router.get('/get-order/:orderId', auth, orderEp.getOrderById);

/**
 * @openapi
 * /api/orders/get-order-bycustomerId/{id}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get paginated orders for a specific customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Customer marketplaceusers ID
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 5
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Customer orders fetched successfully
 *       400:
 *         description: Invalid customer ID or pagination parameters
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: No orders found for customer
 */
router.get('/get-order-bycustomerId/:id', auth, orderEp.getOrderByCustomerId);

/**
 * @openapi
 * /api/orders/get-customer-data/{id}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get basic customer details by customer ID for order summary
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Customer details fetched successfully
 *       400:
 *         description: Invalid customer ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Customer not found
 */
router.get('/get-customer-data/:id', auth, orderEp.getCustomerDetailsCustomerId);

/**
 * @openapi
 * /api/orders/cancel-order/{orderId}:
 *   post:
 *     tags:
 *       - Orders
 *     summary: Cancel an order and process card credit refund if paid
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Order cancelled successfully
 *       400:
 *         description: Invalid order ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Order not found or already cancelled
 */
router.post('/cancel-order/:orderId', auth, orderEp.cancelOrder);

/**
 * @openapi
 * /api/orders/report-order/{orderId}:
 *   post:
 *     tags:
 *       - Orders
 *     summary: Update reportStatus for an order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reportStatus
 *             properties:
 *               reportStatus:
 *                 type: string
 *     responses:
 *       200:
 *         description: Order report status updated successfully
 *       400:
 *         description: Invalid order ID or missing reportStatus
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Order not found
 */
router.post('/report-order/:orderId', auth, orderEp.reportOrder);

/**
 * @openapi
 * /api/orders/sales-agent:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get combined daily, monthly, and delivered stats for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sales agent stats retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/sales-agent', auth, orderEp.getAgentStats);

/**
 * @openapi
 * /api/orders/delivered-existing-total:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get total delivered order value across existing customers of the agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Total delivered value retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/delivered-existing-total', auth, orderEp.getExistingCustomersDeliveredTotal);

/**
 * @openapi
 * /api/orders/customers-total-value:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get paginated customer completed sales totals and category counts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 5
 *       - in: query
 *         name: filter
 *         schema:
 *           type: string
 *           enum: [all, retail, wholesale]
 *           default: all
 *     responses:
 *       200:
 *         description: Customer total value summary retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/customers-total-value', auth, orderEp.getCustomersTotalValueSummary);

/**
 * @openapi
 * /api/orders/get-All-Start:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get all star metrics and sales statistics for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Agent star statistics retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/get-All-Start', auth, orderEp.getAgentAllStars);

/**
 * @openapi
 * /api/orders/order-count:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get current month order count for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Monthly order count retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/order-count', auth, orderEp.getOrderCountBySalesAgent);

/**
 * @openapi
 * /api/orders/get-return-reason/{orderId}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get return reason details for a returned order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Return reason fetched successfully
 *       400:
 *         description: Invalid order ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Return reason not found
 */
router.get('/get-return-reason/:orderId', auth, orderEp.getReturnReason);

/**
 * @openapi
 * /api/orders/get-hold-reason/{orderId}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get hold status and hold events for an order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Hold events retrieved successfully
 *       400:
 *         description: Invalid order ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/get-hold-reason/:orderId', auth, orderEp.getHold);

/**
 * @openapi
 * /api/orders/delivered-total/{userId}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get customer credit limit information by customer userId
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Customer credit limit fetched successfully
 *       400:
 *         description: Invalid user ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: User not found
 */
router.get('/delivered-total/:userId', auth, orderEp.getDeliveredOrdersTotal);

/**
 * @openapi
 * /api/orders/check-payment-status/{orderId}:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Check payment status and paid amount for an order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Payment status returned
 *       400:
 *         description: Invalid order ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/check-payment-status/:orderId', auth, orderEp.checkOrderPaymentStatus);

/**
 * @openapi
 * /api/orders/daily-targets:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Get paginated daily sales targets for a month and year
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 12
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 5
 *     responses:
 *       200:
 *         description: Daily targets fetched successfully
 *       400:
 *         description: Invalid month or year
 *       401:
 *         description: Unauthorized
 */
router.get('/daily-targets', auth, orderEp.getDailyTargets);

/**
 * @openapi
 * /api/orders/check-confirmed-subscription:
 *   get:
 *     tags:
 *       - Orders
 *     summary: Check if customer has a confirmed subscription order on a given schedule date
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: userId
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: scheduleDate
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Check completed
 *       400:
 *         description: Missing parameters
 *       401:
 *         description: Unauthorized
 */
router.get('/check-confirmed-subscription', auth, orderEp.checkConfirmedSubscriptionOnDate);

module.exports = router;
