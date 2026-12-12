/**
 * Default initial credit limits assigned when creating a customer in `marketplaceusers`.
 * Update these constants independently to change the initial credit limit per buyer type.
 */
const WHOLESALE_CUSTOMER_CREDIT_LIMIT = 0;
const RETAIL_CUSTOMER_CREDIT_LIMIT = 3500;

module.exports = {
  WHOLESALE_CUSTOMER_CREDIT_LIMIT,
  RETAIL_CUSTOMER_CREDIT_LIMIT,
};
