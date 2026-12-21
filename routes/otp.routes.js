const express = require("express");
const router = express.Router();
const otpEp = require("../end-point/otp-ep");
const auth = require("../middleware/auth.middleware");

/**
 * @openapi
 * /api/otp/send:
 *   post:
 *     tags:
 *       - OTP
 *     summary: Send OTP SMS to a customer phone number
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               destination:
 *                 type: string
 *                 example: "94771234567"
 *               phoneNumber:
 *                 type: string
 *                 example: "94771234567"
 *               source:
 *                 type: string
 *                 example: "Polygon"
 *               message:
 *                 type: string
 *                 example: "Your OTP code is {{code}}"
 *               content:
 *                 type: object
 *                 properties:
 *                   sms:
 *                     type: string
 *                     example: "Your OTP code is {{code}}"
 *     responses:
 *       200:
 *         description: OTP sent successfully (includes referenceId)
 *       400:
 *         description: Failed to send OTP
 *       401:
 *         description: Unauthorized
 */
router.post("/send", auth, otpEp.sendOTP);

/**
 * @openapi
 * /api/otp/verify:
 *   post:
 *     tags:
 *       - OTP
 *     summary: Verify an OTP code against a ShoutOUT referenceId
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *               - referenceId
 *             properties:
 *               code:
 *                 type: string
 *                 example: "12345"
 *               referenceId:
 *                 type: string
 *                 example: "ref-abc-123"
 *     responses:
 *       200:
 *         description: OTP verification result returned (statusCode 1000 when valid)
 *       400:
 *         description: Invalid OTP request or verification failure
 *       401:
 *         description: Unauthorized
 */
router.post("/verify", auth, otpEp.verifyOTP);

module.exports = router;
