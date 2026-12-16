const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");

const { mock } = test;

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

let nextResponse = Buffer.alloc(0);

const contract = {
    async evaluateTransaction() {
        return nextResponse;
    },
    async submitTransaction() {
        throw new Error("Unexpected transaction");
    }
};

require("../services/fabric");
require.cache[require.resolve("../services/fabric")].exports = {
    connectToFabric() {
        return {
            getNetwork() {
                return { getContract() { return contract; } };
            },
            close() {}
        };
    }
};

const sessionMiddleware = require("../services/session");
const organizationRoutes = require("../routes/organizations");

const app = express();
app.use(express.json());
app.use("/api", sessionMiddleware);
app.use("/api/organizations", organizationRoutes);

let server;
let baseUrl;
let errorLog;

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

test.beforeEach(() => {
    nextResponse = Buffer.alloc(0);
    errorLog = mock.method(console, "error", () => {});
});

test.afterEach(() => mock.restoreAll());

test("empty chaincode response returns an empty organization list", async () => {
    nextResponse = Buffer.alloc(0);

    const response = await fetch(`${baseUrl}/api/organizations`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { count: 0, organizations: [] });
    assert.equal(errorLog.mock.callCount(), 0);
});

test("invalid JSON from the chaincode returns 500 and logs the cause", async () => {
    nextResponse = Buffer.from("not json");

    const response = await fetch(`${baseUrl}/api/organizations`);

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
        error: "Unable to retrieve organizations."
    });
    assert.match(errorLog.mock.calls[0].arguments[1].message, /invalid JSON/i);

    nextResponse = Buffer.alloc(0);
    const next = await fetch(`${baseUrl}/api/organizations`);
    assert.equal(next.status, 200);
});

test("a non-array chaincode response returns 500", async () => {
    nextResponse = Buffer.from('{"id":"x"}');

    const response = await fetch(`${baseUrl}/api/organizations`);

    assert.equal(response.status, 500);
    assert.match(
        errorLog.mock.calls[0].arguments[1].message,
        /Unexpected GetAllOrganizations response/
    );
});

test("updating when ReadOrganization returns nothing responds with 404", async () => {
    nextResponse = Buffer.alloc(0);

    const response = await fetch(`${baseUrl}/api/organizations/missing-id`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Acme", orgType: "Manufacturer" })
    });

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Organization not found." });
});
