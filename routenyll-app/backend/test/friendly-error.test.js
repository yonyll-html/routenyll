const test = require("node:test");
const assert = require("node:assert/strict");
const { friendlyFabricMessage } = require("../services/friendly-error");

function endorseError(detail) {
    const error = new Error(
        "10 ABORTED: failed to endorse transaction, see attached details for more info"
    );
    error.details = [{ address: "peer0.org1.example.com:7051", message: detail, mspId: "Org1MSP" }];
    return error;
}

test("duplicate batch becomes a plain sentence", () => {
    const message = friendlyFabricMessage(
        endorseError("chaincode response 500, batch B-1 already exists")
    );
    assert.match(message, /already exists/);
    assert.doesNotMatch(message, /ABORTED|endorse/);
});

test("transfer to the current holder is explained", () => {
    const message = friendlyFabricMessage(
        endorseError("chaincode response 500, batch is already held by this organization")
    );
    assert.match(message, /already holds this batch/);
});

test("an unreachable network is explained", () => {
    const message = friendlyFabricMessage(
        new Error("14 UNAVAILABLE: No connection established")
    );
    assert.match(message, /can't be reached/);
});

test("a schema failure is not shown raw", () => {
    const message = friendlyFabricMessage(
        endorseError("chaincode response 500, error handling success response. value did not match schema")
    );
    assert.match(message, /unexpected format/);
});

test("other endorsement failures get a generic readable message", () => {
    const message = friendlyFabricMessage(endorseError("chaincode response 500, something new"));
    assert.match(message, /rejected this request/);
});

test("messages the backend wrote itself are preserved", () => {
    const error = new Error("The selected origin organization must be a Manufacturer.");
    error.status = 400;
    assert.equal(friendlyFabricMessage(error), error.message);
});

test("unknown errors use the fallback", () => {
    assert.equal(friendlyFabricMessage(new Error("weird"), "Fallback text."), "Fallback text.");
});
