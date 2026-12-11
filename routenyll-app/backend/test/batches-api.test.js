const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.FABRIC_CHANNEL = "mychannel";
process.env.FABRIC_CHAINCODE = "routenyll";

const fabric = require("../services/fabric");

let mockBatches = [];
let mockBatch = null;
let submitError = null;
let evaluateError = null;
let submittedTransactions = [];
let evaluatedTransactions = [];
let gatewayCloseCount = 0;

const mockGateway = {
    getNetwork() {
        return {
            getContract() {
                return {
                    async submitTransaction(...args) {
                        submittedTransactions.push(args);

                        if (submitError) throw submitError;

                        if (args[0] === "RegisterBatch") {
                            mockBatches.push({
                                batchId: args[1],
                                productName: args[2],
                                origin: args[3],
                                currentCustodian: "Org1MSP"
                            });
                        }

                        if (args[0] === "TransferCustody") {
                            const batch = mockBatches.find(
                                item => item.batchId === args[1]
                            );

                            if (batch) {
                                batch.currentCustodian = args[2];
                            }
                        }
                    },

                    async evaluateTransaction(...args) {
                        evaluatedTransactions.push(args);

                        if (evaluateError) throw evaluateError;

                        if (args[0] === "GetAllBatches") {
                            return Buffer.from(JSON.stringify(mockBatches));
                        }

                        if (args[0] === "ReadBatch") {
                            const batch = mockBatch || mockBatches.find(
                                item => item.batchId === args[1]
                            );

                            if (!batch) {
                                throw new Error(`Batch ${args[1]} does not exist`);
                            }

                            return Buffer.from(JSON.stringify(batch));
                        }

                        throw new Error("Unexpected evaluation");
                    }
                };
            }
        };
    },

    close() {
        gatewayCloseCount++;
    }
};

// Replace Fabric connection before loading the route.
const originalConnect = fabric.connectToFabric;

fabric.connectToFabric = () => mockGateway;

const sessionMiddleware = require("../services/session");
const batchRoutes = require("../routes/batches");

const app = express();

app.use(express.json());
app.use("/api", sessionMiddleware);
app.use("/api/batches", batchRoutes);

let server;
let baseUrl;

test.before(async () => {
    await new Promise((resolve, reject) => {
        server = app.listen(0, "127.0.0.1", error => {
            if (error) reject(error);
            else resolve();
        });
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    if (server) {
        await new Promise(resolve => server.close(resolve));
    }

    fabric.connectToFabric = originalConnect;
});

test.beforeEach(() => {
    mockBatches = [];
    mockBatch = null;
    submitError = null;
    evaluateError = null;
    submittedTransactions = [];
    evaluatedTransactions = [];
    gatewayCloseCount = 0;
});

async function createBrowser() {
    const response = await fetch(`${baseUrl}/api/batches`);

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie, "Expected browser session cookie");

    return { cookie: cookie.split(";")[0] };
}

function getSessionId(browser) {
    return browser.cookie.split("=")[1].split(".")[0];
}

async function request(browser, route = "", options = {}) {
    return fetch(`${baseUrl}/api/batches${route}`, {
        ...options,
        headers: {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            Cookie: browser.cookie,
            ...options.headers
        }
    });
}

async function registerBatch(browser, body) {
    return request(browser, "", {
        method: "POST",
        body: JSON.stringify(body)
    });
}

function addSessionBatch(browser, batchId, productName = "Test Product") {
    const { recordBatch } = require("../services/activity");

    recordBatch(
        getSessionId(browser),
        batchId,
        productName,
        "Test Origin"
    );
}

test("new browser receives all batches from the ledger", async () => {
    const browser = await createBrowser();
    const response = await request(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, []);
    assert.equal(evaluatedTransactions.length, 2);
    assert.ok(evaluatedTransactions.every(
        transaction => transaction[0] === "GetAllBatches"
    ));
});

test("batch listing returns the same ledger batches to every browser", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    mockBatches = [
        { batchId: "BATCH-A", productName: "Product A" },
        { batchId: "BATCH-B", productName: "Product B" }
    ];

    const responseA = await request(browserA);
    const responseB = await request(browserB);

    assert.deepEqual(await responseA.json(), mockBatches);
    assert.deepEqual(await responseB.json(), mockBatches);
});

test("batch registration rejects missing required fields", async () => {
    const browser = await createBrowser();

    const response = await registerBatch(browser, {
        batchId: "BATCH-INVALID"
    });

    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(
        body.error,
        "Batch ID, product name, and origin are required."
    );

    assert.equal(submittedTransactions.length, 0);
});

test("batch registration succeeds and records the transaction", async () => {
    const browser = await createBrowser();

    const response = await registerBatch(browser, {
        batchId: "BATCH-001",
        productName: "Organic Coffee",
        origin: "Colombia"
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.batchId, "BATCH-001");
    assert.deepEqual(submittedTransactions[0], [
        "RegisterBatch",
        "BATCH-001",
        "Organic Coffee",
        "Colombia"
    ]);

    assert.equal(gatewayCloseCount, 2);

    const activity = require("../services/activity").readActivity(
        getSessionId(browser)
    );

    assert.equal(activity.registeredBatches.length, 1);
});

test("batch details can be retrieved by another browser session", async () => {
    await createBrowser();
    const browserB = await createBrowser();

    mockBatches = [{
        batchId: "PRIVATE-BATCH",
        productName: "Shared Ledger Product",
        currentCustodian: "Org1MSP"
    }];

    const response = await request(browserB, "/PRIVATE-BATCH");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.batchId, "PRIVATE-BATCH");
    assert.equal(body.productName, "Shared Ledger Product");
    assert.equal(evaluatedTransactions.at(-1)[0], "ReadBatch");
});

test("batch details can be retrieved by the registering browser", async () => {
    const browser = await createBrowser();

    addSessionBatch(browser, "BATCH-DETAIL");

    mockBatch = {
        batchId: "BATCH-DETAIL",
        productName: "Organic Tea",
        currentCustodian: "Org1MSP"
    };

    const response = await request(browser, "/BATCH-DETAIL");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.batchId, "BATCH-DETAIL");
    assert.equal(body.currentCustodian, "Org1MSP");
    assert.equal(gatewayCloseCount, 2);
});

test("transfer rejects a missing custodian", async () => {
    const browser = await createBrowser();

    const response = await request(browser, "/BATCH-001/transfers", {
        method: "POST",
        body: JSON.stringify({})
    });

    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error, "A new custodian is required.");
    assert.equal(submittedTransactions.length, 0);
});

test("transfer rejects a batch absent from the Fabric ledger", async () => {
    const browser = await createBrowser();

    const response = await request(browser, "/PRIVATE-BATCH/transfers", {
        method: "POST",
        body: JSON.stringify({ newCustodian: "Org2MSP" })
    });

    assert.equal(response.status, 404);
    assert.equal(submittedTransactions.length, 0);
});

test("custody transfer succeeds and records the transfer", async () => {
    const browser = await createBrowser();

    addSessionBatch(browser, "BATCH-TRANSFER");

    mockBatches = [{
        batchId: "BATCH-TRANSFER",
        productName: "Organic Coffee",
        currentCustodian: "Org1MSP"
    }];

    const response = await request(browser, "/BATCH-TRANSFER/transfers", {
        method: "POST",
        body: JSON.stringify({
            newCustodian: "Org2MSP",
            notes: "Shipment received"
        })
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.previousCustodian, "Org1MSP");
    assert.equal(body.newCustodian, "Org2MSP");

    assert.deepEqual(submittedTransactions[0], [
        "TransferCustody",
        "BATCH-TRANSFER",
        "Org2MSP",
        "Shipment received"
    ]);

    const activity = require("../services/activity").readActivity(
        getSessionId(browser)
    );

    assert.equal(activity.custodyTransfers.length, 1);
    assert.equal(activity.custodyTransfers[0].newCustodian, "Org2MSP");
    assert.equal(gatewayCloseCount, 2);
});

test("activity counts are isolated between browser sessions", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    const { recordBatch, recordTransfer } = require("../services/activity");

    recordBatch(getSessionId(browserA), "COUNT-A", "Product A", "Origin");
    recordTransfer(
        getSessionId(browserA),
        "COUNT-A",
        "Org1MSP",
        "Org2MSP",
        "Transfer"
    );

    recordBatch(getSessionId(browserB), "COUNT-B", "Product B", "Origin");

    const responseA = await request(browserA, "/activity-counts");
    const responseB = await request(browserB, "/activity-counts");

    assert.deepEqual(await responseA.json(), {
        totalBatches: 1,
        custodyTransfers: 1
    });

    assert.deepEqual(await responseB.json(), {
        totalBatches: 1,
        custodyTransfers: 0
    });
});

test("transfer count is specific to the browser session", async () => {
    const browser = await createBrowser();

    const { recordTransfer } = require("../services/activity");

    recordTransfer(
        getSessionId(browser),
        "COUNT-TRANSFER",
        "Org1MSP",
        "Org2MSP",
        "Test transfer"
    );

    const response = await request(browser, "/transfer-count");

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        transferCount: 1
    });
});
