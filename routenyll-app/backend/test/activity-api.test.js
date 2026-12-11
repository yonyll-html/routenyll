const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const activityRoutes = require("../routes/activity");
const { recordBatch, recordTransfer } = require("../services/activity");

const app = express();

app.use("/api", sessionMiddleware);
app.use("/api/activity", activityRoutes);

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
});

async function createBrowser() {
    const response = await fetch(`${baseUrl}/api/activity`);

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie, "Expected browser session cookie");

    return { cookie: cookie.split(";")[0] };
}

async function getActivity(browser) {
    return fetch(`${baseUrl}/api/activity`, {
        headers: {
            Cookie: browser.cookie
        }
    });
}

function getSessionId(browser) {
    return browser.cookie
        .split("=")[1]
        .split(".")[0];
}

test("new browser receives an empty activity list", async () => {
    const browser = await createBrowser();
    const response = await getActivity(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, []);
});

test("activity events are returned for the correct browser", async () => {
    const browser = await createBrowser();
    const sessionId = getSessionId(browser);

    recordBatch(
        sessionId,
        "ACTIVITY-001",
        "Test Product",
        "Test Origin"
    );

    const response = await getActivity(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.length, 1);
    assert.equal(body[0].type, "batch_registered");
    assert.equal(body[0].batchId, "ACTIVITY-001");
});

test("activity events are sorted newest-first", async () => {
    const browser = await createBrowser();
    const sessionId = getSessionId(browser);

    recordBatch(
        sessionId,
        "ACTIVITY-OLD",
        "Older Product",
        "Test Origin"
    );

    await new Promise(resolve => setTimeout(resolve, 10));

    recordTransfer(
        sessionId,
        "ACTIVITY-NEW",
        "Org1MSP",
        "Org2MSP",
        "Newer Transfer"
    );

    const response = await getActivity(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.length, 2);

    assert.equal(body[0].type, "custody_transferred");
    assert.equal(body[0].batchId, "ACTIVITY-NEW");

    assert.equal(body[1].type, "batch_registered");
    assert.equal(body[1].batchId, "ACTIVITY-OLD");

    assert.ok(
        new Date(body[0].recordedAt) > new Date(body[1].recordedAt)
    );
});

test("activity remains isolated between browser sessions", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    recordBatch(
        getSessionId(browserA),
        "BROWSER-A",
        "Browser A Product",
        "Origin A"
    );

    recordBatch(
        getSessionId(browserB),
        "BROWSER-B",
        "Browser B Product",
        "Origin B"
    );

    const responseA = await getActivity(browserA);
    const responseB = await getActivity(browserB);

    const bodyA = await responseA.json();
    const bodyB = await responseB.json();

    assert.equal(bodyA.length, 1);
    assert.equal(bodyA[0].batchId, "BROWSER-A");

    assert.equal(bodyB.length, 1);
    assert.equal(bodyB[0].batchId, "BROWSER-B");
});
