const express = require('express');
const router = express.Router();
const notificationEp = require('../end-point/notification-ep');
const auth = require('../middleware/auth.middleware');
const { authorizeNotification, authorizeOrder } = require('../middleware/ownership.middleware');

/**
 * @openapi
 * /api/notifications:
 *   get:
 *     tags:
 *       - Notifications
 *     summary: Get all notifications and unread count for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notifications fetched successfully
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Failed to fetch notifications
 */
router.get('/', auth, notificationEp.getNotifications);

/**
 * @openapi
 * /api/notifications/mark-read/{id}:
 *   patch:
 *     tags:
 *       - Notifications
 *     summary: Mark a notification as read
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Notification record ID
 *     responses:
 *       200:
 *         description: Notification marked as read
 *       400:
 *         description: Invalid notification ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Notification not found
 */
router.patch('/mark-read/:id', auth, authorizeNotification('params.id'), notificationEp.markAsReadByOrderId);

/**
 * @openapi
 * /api/notifications/{id}:
 *   delete:
 *     tags:
 *       - Notifications
 *     summary: Delete a notification by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Notification record ID
 *     responses:
 *       200:
 *         description: Notification deleted successfully
 *       400:
 *         description: Invalid notification ID
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Notification not found
 */
router.delete('/:id', auth, authorizeNotification('params.id'), notificationEp.deleteByOrderId);

/**
 * @openapi
 * /api/notifications/register-push-token:
 *   post:
 *     tags:
 *       - Notifications
 *     summary: Register a device push token for the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pushToken
 *             properties:
 *               pushToken:
 *                 type: string
 *               platform:
 *                 type: string
 *                 example: android
 *               deviceType:
 *                 type: string
 *                 example: android
 *     responses:
 *       200:
 *         description: Push token registered successfully
 *       400:
 *         description: Push token is required
 *       401:
 *         description: Unauthorized
 */
router.post('/register-push-token', auth, notificationEp.registerPushToken);

/**
 * @openapi
 * /api/notifications/save-push-token:
 *   post:
 *     tags:
 *       - Notifications
 *     summary: Save a device push token for the authenticated sales agent (alias)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pushToken
 *             properties:
 *               pushToken:
 *                 type: string
 *               platform:
 *                 type: string
 *               deviceType:
 *                 type: string
 *     responses:
 *       200:
 *         description: Push token saved successfully
 *       400:
 *         description: Push token is required
 *       401:
 *         description: Unauthorized
 */
router.post('/save-push-token', auth, notificationEp.registerPushToken);

/**
 * @openapi
 * /api/notifications/send:
 *   post:
 *     tags:
 *       - Notifications
 *     summary: Create a notification and dispatch push/Socket.IO alert to the sales agent
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderId
 *               - title
 *             properties:
 *               orderId:
 *                 type: integer
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *     responses:
 *       200:
 *         description: Notification created and dispatched
 *       400:
 *         description: orderId and title are required
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.post('/send', auth, authorizeOrder('body.orderId'), notificationEp.sendNotification);

/**
 * @openapi
 * /api/notifications/trigger:
 *   post:
 *     tags:
 *       - Notifications
 *     summary: Inter-service webhook to trigger real-time Socket.IO and push notifications
 *     security:
 *       - serviceTokenAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               orderId:
 *                 type: integer
 *               salesAgentId:
 *                 type: integer
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *               eventType:
 *                 type: string
 *               skipDbInsert:
 *                 type: boolean
 *               data:
 *                 type: object
 *     responses:
 *       200:
 *         description: Notification triggered or skipped
 *       401:
 *         description: Unauthorized service token
 */
router.post('/trigger', notificationEp.triggerNotification);

module.exports = router;
