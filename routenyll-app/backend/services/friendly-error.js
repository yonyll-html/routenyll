// Turns raw Fabric/gRPC errors into messages an everyday user can understand.
// The full technical error should still be logged by the caller.

function reasonText(error) {
    const parts = [];

    if (Array.isArray(error && error.details)) {
        for (const detail of error.details) {
            if (detail && detail.message) parts.push(String(detail.message));
        }
    }

    if (error && error.message) parts.push(String(error.message));

    return parts.join(" ");
}

const RULES = [
    [/batch\b.*already exists/i,
        "A batch with this ID already exists on the ledger. Please use a different Batch ID."],
    [/already held by this organization|already has custody/i,
        "That organization already holds this batch. Please choose a different receiving organization."],
    [/only the current Fabric custodian/i,
        "This batch can't be transferred from here because it isn't held by the connected organization."],
    [/batch\b.*(does not exist|not found)/i,
        "That batch could not be found on the ledger."],
    [/organization\b.*(does not exist|not found)/i,
        "That organization could not be found."],
    [/did not match schema/i,
        "The network returned data in an unexpected format. Please contact the administrator."],
    [/DEADLINE_EXCEEDED|timed out|timeout/i,
        "The network took too long to respond. Please try again."],
    [/UNAVAILABLE|ECONNREFUSED|ENOTFOUND|No connection established|connect failed/i,
        "The blockchain network can't be reached right now. Please wait a moment and try again."],
    [/failed to endorse|ABORTED|MVCC_READ_CONFLICT|chaincode response/i,
        "The network rejected this request. Please check your details and try again."]
];

function friendlyFabricMessage(error, fallback) {
    // Errors the backend wrote itself carry an HTTP status and are already readable.
    if (error && error.status && error.message) return error.message;

    const text = reasonText(error);

    for (const [pattern, message] of RULES) {
        if (pattern.test(text)) return message;
    }

    return fallback || "Something went wrong. Please try again.";
}

module.exports = { friendlyFabricMessage, reasonText };
