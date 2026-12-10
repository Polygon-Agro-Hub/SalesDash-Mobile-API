const mockPromiseQuery = jest.fn();
const mockCallbackQuery = jest.fn();

jest.mock("../../startup/database", () => ({
  collectionofficer: {
    promise: () => ({ query: mockPromiseQuery }),
    query: mockCallbackQuery,
  },
}));

jest.mock("bcryptjs", () => ({
  hash: jest.fn().mockResolvedValue("hashed-password"),
}));

jest.mock("../../services/sms-service", () => ({
  sendSMS: jest.fn().mockResolvedValue({ success: true }),
}));

const customerDAO = require("../../dao/customer-dao");
const {
  WHOLESALE_CUSTOMER_CREDIT_LIMIT,
  RETAIL_CUSTOMER_CREDIT_LIMIT,
} = require("../../constants/customer-credit-limits");

describe("customerDAO.addCustomer creditLimit assignment", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPromiseQuery.mockImplementation((sql) => {
      if (sql.includes("SELECT cusId")) {
        return Promise.resolve([[{ cusId: "CUS-00001" }]]);
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    });
    mockCallbackQuery.mockImplementation((sql, params, cb) => {
      cb(null, { insertId: 101 });
    });
  });

  it("defines separate constants for Wholesale (0) and Retail (3500) credit limits", () => {
    expect(WHOLESALE_CUSTOMER_CREDIT_LIMIT).toBe(0);
    expect(RETAIL_CUSTOMER_CREDIT_LIMIT).toBe(3500);
  });

  it("sets creditLimit to WHOLESALE_CUSTOMER_CREDIT_LIMIT when buyerType is Wholesale", async () => {
    const result = await customerDAO.addCustomer(
      {
        title: "Mr",
        firstName: "Nimal",
        lastName: "Perera",
        phoneNumber: "+94771234567",
        email: "nimal@example.com",
        docType: "NIC",
        nic: "199012345678",
        buyerType: "Wholesale",
        companyName: "Perera Traders",
        companyPhone: "+94112345678",
        city: "Colombo",
        buildingType: "House",
        houseNo: "12A",
        streetName: "Main Street",
      },
      10,
    );

    expect(result).toEqual({
      success: true,
      customerId: "CUS-00002",
      id: 101,
    });

    expect(mockCallbackQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockCallbackQuery.mock.calls[0];
    expect(sql).toContain("INSERT INTO marketplaceusers");
    expect(sql).toContain("creditLimit");
    expect(params[9]).toBe("Wholesale");
    expect(params[17]).toBe(WHOLESALE_CUSTOMER_CREDIT_LIMIT);
  });

  it("sets creditLimit to RETAIL_CUSTOMER_CREDIT_LIMIT when buyerType is Retail", async () => {
    const result = await customerDAO.addCustomer(
      {
        title: "Ms",
        firstName: "Kamala",
        lastName: "Silva",
        phoneNumber: "+94777654321",
        email: "kamala@example.com",
        docType: "NIC",
        nic: "199512345678",
        buyerType: "Retail",
        city: "Kandy",
        buildingType: "House",
        houseNo: "45",
        streetName: "Lake Road",
      },
      12,
    );

    expect(result).toEqual({
      success: true,
      customerId: "CUS-00002",
      id: 101,
    });

    expect(mockCallbackQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockCallbackQuery.mock.calls[0];
    expect(sql).toContain("INSERT INTO marketplaceusers");
    expect(sql).toContain("creditLimit");
    expect(params[9]).toBe("Retail");
    expect(params[17]).toBe(RETAIL_CUSTOMER_CREDIT_LIMIT);
  });

  it("defaults to RETAIL_CUSTOMER_CREDIT_LIMIT when buyerType is omitted", async () => {
    await customerDAO.addCustomer(
      {
        title: "Mr",
        firstName: "Sunil",
        lastName: "Fernando",
        phoneNumber: "+94711112222",
        email: "sunil@example.com",
        docType: "NIC",
        nic: "198812345678",
        city: "Galle",
        buildingType: "House",
        houseNo: "7",
        streetName: "Fort Street",
      },
      15,
    );

    const [, params] = mockCallbackQuery.mock.calls[0];
    expect(params[9]).toBe("Retail");
    expect(params[17]).toBe(RETAIL_CUSTOMER_CREDIT_LIMIT);
  });
});
