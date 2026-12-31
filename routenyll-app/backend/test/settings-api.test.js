const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const settingsRoutes = require("../routes/settings");

const app = express();

app.use(express.json());
app.use("/api", sessionMiddleware);
app.use("/api/settings", settingsRoutes);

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
    const response = await fetch(`${baseUrl}/api/settings`);

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");
    assert.ok(cookie, "Expected browser session cookie");

    return { cookie: cookie.split(";")[0] };
}

async function getSettings(browser) {
    return fetch(`${baseUrl}/api/settings`, {
        headers: { Cookie: browser.cookie }
    });
}

async function updateAdvancedMode(browser, enabled) {
    return fetch(`${baseUrl}/api/settings/advanced-mode`, {
        method: "PATCH",
        headers: {
            Cookie: browser.cookie,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ enabled })
    });
}

test("new browser has Advanced Mode disabled by default", async () => {
    const browser = await createBrowser();
    const response = await getSettings(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, false);
});

test("browser can enable Advanced Mode", async () => {
    const browser = await createBrowser();
    const response = await updateAdvancedMode(browser, true);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, true);
});

test("Advanced Mode preference persists between requests", async () => {
    const browser = await createBrowser();

    await updateAdvancedMode(browser, true);

    const response = await getSettings(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, true);
});

test("browser can disable Advanced Mode", async () => {
    const browser = await createBrowser();

    await updateAdvancedMode(browser, true);

    const response = await updateAdvancedMode(browser, false);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, false);
});

test("invalid Advanced Mode values return HTTP 400", async () => {
    const browser = await createBrowser();

    const response = await updateAdvancedMode(browser, "true");
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(typeof body.error, "string");
});

test("Advanced Mode preferences are isolated between browsers", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    await updateAdvancedMode(browserA, true);

    const responseA = await getSettings(browserA);
    const responseB = await getSettings(browserB);

    const bodyA = await responseA.json();
    const bodyB = await responseB.json();

    assert.equal(bodyA.advancedModeEnabled, true);
    assert.equal(bodyB.advancedModeEnabled, false);
});

const {
    readActivity,
    recordBatch,
    recordAdvancedModeActivity
} = require("../services/activity");

async function resetDemo(browser) {
    return fetch(`${baseUrl}/api/settings/reset-demo`, {
        method: "POST",
        headers: { Cookie: browser.cookie }
    });
}

test("reset demo clears session data and preserves Advanced Mode", async () => {
    const browser = await createBrowser();
    const initialSettings = await updateAdvancedMode(browser, true);
    assert.equal(initialSettings.status, 200);

    const cookieValue = browser.cookie.split("=")[1];
    const sessionId = cookieValue.split(".")[0];

    recordBatch(
        sessionId,
        "RESET-TEST-BATCH",
        "Test Product",
        "Test Origin",
        "org1",
        "Test Manufacturer"
    );

    const response = await resetDemo(browser);
    const body = await response.json();
    const activity = readActivity(sessionId);

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.advancedModeEnabled, true);
    assert.equal(activity.registeredBatches.length, 0);
    assert.equal(activity.events.length, 0);
    assert.equal(activity.batchMetadata.length, 0);
    assert.equal(activity.qualityInspections.length, 0);
    assert.equal(activity.shipments.length, 0);
    assert.equal(activity.advancedEvents.length, 0);
    assert.equal(activity.advancedModeEnabled, true);
});

test("reset demo does not affect another browser session", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    const sessionA = browserA.cookie.split("=")[1].split(".")[0];
    const sessionB = browserB.cookie.split("=")[1].split(".")[0];

    recordBatch(sessionA, "BROWSER-A-BATCH", "Product A", "Origin A", "org1", "Manufacturer A");
    recordBatch(sessionB, "BROWSER-B-BATCH", "Product B", "Origin B", "org2", "Manufacturer B");

    const response = await resetDemo(browserA);

    assert.equal(response.status, 200);
    assert.equal(readActivity(sessionA).registeredBatches.length, 0);
    assert.equal(readActivity(sessionB).registeredBatches.length, 1);
    assert.equal(readActivity(sessionB).registeredBatches[0].batchId, "BROWSER-B-BATCH");
});

test("Advanced Mode activity endpoint refreshes its inactivity timestamp", async () => {
    const browser = await createBrowser();
    await updateAdvancedMode(browser, true);

    const sessionId = browser.cookie.split("=")[1].split(".")[0];
    const before = readActivity(sessionId).advancedModeLastActiveAt;

    await new Promise(resolve => setTimeout(resolve, 10));

    const response = await fetch(`${baseUrl}/api/settings/advanced-mode/activity`, {
        method: "POST",
        headers: { Cookie: browser.cookie }
    });

    const body = await response.json();
    const after = readActivity(sessionId).advancedModeLastActiveAt;

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, true);
    assert.ok(Date.parse(after) > Date.parse(before));
});

test("Advanced Mode expires after 30 minutes of inactivity", async () => {
    const browser = await createBrowser();
    await updateAdvancedMode(browser, true);

    const sessionId = browser.cookie.split("=")[1].split(".")[0];
    const activityPath = path.join(__dirname, "../data/sessions", `${sessionId}.json`);
    const activity = JSON.parse(fs.readFileSync(activityPath, "utf8"));

    activity.advancedModeLastActiveAt = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    fs.writeFileSync(activityPath, JSON.stringify(activity, null, 2));

    const response = await getSettings(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.advancedModeEnabled, false);
    assert.equal(readActivity(sessionId).advancedModeEnabled, false);
});

test("Advanced Mode activity does not refresh workspace activity timestamp", async () => {
    const browser = await createBrowser();
    await updateAdvancedMode(browser, true);

    const sessionId = browser.cookie.split("=")[1].split(".")[0];
    const activityPath = path.join(__dirname, "../data/sessions", `${sessionId}.json`);
    const activity = JSON.parse(fs.readFileSync(activityPath, "utf8"));
    const workspaceTimestamp = activity.lastActivityAt;

    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(recordAdvancedModeActivity(sessionId), true);

    const updated = JSON.parse(fs.readFileSync(activityPath, "utf8"));
    assert.equal(updated.lastActivityAt, workspaceTimestamp);
});
