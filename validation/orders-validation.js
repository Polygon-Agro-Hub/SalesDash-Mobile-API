const Joi = require("joi");

// Item Validation Schema
exports.itemSchema = Joi.object({
  productId: Joi.number().integer().positive().required(),
  qty: Joi.number().positive().required(),
  unit: Joi.string().trim().required(),
  price: Joi.number().min(0).required(),
  discount: Joi.number().min(0).default(0),
});

// Order Validation Schema
exports.orderValidationSchema = Joi.object({
  orderData: Joi.object({
    userId: Joi.number().required(),
    isPackage: Joi.number().valid(0, 1).required(),
    total: Joi.number().required(),
    fullTotal: Joi.number().required(),
    discount: Joi.number().required(),
    deliveryCharge: Joi.number().required(),
    sheduleType: Joi.string()
      .valid("One Time", "Once a Week", "Twice a Week")
      .optional(),
    scheduleType: Joi.string()
      .valid("One Time", "Once a Week", "Twice a Week")
      .optional(),
    sheduleDate: Joi.string().allow(null, "").optional(),
    validityPeriod: Joi.alternatives()
      .try(Joi.number().integer(), Joi.string(), Joi.allow(null))
      .optional(),
    validityWeeks: Joi.alternatives()
      .try(Joi.number().integer(), Joi.string(), Joi.allow(null))
      .optional(),
    selectedDays: Joi.alternatives()
      .try(Joi.array().items(Joi.string()), Joi.string(), Joi.allow(null))
      .optional(),
    recurringDays: Joi.alternatives()
      .try(Joi.array().items(Joi.string()), Joi.string(), Joi.allow(null))
      .optional(),
    calculatedOrders: Joi.array().optional(),
    sheduleTime: Joi.string().required(),
    paymentMethod: Joi.string().required(),
    isPaid: Joi.number().valid(0, 1).optional(),
    status: Joi.string().optional(),
    transactionId: Joi.alternatives()
      .try(Joi.string(), Joi.number(), Joi.allow(null))
      .optional(),

    // Package ID - only allowed when isPackage = 1
    packageId: Joi.when("isPackage", {
      is: 1,
      then: Joi.number().required(),
      otherwise: Joi.forbidden(),
    }),

    addOnPackages: Joi.array()
      .items(
        Joi.alternatives().try(
          Joi.number().integer().positive(),
          Joi.object({
            packageId: Joi.number().integer().positive().optional(),
            id: Joi.number().integer().positive().optional(),
            displayName: Joi.string().allow(null, "").optional(),
            packageFee: Joi.number().min(0).optional(),
            qty: Joi.number().integer().positive().optional(),
          }).unknown(true),
        ),
      )
      .optional(),

    items: Joi.array().items(exports.itemSchema).optional(),
    isFinalizeImdt: Joi.number().valid(0, 1).optional(),
    isConfirmed: Joi.number().valid(0, 1).optional(),
    isPaySMS: Joi.number().valid(0, 1).optional(),
    deliveryAddress: Joi.object().allow(null).optional(),
    buyerType: Joi.string().allow(null, "").optional(),
    isWholesale: Joi.number().valid(0, 1).optional(),
  }).required(),
});
