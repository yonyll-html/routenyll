const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.FABRIC_CHANNEL = "mychannel";
process.env.FABRIC_CHAINCODE = "routenyll";

const fabric = require("../services/fabric");

let mockBatches = [];
let mockOrganizations = [];
let submitError = null;
let evaluateError = null;
let submittedTransactions = [];
let evaluatedTransactions = [];
let gatewayCloseCount = 0;

function buffer(value) {
    return Buffer.from(JSON.stringify(value));
}

const mockGateway = {
    getNetwork() {
        return {
            getContract() {
                return {
                    async submitTransaction(...args) {
                        submittedTransactions.push(args);
                        if (submitError) throw submitError;

                        const [transaction, ...params] = args;

                        if (transaction === "UpsertOrganization") {
                            const org = JSON.parse(params[0]);
                            const existing = mockOrganizations.find(
                                item => item.id === org.id
                            );

                            const duplicate = mockOrganizations.find(
                                item =>
                                    item.id !== org.id &&
                                    item.name.toLowerCase() === org.name.toLowerCase()
                            );

                            if (duplicate) {
                                throw new Error("Organization already exists");
                            }

                            if (existing) {
                                Object.assign(existing, org);
                            } else {
                                mockOrganizations.push(org);
                            }
                        }

                        if (transaction === "RegisterBatch") {
                            const [batchId, productName, originOrgId, origin] = params;
                            const organization = mockOrganizations.find(
                                item => item.id === originOrgId
                            );

                            if (!organization) {
                                throw new Error("Organization does not exist");
                            }

                            mockBatches.push({
                                batchId,
                                productName,
                                originOrgId,
                                originOrgName: organization.name,
                                origin,
                                currentCustodian: "Org1MSP",
                                currentCustodianOrgId: organization.id,
                                currentCustodianOrgName: organization.name
                            });
                        }

                        if (transaction === "TransferCustody") {
                            const [batchId, newCustodianOrgId] = params;
                            const batch = mockBatches.find(
                                item => item.batchId === batchId
                            );
                            const organization = mockOrganizations.find(
                                item => item.id === newCustodianOrgId
                            );

                            if (batch && organization) {
                                batch.currentCustodianOrgId = organization.id;
                                batch.currentCustodianOrgName = organization.name;
                            }
                        }
                    },

                    async evaluateTransaction(...args) {
                        evaluatedTransactions.push(args);
                        if (evaluateError) throw evaluateError;

                        const [transaction, id] = args;

                        if (transaction === "GetAllBatches") {
                            return buffer(mockBatches);
                        }

                        if (transaction === "ReadBatch") {
                            const batch = mockBatches.find(
                                item => item.batchId === id
                            );
                            if (!batch) throw new Error(`Batch ${id} does not exist`);
                            return buffer(batch);
                        }

                        if (transaction === "ReadOrganization") {
                            const organization = mockOrganizations.find(
                                item => item.id === id
                            );
                            if (!organization) {
                                throw new Error(`Organization ${id} does not exist`);
                            }
                            return buffer(organization);
                        }

                        if (transaction === "GetAllOrganizations") {
                            return buffer(mockOrganizations);
                        }

                        if (transaction === "GetBatchHistory") {
                            return buffer([]);
                        }

                        throw new Error(`Unexpected evaluation: ${transaction}`);
                    }
                };
            }
        };
    },

    close() {
        gatewayCloseCount++;
    }
};

const originalConnect = fabric.connectToFabric;
fabric.connectToFabric = () => mockGateway;

const sessionMiddleware = require("../services/session");
const batchRoutes = require("../routes/batches");
const organizationRoutes = require("../routes/organizations");

const app = express();
app.use(express.json());
app.use("/api", sessionMiddleware);
app.use("/api/batches", batchRoutes);
app.use("/api/organizations", organizationRoutes);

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
    if (server) await new Promise(resolve => server.close(resolve));
    fabric.connectToFabric = originalConnect;
});

test.beforeEach(() => {
    mockBatches = [];
    mockOrganizations = [];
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

async function registerTestOrganization(
    browser,
    name = "Test Manufacturer",
    orgType = "Manufacturer"
) {
    const response = await fetch(`${baseUrl}/api/organizations`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Cookie: browser.cookie
        },
        body: JSON.stringify({
            name,
            country: "United States",
            orgType
        })
    });

    assert.equal(response.status, 201);
    return (await response.json()).organization;
}

function addSessionBatch(browser, batchId, productName = "Test Product") {
    require("../services/activity").recordBatch(
        getSessionId(browser),
        batchId,
        productName,
        "Test Origin",
        "manufacturer-id",
        "Test Manufacturer"
    );
}

test("new browser starts with an empty batch list", async () => {
    const browser = await createBrowser();
    const response = await request(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, { count: 0, batches: [] });
});

test("batch listing is isolated between browser sessions", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    mockBatches = [
        { batchId: "BATCH-A", productName: "Product A" },
        { batchId: "BATCH-B", productName: "Product B" }
    ];

    addSessionBatch(browserA, "BATCH-A", "Product A");
    addSessionBatch(browserB, "BATCH-B", "Product B");

    const responseA = await request(browserA);
    const responseB = await request(browserB);

    assert.deepEqual((await responseA.json()).batches, [mockBatches[0]]);
    assert.deepEqual((await responseB.json()).batches, [mockBatches[1]]);
});

test("batch registration rejects missing manufacturer", async () => {
    const browser = await createBrowser();

    const response = await registerBatch(browser, {
        batchId: "BATCH-INVALID",
        productName: "Test Product",
        origin: "Test Origin"
    });

    assert.equal(response.status, 400);
    assert.equal(submittedTransactions.length, 0);
});

test("batch registration succeeds with a selected Manufacturer organization", async () => {
    const browser = await createBrowser();
    const manufacturer = await registerTestOrganization(browser);

    const response = await registerBatch(browser, {
        batchId: "BATCH-001",
        productName: "Organic Coffee",
        origin: "Colombia",
        originOrgId: manufacturer.id
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.batchId, "BATCH-001");
    assert.equal(body.originOrgName, "Test Manufacturer");
    assert.deepEqual(
        submittedTransactions.find(args => args[0] === "RegisterBatch"),
        ["RegisterBatch", "BATCH-001", "Organic Coffee", manufacturer.id, "Colombia"]
    );

    const activity = require("../services/activity").readActivity(
        getSessionId(browser)
    );
    assert.equal(activity.registeredBatches.length, 1);
    assert.equal(activity.registeredBatches[0].originOrgName, "Test Manufacturer");
});

test("batch registration rejects a non-Manufacturer organization", async () => {
    const browser = await createBrowser();
    const distributor = await registerTestOrganization(
        browser,
        "Test Distributor",
        "Distributor"
    );

    const response = await registerBatch(browser, {
        batchId: "BATCH-INVALID",
        productName: "Product",
        origin: "Country",
        originOrgId: distributor.id
    });

    assert.equal(response.status, 400);
    assert.equal(submittedTransactions.some(args => args[0] === "RegisterBatch"), false);
});

test("batch details cannot be retrieved by another browser session", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    addSessionBatch(browserA, "PRIVATE-BATCH");
    mockBatches = [{
        batchId: "PRIVATE-BATCH",
        productName: "Private Product"
    }];

    const response = await request(browserB, "/PRIVATE-BATCH");
    assert.equal(response.status, 404);
    assert.equal(
        evaluatedTransactions.some(args => args[0] === "ReadBatch"),
        false
    );
});

test("batch details can be retrieved by the registering browser", async () => {
    const browser = await createBrowser();
    addSessionBatch(browser, "BATCH-DETAIL");

    mockBatches = [{
        batchId: "BATCH-DETAIL",
        productName: "Organic Tea",
        currentCustodian: "Org1MSP"
    }];

    const response = await request(browser, "/BATCH-DETAIL");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.batch.batchId, "BATCH-DETAIL");
});

test("transfer rejects a missing receiving organization", async () => {
    const browser = await createBrowser();
    addSessionBatch(browser, "BATCH-001");

    const response = await request(browser, "/BATCH-001/transfers", {
        method: "POST",
        body: JSON.stringify({})
    });

    assert.equal(response.status, 400);
    assert.equal(
        (await response.json()).error,
        "A receiving organization is required."
    );
});

test("transfer rejects a batch absent from the Fabric ledger", async () => {
    const browser = await createBrowser();
    addSessionBatch(browser, "PRIVATE-BATCH");
    const receiver = await registerTestOrganization(
        browser,
        "Test Distributor",
        "Distributor"
    );

    const response = await request(browser, "/PRIVATE-BATCH/transfers", {
        method: "POST",
        body: JSON.stringify({ newCustodianOrgId: receiver.id })
    });

    assert.equal(response.status, 404);
    assert.equal(submittedTransactions.some(args => args[0] === "TransferCustody"), false);
});

test("custody transfer succeeds and records the transfer", async () => {
    const browser = await createBrowser();
    const manufacturer = await registerTestOrganization(browser);
    const distributor = await registerTestOrganization(
        browser,
        "Test Distributor",
        "Distributor"
    );

    mockBatches = [{
        batchId: "BATCH-TRANSFER",
        productName: "Organic Coffee",
        currentCustodianOrgId: manufacturer.id,
        currentCustodianOrgName: manufacturer.name
    }];
    addSessionBatch(browser, "BATCH-TRANSFER");

    const response = await request(browser, "/BATCH-TRANSFER/transfers", {
        method: "POST",
        body: JSON.stringify({
            newCustodianOrgId: distributor.id,
            notes: "Shipment received"
        })
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.previousCustodianOrgName, manufacturer.name);
    assert.equal(body.newCustodianOrgName, distributor.name);
    assert.deepEqual(
        submittedTransactions.find(args => args[0] === "TransferCustody"),
        ["TransferCustody", "BATCH-TRANSFER", distributor.id, "Shipment received"]
    );

    const activity = require("../services/activity").readActivity(
        getSessionId(browser)
    );
    assert.equal(activity.custodyTransfers.length, 1);
    assert.equal(activity.custodyTransfers[0].newCustodianOrgName, distributor.name);
});

test("activity counts are isolated between browser sessions", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    const { recordBatch, recordTransfer } = require("../services/activity");

    recordBatch(getSessionId(browserA), "COUNT-A", "Product A", "Origin", "m1", "Maker");
    recordTransfer(
        getSessionId(browserA),
        "COUNT-A",
        "m1",
        "Maker",
        "d1",
        "Distributor",
        "Transfer"
    );
    recordBatch(getSessionId(browserB), "COUNT-B", "Product B", "Origin", "m2", "Maker 2");

    const responseA = await request(browserA, "/activity-counts");
    const responseB = await request(browserB, "/activity-counts");

    assert.deepEqual(await responseA.json(), {
        registeredBatches: 1,
        custodyTransfers: 1
    });
    assert.deepEqual(await responseB.json(), {
        registeredBatches: 1,
        custodyTransfers: 0
    });
});

test("transfer count is specific to the browser session", async () => {
    const browser = await createBrowser();
    require("../services/activity").recordTransfer(
        getSessionId(browser),
        "COUNT-TRANSFER",
        "m1",
        "Maker",
        "d1",
        "Distributor",
        "Test transfer"
    );

    const response = await request(browser, "/transfer-count");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { count: 1 });
});
