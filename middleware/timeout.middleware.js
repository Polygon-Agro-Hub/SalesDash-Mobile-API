module.exports = (ms = 120000) => (req, res, next) => {
  req.setTimeout(ms);

  res.setTimeout(ms, () => {
    if (!res.headersSent) {
      res.status(503).json({
        success: false,
        message: "Request timed out",
        error: "The server took too long to respond. Please try again.",
      });
    }
  });

  next();
};