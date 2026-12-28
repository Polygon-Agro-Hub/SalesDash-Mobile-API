const http = require("http");
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const compression = require("compression");
const path = require("path");
require("dotenv").config();

require("./startup/database");

const setupSwagger = require("./startup/swagger");
const { initSocket } = require("./socket/socket");

const app = express();
const server = http.createServer(app);

const io = initSocket(server);

const BASE_PATH = "/agro-api/salesdash";

const corsOptions = {
  origin: process.env.CLIENT_ORIGIN || "*",
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Requested-With", "Origin"],
};

app.use(compression());
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(bodyParser.json({ limit: "10mb" }));
app.use(bodyParser.urlencoded({ limit: "10mb", extended: true }));

const packageCache = require("./services/package-cache");
packageCache.refreshPackageCache().catch((err) => {
  console.warn("Could not pre-warm package cache:", err.message);
});

const routes = {
  auth: require("./routes/user.routes"),
  customer: require("./routes/customer.routes"),
  complain: require("./routes/complain.routes"),
  packages: require("./routes/package.routes"),
  orders: require("./routes/order.routes"),
  notifications: require("./routes/notification.routes"),
  otp: require("./routes/otp.routes"),
  support: require("./routes/support.routes"),
  health: require("./routes/health.routes"),
};

setupSwagger(app, BASE_PATH);

// Routes
app.use(`${BASE_PATH}/api/auth`, routes.auth);
app.use(`${BASE_PATH}/api/customer`, routes.customer);
app.use(`${BASE_PATH}/api/complain`, routes.complain);
app.use(`${BASE_PATH}/api/packages`, routes.packages);
app.use(`${BASE_PATH}/api/orders`, routes.orders);
app.use(`${BASE_PATH}/api/notifications`, routes.notifications);
app.use(`${BASE_PATH}/api/otp`, routes.otp);
app.use(`${BASE_PATH}/api/support`, routes.support);
app.use(`${BASE_PATH}`, routes.health);
app.use("", routes.health);

/**
 * @openapi
 * /api/time:
 *   get:
 *     tags:
 *       - System
 *     summary: Get current server timestamp for client time verification
 *     security: []
 *     responses:
 *       200:
 *         description: Current epoch milliseconds and ISO timestamp
 */
app.get([`${BASE_PATH}/api/time`, `${BASE_PATH}/time`, "/time"], (req, res) => {
  res.set("Cache-Control", "no-cache, no-store, must-revalidate");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  res.json({
    serverTime: Date.now(),
    iso: new Date().toISOString(),
  });
});

/**
 * @openapi
 * /api/app-version:
 *   get:
 *     tags:
 *       - System
 *     summary: Get mobile app minimum and recommended version policy
 *     security: []
 *     responses:
 *       200:
 *         description: App version JSON configuration returned
 */
app.get(`${BASE_PATH}/api/app-version`, (req, res) => {
  res.set("Cache-Control", "no-cache, no-store, must-revalidate");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  res.set("Content-Type", "application/json");
  res.sendFile(path.join(__dirname, "remote-config", "app-version.json"));
});

// Error Handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).send("Something broke!");
});

// Attach io instance to express app
app.set("io", io);

// Attach io and app to server instance
server.io = io;
server.app = app;

const PORT = process.env.PORT || 3000;
if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`🚀 Main API server running with Socket.IO on port ${PORT} with base path ${BASE_PATH}`);
  });
}

module.exports = server;