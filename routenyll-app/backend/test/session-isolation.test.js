const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");

const sessionMiddleware = require("../services/session");
const {
    readActivity,
    recordBatch,
    recordTransfer,
    getAdvancedMode,
    setAdvancedMode
} = require("../services/activity");

function runMiddleware(cookie = "") {
    return new Promise((resolve, reject) => {
        const req = {
            headers: {
                cookie
            }
        };

        const headers = {};

        const res = {
            append(name, value) {
                headers[name] ??= [];
                headers[name].push(value);
            },
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(body) {
                this.body = body;
                resolve({ req, res: this, headers });
            }
        };

        sessionMiddleware(req, res, error => {
            if (error) return reject(error);
            resolve({ req, res, headers });
        });
    });
}

function extractCookie(setCookieHeaders) {
    const cookie = setCookieHeaders
        .find(value => value.startsWith("routenyll.sid="));

    assert.ok(cookie, "Expected a session cookie to be set");

    return cookie.split(";")[0];
}

test("new browsers receive different session IDs", async () => {
    const browserA = await runMiddleware();
    const browserB = await runMiddleware();

    assert.match(browserA.req.sessionId, /^[a-f0-9-]{36}$/i);
    assert.match(browserB.req.sessionId, /^[a-f0-9-]{36}$/i);
    assert.notEqual(browserA.req.sessionId, browserB.req.sessionId);
});

test("returning browser keeps its existing session ID", async () => {
    const firstVisit = await runMiddleware();
    const cookie = extractCookie(firstVisit.headers["Set-Cookie"]);

    const secondVisit = await runMiddleware(cookie);

    assert.equal(
        secondVisit.req.sessionId,
        firstVisit.req.sessionId
    );

    assert.equal(
        secondVisit.headers["Set-Cookie"],
        undefined
    );
});

test("tampered session cookies are rejected", async () => {
    const firstVisit = await runMiddleware();
    const cookie = extractCookie(firstVisit.headers["Set-Cookie"]);

    const [name, value] = cookie.split("=");
    const [sessionId, signature] = value.split(".");

    const tamperedSignature =
        (signature[0] === "a" ? "b" : "a") + signature.slice(1);

    const tamperedCookie =
        `${name}=${sessionId}.${tamperedSignature}`;

    const secondVisit = await runMiddleware(tamperedCookie);

    assert.notEqual(
        secondVisit.req.sessionId,
        firstVisit.req.sessionId
    );

    assert.ok(secondVisit.headers["Set-Cookie"]);
});

test("activity remains isolated between browser sessions", () => {
    const sessionA = crypto.randomUUID();
    const sessionB = crypto.randomUUID();

    recordBatch(
        sessionA,
        "TEST-SESSION-A",
        "Session A Product",
        "Test Origin A"
    );

    recordTransfer(
        sessionB,
        "TEST-SESSION-B",
        "Org1MSP",
        "Org2MSP",
        "Session B Transfer"
    );

    const activityA = readActivity(sessionA);
    const activityB = readActivity(sessionB);

    assert.equal(activityA.registeredBatches.length, 1);
    assert.equal(activityA.registeredBatches[0].batchId, "TEST-SESSION-A");
    assert.equal(activityA.custodyTransfers.length, 0);

    assert.equal(activityB.registeredBatches.length, 0);
    assert.equal(activityB.custodyTransfers.length, 1);
    assert.equal(activityB.custodyTransfers[0].batchId, "TEST-SESSION-B");
});

test("activity service rejects invalid session IDs", () => {
    assert.throws(
        () => readActivity("../invalid-session"),
        /Invalid session ID/
    );
});


test("Advanced Mode is disabled by default", () => {
    const sessionId = crypto.randomUUID();
    assert.equal(getAdvancedMode(sessionId), false);
});

test("Advanced Mode preference persists for its browser", () => {
    const sessionId = crypto.randomUUID();

    setAdvancedMode(sessionId, true);
    assert.equal(getAdvancedMode(sessionId), true);

    setAdvancedMode(sessionId, false);
    assert.equal(getAdvancedMode(sessionId), false);
});

test("Advanced Mode preferences are isolated between browsers", () => {
    const sessionA = crypto.randomUUID();
    const sessionB = crypto.randomUUID();

    setAdvancedMode(sessionA, true);

    assert.equal(getAdvancedMode(sessionA), true);
    assert.equal(getAdvancedMode(sessionB), false);
});

test("Advanced Mode rejects non-boolean values", () => {
    const sessionId = crypto.randomUUID();

    assert.throws(
        () => setAdvancedMode(sessionId, "true"),
        /boolean/
    );
});
