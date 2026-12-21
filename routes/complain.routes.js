const express = require('express');
const router = express.Router();
const complainEp = require('../end-point/complain-ep');
const auth = require('../middleware/auth.middleware');
const checkProfanity = require('../middleware/profanity.middleware');

/**
 * @openapi
 * /api/complain/add-complain:
 *   post:
 *     tags:
 *       - Complain
 *     summary: Submit a sales agent complaint
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - language
 *               - complain
 *               - category
 *             properties:
 *               language:
 *                 type: string
 *                 example: English
 *               complain:
 *                 type: string
 *                 example: Package items arrived damaged
 *               category:
 *                 type: integer
 *                 example: 2
 *     responses:
 *       201:
 *         description: Complain created successfully
 *       400:
 *         description: Validation failed or profanity detected
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
router.post('/add-complain', auth, checkProfanity(['complain']), complainEp.createComplain);

/**
 * @openapi
 * /api/complain/get-complains:
 *   get:
 *     tags:
 *       - Complain
 *     summary: Get complaints submitted by the authenticated sales agent
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of complaints retrieved successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No complaints found
 *       500:
 *         description: Failed to fetch complaints
 */
router.get('/get-complains', auth, complainEp.getComplains);

/**
 * @openapi
 * /api/complain/get-complain/category/{appName}:
 *   get:
 *     tags:
 *       - Complain
 *     summary: Get complain categories by application name
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: appName
 *         required: true
 *         schema:
 *           type: string
 *         example: SalesDash
 *     responses:
 *       200:
 *         description: Categories retrieved successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No categories found
 *       500:
 *         description: Failed to fetch categories
 */
router.get('/get-complain/category/:appName', auth, complainEp.getComplainCategory);

module.exports = router;
