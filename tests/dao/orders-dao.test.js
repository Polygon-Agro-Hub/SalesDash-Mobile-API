const mockMainConn = {
  beginTransaction: jest.fn(),
  commit: jest.fn(),
  rollback: jest.fn(),
  release: jest.fn(),
  query: jest.fn(),
  execute: jest.fn(),
};

const mockInvConn = {
  query: jest.fn(),
  release: jest.fn(),
};

const mockGetConnection = jest.fn();
const mockUploadFileToS3 = jest.fn();
const mockQRCodeToBuffer = jest.fn();
const mockSendOrderConfirmationSMS = jest.fn();
const mockTriggerNotification = jest.fn();

jest.mock("../../startup/database", () => ({
  collectionofficer: {
    promise: () => ({
      getConnection: mockGetConnection,
      query: jest.fn().mockResolvedValue([[]]),
    }),
  },
  plantcare: {
    promise: () => ({
      query: jest.fn().mockResolvedValue([[]]),
    }),
  },
  admin: {
    promise: () => ({
      query: jest.fn().mockResolvedValue([[]]),
    }),
  },
}));

jest.mock("qrcode", () => ({
  toBuffer: mockQRCodeToBuffer,
}));

jest.mock("../../middleware/s3upload", () => mockUploadFileToS3);

jest.mock("../../services/order-sms-helper", () => ({
  sendOrderConfirmationSMSHelper: mockSendOrderConfirmationSMS,
}));

jest.mock("../../services/polygon-notification-service", () => ({
  triggerOrderNotification: mockTriggerNotification,
  createNotification: jest.fn().mockResolvedValue(true),
  buildPaymentReminderContent: jest.fn(() => ({
    title: "Payment Reminder",
    message: "Please pay to confirm your order",
  })),
}));

const ordersDao = require("../../dao/orders-dao");

describe("ordersDao.processOrder recurring single-record insertion", () => {
  let processOrderSeq;
  let invSeq;
  let failSubscriptionInsert;
  let duplicateFirstInvInsert;

  beforeEach(() => {
    jest.clearAllMocks();
    processOrderSeq = 500;
    invSeq = 100;
    failSubscriptionInsert = false;
    duplicateFirstInvInsert = false;

    mockMainConn.beginTransaction.mockResolvedValue();
    mockMainConn.commit.mockResolvedValue();
    mockMainConn.rollback.mockResolvedValue();
    mockMainConn.release.mockImplementation(() => {});
    mockInvConn.release.mockImplementation(() => {});

    // First connection goes to processOrder outer transaction; subsequent calls go to generateInvoiceNumber
    mockGetConnection.mockImplementation(() => {
      if (mockGetConnection.mock.calls.length === 1) {
        return Promise.resolve(mockMainConn);
      }
      return Promise.resolve(mockInvConn);
    });

    mockInvConn.query.mockImplementation((sql) => {
      if (sql.includes("CALL generate_invoice_number")) {
        invSeq += 1;
        return Promise.resolve([{}]);
      }
      if (sql.includes("SELECT @new_inv_no")) {
        return Promise.resolve([[{ inv_no: `INV-2026-${invSeq}` }]]);
      }
      return Promise.resolve([[]]);
    });

    mockQRCodeToBuffer.mockResolvedValue(Buffer.from("fake-qr"));
    mockUploadFileToS3.mockResolvedValue("https://s3.example.com/qr.png");
    mockSendOrderConfirmationSMS.mockResolvedValue({ success: true });

    mockMainConn.query.mockImplementation((sql) => {
      if (sql.includes("FROM marketplaceusers WHERE id = ? FOR UPDATE")) {
        return Promise.resolve([[{ creditLimit: 3500, usedCredit: 0 }]]);
      }
      if (sql.includes("FROM marketplaceusers")) {
        return Promise.resolve([
          [
            {
              id: 42,
              cusId: "CUS-00042",
              title: "Mr",
              firstName: "Nimal",
              lastName: "Perera",
              phoneNumber: "771234567",
              phoneCode: "+94",
              buyerType: "Retail",
              creditLimit: 3500,
              usedCredit: 0,
              latitude: "6.9271",
              longitude: "79.8612",
              buildingType: "House",
              houseNo: "10",
              streetName: "Main St",
              city: "Colombo",
            },
          ],
        ]);
      }
      if (sql.includes("deliveredTotal")) {
        return Promise.resolve([[{ deliveredTotal: 0 }]]);
      }
      if (sql.includes("deliverycharge")) {
        return Promise.resolve([[{ id: 1, charge: 350, companycenterId: 3 }]]);
      }
      if (sql.includes("INSERT INTO orders (")) {
        return Promise.resolve([{ insertId: 9001 }]);
      }
      if (sql.includes("INSERT INTO processorders")) {
        if (duplicateFirstInvInsert) {
          duplicateFirstInvInsert = false;
          const dupErr = new Error("Duplicate entry for key 'invNo'");
          dupErr.code = "ER_DUP_ENTRY";
          return Promise.reject(dupErr);
        }
        processOrderSeq += 1;
        return Promise.resolve([{ insertId: processOrderSeq }]);
      }
      if (sql.includes("INSERT INTO ordersubcriptions")) {
        if (failSubscriptionInsert) {
          return Promise.reject(new Error("ordersubcriptions insert failed"));
        }
        return Promise.resolve([{ insertId: 777 }]);
      }
      if (sql.includes("SELECT id, invNo, sheduleDate FROM processorders")) {
        return Promise.resolve([
          [{ id: 501, invNo: "INV-2026-101", sheduleDate: "2027-01-12" }],
        ]);
      }
      if (sql.includes("SELECT invNo FROM processorders")) {
        return Promise.resolve([[{ invNo: "INV-2026-101" }]]);
      }
      return Promise.resolve([{ affectedRows: 1, insertId: 1 }]);
    });
    mockMainConn.execute.mockImplementation((...args) =>
      mockMainConn.query(...args),
    );
  });

  function buildBaseOrderData(overrides = {}) {
    return {
      userId: 42,
      sheduleType: "Once a Week",
      sheduleDate: "2027-01-12",
      sheduleTime: "08:00 AM - 12:00 PM",
      paymentMethod: "Cash",
      isPackage: 1,
      packageId: 15,
      qty: 2,
      total: 2500,
      fullTotal: 2850,
      discount: 0,
      deliveryCharge: 350,
      buyerType: "Retail",
      validityPeriod: "12 Weeks",
      deliveryAddress: {
        type: "House",
        houseNo: "10",
        streetName: "Main St",
        city: "Colombo",
      },
      additionalItems: [
        {
          productId: 88,
          qty: 1,
          unit: "kg",
          price: 400,
          discount: 0,
          normalPrice: 400,
        },
      ],
      ...overrides,
    };
  }

  it("inserts only 1 processorders row and 1 ordersubcriptions row for a 12-week recurring order", async () => {
    const calculatedOrders = Array.from({ length: 12 }, (_, idx) => {
      const d = new Date(2027, 0, 12 + idx * 7);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return { dateStr: ymd };
    });

    const result = await ordersDao.processOrder(
      buildBaseOrderData({ calculatedOrders }),
      99,
    );

    expect(result.orderId).toBe(9001);
    expect(result.processOrderId).toBe(501);
    expect(result.processOrderIds).toEqual([501]);

    const mainQueries = [
      ...mockMainConn.query.mock.calls,
      ...mockMainConn.execute.mock.calls,
    ];
    const orderInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO orders ("),
    );
    const processOrderInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    const subscriptionInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO ordersubcriptions"),
    );
    const packageInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO orderpackage"),
    );
    const additionalItemInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO orderadditionalitems"),
    );

    expect(orderInserts).toHaveLength(1);
    expect(processOrderInserts).toHaveLength(1);
    expect(subscriptionInserts).toHaveLength(1);
    expect(packageInserts).toHaveLength(1);
    expect(additionalItemInserts).toHaveLength(1);

    // Check orderpackage stores processOrderId and qty
    expect(packageInserts[0][1]).toEqual([501, 15, 2]);

    // Check orderadditionalitems is attached only to the 1st processOrderId
    expect(additionalItemInserts[0][1][0]).toBe(501);

    // Check ordersubcriptions fields
    const subParams = subscriptionInserts[0][1];
    expect(subParams[0]).toBe(9001);
    expect(subParams[1]).toBe(calculatedOrders[11].dateStr);
    expect(JSON.parse(subParams[2])).toEqual(
      calculatedOrders.map((c) => c.dateStr),
    );
    expect(subParams[6]).toBe(12);
    expect(subParams[7]).toBe(11);
    expect(subParams[8]).toBe("Active");

    // Invoice stored proc must run on isolated pool connection, not outer transaction conn
    const mainSpCalls = mainQueries.filter(([sql]) =>
      sql.includes("generate_invoice_number"),
    );
    expect(mainSpCalls).toHaveLength(0);
    expect(mockInvConn.query).toHaveBeenCalledTimes(2);
    expect(mockInvConn.release).toHaveBeenCalledTimes(1);

    // QR generation/upload skipped when unconfirmed recurring first order
    expect(mockUploadFileToS3).not.toHaveBeenCalled();
    expect(mockMainConn.commit).toHaveBeenCalledTimes(1);
    expect(mockMainConn.rollback).not.toHaveBeenCalled();
  });

  it("sorts and deduplicates schedule dates safely without UTC off-by-one shifts", async () => {
    const calculatedOrders = [
      { dateStr: "2027-02-02" },
      { dateStr: "2027-01-19T18:30:00.000Z" },
      { dateStr: "2027-01-19" },
      { dateStr: "2027-01-26" },
    ];

    await ordersDao.processOrder(
      buildBaseOrderData({
        sheduleType: "Twice a Week",
        calculatedOrders,
      }),
      99,
    );

    const subInsert = mockMainConn.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO ordersubcriptions"),
    );
    expect(subInsert).toBeDefined();
    expect(subInsert[1][1]).toBe("2027-02-02");
    expect(JSON.parse(subInsert[1][2])).toEqual([
      "2027-01-19",
      "2027-01-26",
      "2027-02-02",
    ]);
    expect(subInsert[1][6]).toBe(3);
    expect(subInsert[1][7]).toBe(2);

    const processOrderInsert = mockMainConn.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    const insertedDate = processOrderInsert[1][10];
    expect(insertedDate.getFullYear()).toBe(2027);
    expect(insertedDate.getMonth()).toBe(0);
    expect(insertedDate.getDate()).toBe(19);
  });

  it("retries invoice generation if processorders insert hits ER_DUP_ENTRY on invNo", async () => {
    duplicateFirstInvInsert = true;

    const result = await ordersDao.processOrder(
      buildBaseOrderData({
        calculatedOrders: [{ dateStr: "2027-01-12" }, { dateStr: "2027-01-19" }],
      }),
      99,
    );

    expect(result.processOrderId).toBe(501);
    const processOrderInserts = mockMainConn.query.mock.calls.filter(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    expect(processOrderInserts).toHaveLength(2);
    expect(processOrderInserts[0][1][1]).toBe("INV-2026-101");
    expect(processOrderInserts[1][1][1]).toBe("INV-2026-102");
    expect(mockMainConn.commit).toHaveBeenCalledTimes(1);
  });

  function getColomboEpsdYmd({ isPackage = 1, isWholesale = false } = {}) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      hour12: false,
    }).formatToParts(new Date());
    const getPart = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
    const hour = getPart("hour");
    const isAfterCutoff = hour >= 18;
    const isAlacarte = !isWholesale && Number(isPackage) !== 1;
    const offset = isAlacarte || isWholesale ? (isAfterCutoff ? 3 : 2) : (isAfterCutoff ? 4 : 3);
    const d = new Date(getPart("year"), getPart("month") - 1, getPart("day") + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  it("generates QR code for One Time Cash order when scheduled date is EPSD", async () => {
    const epsdDate = getColomboEpsdYmd({ isPackage: 1, isWholesale: false });

    const result = await ordersDao.processOrder(
      buildBaseOrderData({
        sheduleType: "One Time",
        sheduleDate: epsdDate,
        paymentMethod: "Cash",
        calculatedOrders: undefined,
      }),
      99,
    );

    expect(result.processOrderIds).toEqual([501]);

    const mainQueries = [
      ...mockMainConn.query.mock.calls,
      ...mockMainConn.execute.mock.calls,
    ];
    const processOrderInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    const subscriptionInserts = mainQueries.filter(([sql]) =>
      sql.includes("INSERT INTO ordersubcriptions"),
    );

    expect(processOrderInserts).toHaveLength(1);
    expect(processOrderInserts[0][1][9]).toBe("https://s3.example.com/qr.png");
    expect(subscriptionInserts).toHaveLength(0);
    expect(mockUploadFileToS3).toHaveBeenCalledTimes(1);
    expect(mockMainConn.commit).toHaveBeenCalledTimes(1);
  });

  it("skips QR code for One Time Cash order when scheduled date is after EPSD", async () => {
    await ordersDao.processOrder(
      buildBaseOrderData({
        sheduleType: "One Time",
        sheduleDate: "2027-02-15",
        paymentMethod: "Cash",
        calculatedOrders: undefined,
      }),
      99,
    );

    const processOrderInserts = mockMainConn.query.mock.calls.filter(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    expect(processOrderInserts).toHaveLength(1);
    expect(processOrderInserts[0][1][9]).toBeNull();
    expect(mockUploadFileToS3).not.toHaveBeenCalled();
  });

  it("skips QR code for One Time Card order even when scheduled date is EPSD", async () => {
    const epsdDate = getColomboEpsdYmd({ isPackage: 1, isWholesale: false });

    await ordersDao.processOrder(
      buildBaseOrderData({
        sheduleType: "One Time",
        sheduleDate: epsdDate,
        paymentMethod: "Card",
        calculatedOrders: undefined,
      }),
      99,
    );

    const processOrderInserts = mockMainConn.query.mock.calls.filter(([sql]) =>
      sql.includes("INSERT INTO processorders"),
    );
    expect(processOrderInserts).toHaveLength(1);
    expect(processOrderInserts[0][1][9]).toBeNull();
    expect(mockUploadFileToS3).not.toHaveBeenCalled();
  });

  it("rolls back the transaction when ordersubcriptions insertion fails", async () => {
    failSubscriptionInsert = true;

    await expect(
      ordersDao.processOrder(
        buildBaseOrderData({
          calculatedOrders: [
            { dateStr: "2027-01-12" },
            { dateStr: "2027-01-19" },
          ],
        }),
        99,
      ),
    ).rejects.toThrow("Order processing failed: ordersubcriptions insert failed");

    expect(mockMainConn.rollback).toHaveBeenCalledTimes(1);
    expect(mockMainConn.commit).not.toHaveBeenCalled();
    expect(mockMainConn.release).toHaveBeenCalledTimes(1);
  });
});

describe("ordersDao.getOrderById add-on packages", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMainConn.release.mockImplementation(() => {});
    mockGetConnection.mockResolvedValueOnce(mockMainConn);
  });

  it("returns main packageInfo and addOnPackages with prices and details", async () => {
    mockMainConn.execute.mockImplementation((sql) => {
      if (sql.includes("FROM orders o")) {
        return Promise.resolve([
          [
            {
              orderId: 9001,
              userId: 42,
              sheduleType: "One Time",
              sheduleDate: "2027-01-12",
              validityPeriod: null,
              selectedDays: null,
              orderTitle: "Mr",
              orderFullName: "Nimal Perera",
              orderPhoneCode1: "+94",
              orderPhone1: "771234567",
              orderPhoneCode2: "",
              orderPhone2: "",
              sheduleTime: "08:00 AM - 12:00 PM",
              createdAt: "2026-12-31T08:00:00Z",
              total: "3350.00",
              discount: "0.00",
              deliveryCharge: "350.00",
              fullTotal: "3350.00",
              isPackage: 1,
              delivaryMethod: "Delivery",
              title: "Mr",
              firstName: "Nimal",
              lastName: "Perera",
              phoneNumber: "771234567",
              buyerType: "Retail",
              processId: 501,
              invoiceNumber: "INV-2026-101",
              status: "Ordered",
              reportStatus: null,
              paymentMethod: "Cash",
              creditPaid: "0.00",
              moneyPaid: "0.00",
              isPaid: 0,
              processSheduleDate: "2027-01-12",
              productId: null,
              qty: null,
              unit: null,
              price: null,
              itemDiscount: null,
              orderPackageId: 10,
              packageId: 15,
              packageQty: 1,
              packageDisplayName: "Family Veg Box",
              packagePrice: "2000.00",
              packagePackingFee: "100.00",
              packageServiceFee: "100.00",
              packageFee: "2200.00",
              packageStatus: "Enabled",
            },
            {
              orderId: 9001,
              userId: 42,
              sheduleType: "One Time",
              sheduleDate: "2027-01-12",
              validityPeriod: null,
              selectedDays: null,
              orderTitle: "Mr",
              orderFullName: "Nimal Perera",
              orderPhoneCode1: "+94",
              orderPhone1: "771234567",
              orderPhoneCode2: "",
              orderPhone2: "",
              sheduleTime: "08:00 AM - 12:00 PM",
              createdAt: "2026-12-31T08:00:00Z",
              total: "3350.00",
              discount: "0.00",
              deliveryCharge: "350.00",
              fullTotal: "3350.00",
              isPackage: 1,
              delivaryMethod: "Delivery",
              title: "Mr",
              firstName: "Nimal",
              lastName: "Perera",
              phoneNumber: "771234567",
              buyerType: "Retail",
              processId: 501,
              invoiceNumber: "INV-2026-101",
              status: "Ordered",
              reportStatus: null,
              paymentMethod: "Cash",
              creditPaid: "0.00",
              moneyPaid: "0.00",
              isPaid: 0,
              processSheduleDate: "2027-01-12",
              productId: null,
              qty: null,
              unit: null,
              price: null,
              itemDiscount: null,
              orderPackageId: 11,
              packageId: 22,
              packageQty: 1,
              packageDisplayName: "Fruit Add-on",
              packagePrice: "700.00",
              packagePackingFee: "50.00",
              packageServiceFee: "50.00",
              packageFee: "800.00",
              packageStatus: "Enabled",
            },
          ],
        ]);
      }
      if (sql.includes("FROM orderhouse")) {
        return Promise.resolve([
          [{ houseNo: "10", streetName: "Main St", city: "Colombo" }],
        ]);
      }
      if (sql.includes("FROM packagedetails")) {
        return Promise.resolve([
          [
            {
              id: 1,
              packageId: 15,
              productTypeId: 3,
              qty: 5,
              productTypeName: "Vegetables",
            },
            {
              id: 2,
              packageId: 22,
              productTypeId: 4,
              qty: 2,
              productTypeName: "Fruits",
            },
          ],
        ]);
      }
      return Promise.resolve([[]]);
    });

    const result = await ordersDao.getOrderById(501);

    expect(result.packageInfo).toEqual({
      packageId: 15,
      displayName: "Family Veg Box",
      packageFee: "2200.00",
      qty: 1,
      status: "Enabled",
      packageDetails: [
        {
          id: 1,
          packageId: 15,
          productTypeId: 3,
          productTypeName: "Vegetables",
          qty: 5,
        },
      ],
    });
    expect(result.addOnPackages).toEqual([
      {
        packageId: 22,
        displayName: "Fruit Add-on",
        packageFee: "800.00",
        qty: 1,
        status: "Enabled",
        packageDetails: [
          {
            id: 2,
            packageId: 22,
            productTypeId: 4,
            productTypeName: "Fruits",
            qty: 2,
          },
        ],
      },
    ]);
  });
});
