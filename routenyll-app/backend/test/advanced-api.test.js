const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const advancedRoutes = require("../routes/advanced");
const {
    setAdvancedMode,
    recordBatch
} = require("../services/activity");

const app = express();
app.use(express.json());
app.use("/api", sessionMiddleware);
app.use("/api/advanced", advancedRoutes);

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
});

async function createBrowser() {
    const response = await fetch(`${baseUrl}/api/advanced`);
    const cookie = response.headers.get("set-cookie");
    assert.ok(cookie);

    return {
        cookie: cookie.split(";")[0],
        sessionId: cookie.split("=")[1].split(".")[0]
    };
}

async function request(browser, path, options = {}) {
    return fetch(`${baseUrl}/api/advanced${path}`, {
        ...options,
        headers: {
            Cookie: browser.cookie,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });
}

function enableAdvanced(browser) {
    setAdvancedMode(browser.sessionId, true);
    recordBatch(
        browser.sessionId,
        "BATCH-ADVANCED-001",
        "Apples",
        "Washington",
        "Org1MSP",
        "Organization One"
    );
}

test("Standard Mode cannot access Advanced API routes", async () => {
    const browser = await createBrowser();
    const response = await request(browser, "/");
    assert.equal(response.status, 403);
});

test("Advanced Mode supports metadata, inspections, shipments, and analytics", async () => {
    const browser = await createBrowser();
    enableAdvanced(browser);

    const metadata = await request(browser, "/batches/BATCH-ADVANCED-001/metadata", {
        method: "PUT",
        body: JSON.stringify({
            expiryDate: "2027-06-30",
            lotReference: "",
            storageRequirements: "",
            description: "Washington apples"
        })
    });
    assert.equal(metadata.status, 200);

    const inspection = await request(browser, "/batches/BATCH-ADVANCED-001/inspections", {
        method: "POST",
        body: JSON.stringify({
            inspectionDate: "2026-12-16",
            inspector: "Quality Team",
            result: "Passed",
            notes: "Inspection completed."
        })
    });
    assert.equal(inspection.status, 201);

    const shipmentResponse = await request(browser, "/shipments", {
        method: "POST",
        body: JSON.stringify({
            batchId: "BATCH-ADVANCED-001",
            carrier: "Example Logistics",
            trackingReference: "TRACK-001",
            origin: "Washington",
            destination: "Maryland"
        })
    });
    assert.equal(shipmentResponse.status, 201);

    const { shipment } = await shipmentResponse.json();
    assert.equal(shipment.status, "Planned");

    const analyticsResponse = await request(browser, "/analytics");
    const analytics = await analyticsResponse.json();

    assert.equal(analytics.totalBatches, 1);
    assert.equal(analytics.batchesWithMetadata, 1);
    assert.equal(analytics.totalInspections, 1);
    assert.equal(analytics.passedInspections, 1);
    assert.equal(analytics.totalShipments, 1);
});

test("Advanced records and batches remain isolated between browsers", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    enableAdvanced(browserA);
    setAdvancedMode(browserB.sessionId, true);

    const responseA = await request(browserA, "/");
    const responseB = await request(browserB, "/");
    const dataA = await responseA.json();
    const dataB = await responseB.json();

    assert.equal(dataA.metadata.length, 0);
    assert.equal(dataB.metadata.length, 0);
    assert.equal(dataA.inspections.length, 0);
    assert.equal(dataB.inspections.length, 0);
    assert.equal(dataA.shipments.length, 0);
    assert.equal(dataB.shipments.length, 0);
    assert.equal(dataA.recentEvents.length, 0);
    assert.equal(dataB.recentEvents.length, 0);

    const foreignResponse = await request(
        browserB,
        "/batches/BATCH-ADVANCED-001/inspections",
        {
            method: "POST",
            body: JSON.stringify({
                inspectionDate: "2026-12-16",
                inspector: "Quality Team",
                result: "Passed"
            })
        }
    );
    assert.equal(foreignResponse.status, 404);
});

test("invalid shipment status is rejected", async () => {
    const browser = await createBrowser();
    enableAdvanced(browser);

    const createResponse = await request(browser, "/shipments", {
        method: "POST",
        body: JSON.stringify({
            batchId: "BATCH-ADVANCED-001",
            carrier: "Example Logistics",
            trackingReference: "TRACK-002",
            origin: "Washington",
            destination: "Maryland"
        })
    });

    const { shipment } = await createResponse.json();

    const updateResponse = await request(
        browser,
        `/shipments/${shipment.id}/status`,
        {
            method: "PATCH",
            body: JSON.stringify({ status: "Unknown" })
        }
    );
    assert.equal(updateResponse.status, 400);
});
