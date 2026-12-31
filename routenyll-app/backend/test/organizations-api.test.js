const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const ledger = new Map();

function mockGateway() {
    const contract = {
        async evaluateTransaction(name, ...args) {
            if (name === "GetAllOrganizations") {
                return Buffer.from(JSON.stringify([...ledger.values()]));
            }

            if (name === "ReadOrganization") {
                const org = ledger.get(args[0]);
                if (!org) throw new Error(`Organization ${args[0]} does not exist`);
                return Buffer.from(JSON.stringify(org));
            }

            throw new Error(`Unexpected evaluation: ${name}`);
        },

        async submitTransaction(name, serialized) {
            if (name !== "UpsertOrganization") {
                throw new Error(`Unexpected transaction: ${name}`);
            }

            const org = JSON.parse(serialized);

            for (const existing of ledger.values()) {
                if (
                    existing.id !== org.id &&
                    existing.name.trim().toLowerCase() === org.name.trim().toLowerCase()
                ) {
                    throw new Error("Organization name already exists");
                }
            }

            const previous = ledger.get(org.id);

            ledger.set(org.id, {
                ...org,
                createdAt: previous?.createdAt || org.createdAt || "2026-12-14T00:00:00.000Z",
                updatedAt: "2026-12-14T00:00:00.000Z"
            });
        }
    };

    return {
        getNetwork() {
            return {
                getContract() {
                    return contract;
                }
            };
        },
        close() {}
    };
}

require("../services/fabric");
require.cache[require.resolve("../services/fabric")].exports = {
    connectToFabric: mockGateway
};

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

    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    if (server) {
        await new Promise(resolve => server.close(resolve));
    }
});

test.beforeEach(() => ledger.clear());

async function createBrowser() {
    const response = await fetch(`${baseUrl}/api/organizations`);
    assert.equal(response.status, 200);

    return {
        cookie: response.headers.get("set-cookie").split(";")[0]
    };
}

async function getOrganizations(browser) {
    return fetch(`${baseUrl}/api/organizations`, {
        headers: { Cookie: browser.cookie }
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

async function updateOrganization(browser, id, body) {
    return fetch(`${baseUrl}/api/organizations/${id}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
            Cookie: browser.cookie
        },
        body: JSON.stringify(body)
    });
}

test("new ledger starts with an empty organization list", async () => {
    const browser = await createBrowser();
    const response = await getOrganizations(browser);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.count, 0);
    assert.deepEqual(body.organizations, []);
});

test("organization registration succeeds with a valid type", async () => {
    const browser = await createBrowser();

    const response = await registerOrganization(browser, {
        name: "Test Manufacturer",
        country: "United States",
        orgType: "Manufacturer"
    });

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.message, "Organization registered on the Fabric ledger.");
    assert.equal(body.organization.name, "Test Manufacturer");
    assert.equal(body.organization.country, "United States");
    assert.equal(body.organization.orgType, "Manufacturer");
    assert.ok(body.organization.id);
    assert.equal("mspId" in body.organization, false);
    assert.equal("fabricMspId" in body.organization, false);
});

test("organization registration rejects a missing name", async () => {
    const browser = await createBrowser();

    const response = await registerOrganization(browser, {
        country: "United States",
        orgType: "Manufacturer"
    });

    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error, "Organization name is required.");
});

test("organization registration rejects an invalid type", async () => {
    const browser = await createBrowser();

    const response = await registerOrganization(browser, {
        name: "Invalid Organization",
        orgType: "Warehouse"
    });

    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(
        body.error,
        "Organization type must be Manufacturer, Distributor, or Market."
    );
});

test("duplicate organization names are rejected regardless of capitalization", async () => {
    const browser = await createBrowser();

    const first = await registerOrganization(browser, {
        name: "Example Organization",
        orgType: "Manufacturer"
    });

    const duplicate = await registerOrganization(browser, {
        name: "example organization",
        orgType: "Distributor"
    });

    const body = await duplicate.json();

    assert.equal(first.status, 201);
    assert.equal(duplicate.status, 409);
    assert.equal(body.error, "An organization with this name already exists.");
});

test("organizations are private to their creating browser session", async () => {
    const browserA = await createBrowser();
    const browserB = await createBrowser();

    const registration = await registerOrganization(browserA, {
        name: "Private Manufacturer",
        orgType: "Manufacturer"
    });

    assert.equal(registration.status, 201);
    const registered = await registration.json();
    const organizationId = registered.organization.id;

    const responseA = await getOrganizations(browserA);
    const responseB = await getOrganizations(browserB);

    const bodyA = await responseA.json();
    const bodyB = await responseB.json();

    assert.equal(bodyA.count, 1);
    assert.equal(bodyA.organizations[0].name, "Private Manufacturer");
    assert.equal(bodyB.count, 0);
    assert.deepEqual(bodyB.organizations, []);

    const deniedUpdate = await updateOrganization(browserB, organizationId, {
        name: "Unauthorized Change",
        orgType: "Distributor"
    });

    assert.equal(deniedUpdate.status, 404);
    assert.deepEqual(ledger.get(organizationId), {
        ...registered.organization,
        createdAt: "2026-12-14T00:00:00.000Z",
        updatedAt: "2026-12-14T00:00:00.000Z"
    });
});

test("organization can be updated", async () => {
    const browser = await createBrowser();

    const created = await registerOrganization(browser, {
        name: "Original Name",
        country: "United States",
        orgType: "Manufacturer"
    });

    const createdBody = await created.json();

    const response = await updateOrganization(browser, createdBody.organization.id, {
        name: "Updated Name",
        country: "Canada",
        orgType: "Distributor"
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "Organization updated on the Fabric ledger.");
    assert.equal(body.organization.name, "Updated Name");
    assert.equal(body.organization.country, "Canada");
    assert.equal(body.organization.orgType, "Distributor");
});

test("updating a missing organization returns 404", async () => {
    const browser = await createBrowser();

    const response = await updateOrganization(browser, "missing-id", {
        name: "Missing Organization",
        orgType: "Market"
    });

    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error, "Organization not found.");
});
