const express = require('express');
const router = express.Router();
const orderEp = require('../end-point/order-ep');
const auth = require('../middleware/auth.middleware');
const timeout = require('../middleware/timeout.middleware');

router.post('/create-order', timeout(120000), auth, orderEp.createOrder);

router.get('/get-orders', auth, orderEp.getAllOrderDetails);

router.get('/get-order/:orderId', orderEp.getOrderById);

router.get('/get-order-bycustomerId/:id', orderEp.getOrderByCustomerId);

router.get('/get-customer-data/:id', orderEp.getCustomerDetailsCustomerId);

router.post('/cancel-order/:orderId', auth, orderEp.cancelOrder);

router.post('/report-order/:orderId', auth, orderEp.reportOrder);

router.get('/sales-agent', auth, orderEp.getAgentStats);
router.get('/delivered-existing-total', auth, orderEp.getExistingCustomersDeliveredTotal);
router.get('/customers-total-value', auth, orderEp.getCustomersTotalValueSummary);

router.get('/get-All-Start', auth, orderEp.getAgentAllStars);

router.get('/order-count', auth, orderEp.getOrderCountBySalesAgent);

router.get('/get-return-reason/:orderId', orderEp.getReturnReason);

router.get('/get-hold-reason/:orderId', orderEp.getHold);

router.get('/delivered-total/:userId', auth, orderEp.getDeliveredOrdersTotal);

router.get('/check-payment-status/:orderId', orderEp.checkOrderPaymentStatus);

router.get('/daily-targets', auth, orderEp.getDailyTargets);

module.exports = router;