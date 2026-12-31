const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const requireAdvancedMode = require("../middleware/requireAdvancedMode");
const { setAdvancedMode } = require("../services/activity");

const app = express();

app.use("/api", sessionMiddleware);

app.get("/api/advanced-test", requireAdvancedMode, (req, res) => {
    res.json({ allowed: true });
});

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
    const response = await fetch(`${baseUrl}/api/advanced-test`);
    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie);

    return {
        cookie: cookie.split(";")[0],
        sessionId: cookie.split("=")[1].split(".")[0]
    };
}

async function requestAdvancedFeature(browser) {
    return fetch(`${baseUrl}/api/advanced-test`, {
        headers: { Cookie: browser.cookie }
    });
}

test("Standard Mode is denied access to Advanced Mode routes", async () => {
    const browser = await createBrowser();
    const response = await requestAdvancedFeature(browser);
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.equal(body.error, "This feature requires Advanced Mode.");
});

test("Advanced Mode allows access to protected routes", async () => {
    const browser = await createBrowser();

    setAdvancedMode(browser.sessionId, true);

    const response = await requestAdvancedFeature(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.allowed, true);
});

test("one browser cannot enable Advanced Mode access for another", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    setAdvancedMode(browserA.sessionId, true);

    const responseA = await requestAdvancedFeature(browserA);
    const responseB = await requestAdvancedFeature(browserB);

    assert.equal(responseA.status, 200);
    assert.equal(responseB.status, 403);
});
