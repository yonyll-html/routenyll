const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const organizationRoutes = require("../routes/organizations");

const app = express();

app.use(express.json());
app.use("/api", sessionMiddleware);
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

    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
    if (server) {
        await new Promise(resolve => server.close(resolve));
    }
});

async function createBrowser() {
    const response = await fetch(`${baseUrl}/api/organizations`);

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie, "Expected browser session cookie");

    return {
        cookie: cookie.split(";")[0]
    };
}

async function getOrganizations(browser) {
    return fetch(`${baseUrl}/api/organizations`, {
        headers: {
            Cookie: browser.cookie
        }
    });
}

async function registerOrganization(browser, body) {
    return fetch(`${baseUrl}/api/organizations`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Cookie: browser.cookie
        },
        body: JSON.stringify(body)
    });
}

test("new session receives an empty organization list", async () => {
    const browser = await createBrowser();
    const response = await getOrganizations(browser);

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.count, 0);
    assert.deepEqual(body.organizations, []);
});

test("organization registration succeeds", async () => {
    const browser = await createBrowser();

    const response = await registerOrganization(browser, {
        name: "Test Organization",
        mspId: "TestOrgMSP",
        country: "United States"
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.message, "Organization registered successfully.");
    assert.equal(body.organization.name, "Test Organization");
    assert.equal(body.organization.mspId, "TestOrgMSP");
    assert.equal(body.organization.country, "United States");
    assert.equal(body.count, 1);
});

test("organization registration rejects missing required fields", async () => {
    const browser = await createBrowser();

    const response = await registerOrganization(browser, {
        name: "Incomplete Organization"
    });

    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(
        body.error,
        "Organization name and MSP ID are required."
    );
});

test("duplicate MSP IDs are rejected regardless of capitalization", async () => {
    const browser = await createBrowser();

    const first = await registerOrganization(browser, {
        name: "First Organization",
        mspId: "ExampleMSP"
    });

    const duplicate = await registerOrganization(browser, {
        name: "Second Organization",
        mspId: "examplemsp"
    });

    const body = await duplicate.json();

    assert.equal(first.status, 201);
    assert.equal(duplicate.status, 409);
    assert.equal(
        body.error,
        "An organization with this MSP ID already exists."
    );
});

test("organizations remain isolated between browser sessions", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    const registration = await registerOrganization(browserA, {
        name: "Browser A Organization",
        mspId: "BrowserAMSP"
    });

    assert.equal(registration.status, 201);

    const responseA = await getOrganizations(browserA);
    const responseB = await getOrganizations(browserB);

    const bodyA = await responseA.json();
    const bodyB = await responseB.json();

    assert.equal(bodyA.count, 1);
    assert.equal(bodyA.organizations[0].name, "Browser A Organization");

    assert.equal(bodyB.count, 0);
    assert.deepEqual(bodyB.organizations, []);
});
