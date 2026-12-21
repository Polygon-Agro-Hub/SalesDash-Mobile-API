const express = require('express');
const router = express.Router();
const customerEp = require('../end-point/customer-ep');
const auth = require('../middleware/auth.middleware');
const {
  authorizeCustomer,
  authorizeSavedAddress,
  authorizeListItem,
} = require('../middleware/ownership.middleware');

/**
 * @openapi
 * /api/customer/add-customer:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Register a new customer under the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - firstName
 *               - lastName
 *               - phoneNumber
 *               - nic
 *               - city
 *               - buildingType
 *               - houseNo
 *               - streetName
 *             properties:
 *               title:
 *                 type: string
 *                 example: Mr
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *                 example: "0771234567"
 *               email:
 *                 type: string
 *                 nullable: true
 *               docType:
 *                 type: string
 *                 enum: [NIC, PASS]
 *                 default: NIC
 *               nic:
 *                 type: string
 *               buyerType:
 *                 type: string
 *                 enum: [Retail, Wholesale]
 *                 default: Retail
 *               companyName:
 *                 type: string
 *               companyPhone:
 *                 type: string
 *               companyPhoneCode:
 *                 type: string
 *               brImg:
 *                 type: string
 *               city:
 *                 type: string
 *               buildingType:
 *                 type: string
 *                 enum: [House, Apartment]
 *               houseNo:
 *                 type: string
 *               streetName:
 *                 type: string
 *               buildingNo:
 *                 type: string
 *               buildingName:
 *                 type: string
 *               unitNo:
 *                 type: string
 *               floorNo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Customer added successfully
 *       400:
 *         description: Validation error or duplicate customer
 *       401:
 *         description: Unauthorized
 */
router.post('/add-customer', auth, customerEp.customerData);

/**
 * @openapi
 * /api/customer/get-customers:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get paginated list of customers belonging to the authenticated sales agent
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
 *         name: type
 *         schema:
 *           type: string
 *           enum: [new, existing]
 *       - in: query
 *         name: buyerType
 *         schema:
 *           type: string
 *           enum: [Retail, Wholesale]
 *     responses:
 *       200:
 *         description: Customers fetched successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/get-customers', auth, customerEp.getCustomers);

/**
 * @openapi
 * /api/customer/get-customer-data/{cusId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get full profile and building details for an owned customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: cusId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Customer data retrieved successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Customer not found
 */
router.get('/get-customer-data/:cusId', auth, authorizeCustomer('params.cusId'), customerEp.getCustomerData);

/**
 * @openapi
 * /api/customer/get-customer-excludelist/{customerId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get customer profile details for exclude/prefer list workflows
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: customerId
 *         required: true
 *         schema:
 *           type: string
 *         description: Customer numeric ID or cusId
 *     responses:
 *       200:
 *         description: Customer exclude list metadata fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/get-customer-excludelist/:customerId', auth, authorizeCustomer('params.customerId', { allowNotFound: true }), customerEp.getCusDataExc);

/**
 * @openapi
 * /api/customer/update-customer-data/{cusId}:
 *   put:
 *     tags:
 *       - Customer
 *     summary: Update customer personal details
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: cusId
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
 *               - firstName
 *               - lastName
 *               - phoneNumber
 *               - nic
 *             properties:
 *               title:
 *                 type: string
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               email:
 *                 type: string
 *                 nullable: true
 *               nic:
 *                 type: string
 *     responses:
 *       200:
 *         description: Customer data updated successfully
 *       400:
 *         description: Validation failed or duplicate field
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Customer not found
 */
router.put('/update-customer-data/:cusId', auth, authorizeCustomer('params.cusId'), customerEp.updateCustomerData);

/**
 * @openapi
 * /api/customer/check-customer:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Check whether phone number, email, or NIC already exists
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - phoneNumber
 *             properties:
 *               phoneNumber:
 *                 type: string
 *               email:
 *                 type: string
 *                 nullable: true
 *               nic:
 *                 type: string
 *                 nullable: true
 *               excludeId:
 *                 type: integer
 *                 nullable: true
 *     responses:
 *       200:
 *         description: Valid new customer
 *       400:
 *         description: Duplicate phone number, email, or NIC found
 *       401:
 *         description: Unauthorized
 */
router.post("/check-customer", auth, customerEp.checkCustomer);

/**
 * @openapi
 * /api/customer/cutomer-count:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get customer count for the authenticated sales agent (legacy misspelled alias)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Customer count fetched successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/cutomer-count', auth, customerEp.getCustomerCountBySalesAgent);

/**
 * @openapi
 * /api/customer/customer-count:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get customer count for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Customer count fetched successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/customer-count', auth, customerEp.getCustomerCountBySalesAgent);

/**
 * @openapi
 * /api/customer/get-city:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get deliverable cities and delivery charges
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Cities fetched successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No City found
 */
router.get("/get-city", auth, customerEp.getAllPCity);

/**
 * @openapi
 * /api/customer/croplist:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get all retail crop items available for exclude/prefer lists
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Crops fetched successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No crops found
 */
router.get('/croplist', auth, customerEp.getAllCrops);

/**
 * @openapi
 * /api/customer/add/excludelist:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Replace/update customer exclude crop list
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - customerId
 *               - selectedCrops
 *             properties:
 *               customerId:
 *                 type: integer
 *               selectedCrops:
 *                 type: array
 *                 items:
 *                   type: integer
 *     responses:
 *       200:
 *         description: Exclude list updated successfully
 *       400:
 *         description: Invalid request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.post('/add/excludelist', auth, authorizeCustomer('body.customerId'), customerEp.addExcludeList);

/**
 * @openapi
 * /api/customer/add/preferlist:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Replace/update customer preferred crop list
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - customerId
 *               - selectedCrops
 *             properties:
 *               customerId:
 *                 type: integer
 *               selectedCrops:
 *                 type: array
 *                 items:
 *                   type: integer
 *     responses:
 *       200:
 *         description: Prefer list updated successfully
 *       400:
 *         description: Invalid request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.post('/add/preferlist', auth, authorizeCustomer('body.customerId'), customerEp.addPreList);

/**
 * @openapi
 * /api/customer/excludelist:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get excluded crop list for a customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: customerId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Exclude list fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: No crops found
 */
router.get('/excludelist', auth, authorizeCustomer('query.customerId'), customerEp.getCustomerExludelist);

/**
 * @openapi
 * /api/customer/preferlist:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get preferred crop list for a customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: customerId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Prefer list fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: No crops found
 */
router.get('/preferlist', auth, authorizeCustomer('query.customerId'), customerEp.getCustomerPreferlist);

/**
 * @openapi
 * /api/customer/excludelist/delete:
 *   delete:
 *     tags:
 *       - Customer
 *     summary: Delete an item from customer exclude list
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: excludeId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Item deleted successfully
 *       400:
 *         description: excludeId is required
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Item not found
 */
router.delete('/excludelist/delete', auth, authorizeListItem('excludelist', 'query.excludeId'), customerEp.deleteExcludeItem);

/**
 * @openapi
 * /api/customer/preferlist/delete:
 *   delete:
 *     tags:
 *       - Customer
 *     summary: Delete an item from customer prefer list
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: preferId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Item deleted successfully
 *       400:
 *         description: preferId is required
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Item not found
 */
router.delete('/preferlist/delete', auth, authorizeListItem('preferlist', 'query.preferId'), customerEp.deletePreferItem);

/**
 * @openapi
 * /api/customer/customerData/{customerId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get customer profile with wholesale BR application status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: customerId
 *         required: true
 *         schema:
 *           type: string
 *         description: Customer numeric ID or cusId
 *     responses:
 *       200:
 *         description: Customer location and wholesale status retrieved
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/customerData/:customerId', auth, authorizeCustomer('params.customerId', { allowNotFound: true }), customerEp.getCustomerDataLocation);

/**
 * @openapi
 * /api/customer/check-delivered-order/{customerId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Check whether customer has at least one delivered order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: customerId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Delivered order status returned
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/check-delivered-order/:customerId', auth, authorizeCustomer('params.customerId'), customerEp.checkDeliveredOrder);

/**
 * @openapi
 * /api/customer/update-residential-address/{cusId}:
 *   put:
 *     tags:
 *       - Customer
 *     summary: Update customer residential address (House or Apartment)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: cusId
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
 *               - buildingType
 *               - houseNo
 *               - streetName
 *             properties:
 *               buildingType:
 *                 type: string
 *                 enum: [House, Apartment]
 *               nearestCity:
 *                 type: string
 *               houseNo:
 *                 type: string
 *               streetName:
 *                 type: string
 *               buildingNo:
 *                 type: string
 *               buildingName:
 *                 type: string
 *               unitNo:
 *                 type: string
 *               floorNo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Residential address updated successfully
 *       400:
 *         description: Validation failed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.put('/update-residential-address/:cusId', auth, authorizeCustomer('params.cusId'), customerEp.updateResidentialAddress);

/**
 * @openapi
 * /api/customer/get-address-book/{customerId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get all saved delivery addresses for a customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: customerId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Address book fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get('/get-address-book/:customerId', auth, authorizeCustomer('params.customerId'), customerEp.getAddressBook);

/**
 * @openapi
 * /api/customer/get-saved-address/{addressId}:
 *   get:
 *     tags:
 *       - Customer
 *     summary: Get a single saved delivery address by ID and building type
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: addressId
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: type
 *         required: true
 *         schema:
 *           type: string
 *           enum: [House, Apartment]
 *     responses:
 *       200:
 *         description: Saved address retrieved successfully
 *       400:
 *         description: Invalid type or address ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Address not found
 */
router.get('/get-saved-address/:addressId', auth, authorizeSavedAddress('params.addressId', 'query.type'), customerEp.getSavedAddress);

/**
 * @openapi
 * /api/customer/add-saved-address:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Add a new saved delivery address for a customer
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - customerId
 *               - saveAs
 *               - billingName
 *               - billingPhone1
 *               - buildingType
 *               - houseNo
 *               - streetName
 *               - nearestCity
 *             properties:
 *               customerId:
 *                 type: integer
 *               saveAs:
 *                 type: string
 *               billingTitle:
 *                 type: string
 *               billingName:
 *                 type: string
 *               billingPhone1:
 *                 type: string
 *               billingPhone2:
 *                 type: string
 *               buildingType:
 *                 type: string
 *                 enum: [House, Apartment]
 *               houseNo:
 *                 type: string
 *               streetName:
 *                 type: string
 *               nearestCity:
 *                 type: string
 *               latitude:
 *                 type: number
 *                 nullable: true
 *               longitude:
 *                 type: number
 *                 nullable: true
 *               buildingNo:
 *                 type: string
 *               buildingName:
 *                 type: string
 *               unitNo:
 *                 type: string
 *               floorNo:
 *                 type: string
 *     responses:
 *       201:
 *         description: Saved address created successfully
 *       400:
 *         description: Validation failed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       409:
 *         description: Duplicate address name or phone
 */
router.post('/add-saved-address', auth, authorizeCustomer('body.customerId'), customerEp.addSavedAddress);

/**
 * @openapi
 * /api/customer/update-saved-address/{addressId}:
 *   put:
 *     tags:
 *       - Customer
 *     summary: Update an existing saved delivery address
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: addressId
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
 *               - saveAs
 *               - billingName
 *               - billingPhone1
 *               - type
 *               - houseNo
 *               - streetName
 *               - nearestCity
 *             properties:
 *               customerId:
 *                 type: integer
 *               saveAs:
 *                 type: string
 *               billingTitle:
 *                 type: string
 *               billingName:
 *                 type: string
 *               billingPhone1:
 *                 type: string
 *               billingPhone2:
 *                 type: string
 *               type:
 *                 type: string
 *                 enum: [House, Apartment]
 *               buildingType:
 *                 type: string
 *                 enum: [House, Apartment]
 *               houseNo:
 *                 type: string
 *               streetName:
 *                 type: string
 *               nearestCity:
 *                 type: string
 *               latitude:
 *                 type: number
 *                 nullable: true
 *               longitude:
 *                 type: number
 *                 nullable: true
 *               buildingNo:
 *                 type: string
 *               buildingName:
 *                 type: string
 *               unitNo:
 *                 type: string
 *               floorNo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Saved address updated successfully
 *       400:
 *         description: Validation failed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Address not found
 *       409:
 *         description: Duplicate address name or phone
 */
router.put('/update-saved-address/:addressId', auth, authorizeSavedAddress('params.addressId'), customerEp.updateSavedAddress);

/**
 * @openapi
 * /api/customer/upload-br:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Upload a wholesale Business Registration (BR) image or PDF to R2 storage
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - base64
 *             properties:
 *               base64:
 *                 type: string
 *               fileName:
 *                 type: string
 *     responses:
 *       200:
 *         description: BR document uploaded successfully and URL returned
 *       400:
 *         description: Missing data or unsupported file type
 *       401:
 *         description: Unauthorized
 */
router.post('/upload-br', auth, customerEp.uploadBrImage);

/**
 * @openapi
 * /api/customer/resubmit-wholesale-br:
 *   post:
 *     tags:
 *       - Customer
 *     summary: Resubmit Business Registration (BR) document URL for wholesale review
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - customerId
 *               - brImg
 *             properties:
 *               customerId:
 *                 type: string
 *               brImg:
 *                 type: string
 *     responses:
 *       200:
 *         description: BR document resubmitted successfully
 *       400:
 *         description: Customer ID and BR Image are required
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.post("/resubmit-wholesale-br", auth, authorizeCustomer('body.customerId'), customerEp.resubmitWholesaleBr);

module.exports = router;
