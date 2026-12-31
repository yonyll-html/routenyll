const express = require("express");
const { connectToFabric } = require("../services/fabric");
const { friendlyFabricMessage } = require("../services/friendly-error");
const {
    readActivity,
    recordBatch,
    recordTransfer
} = require("../services/activity");

const router = express.Router();

const CHANNEL = process.env.FABRIC_CHANNEL || "mychannel";
const CONTRACT = process.env.FABRIC_CHAINCODE || "routenyll";

function sessionOwnsBatch(sessionId, batchId) {
    const activity = readActivity(sessionId);

    return activity.registeredBatches.some(
        batch => batch.batchId === batchId
    );
}

function sessionOwnsOrganization(sessionId, organizationId) {
    const activity = readActivity(sessionId);

    return activity.organizations.some(
        organization => organization.id === organizationId
    );
}

function parseResult(result) {
    if (!result || result.length === 0) return null;

    return JSON.parse(Buffer.from(result).toString("utf8"));
}

async function withContract(callback) {
    const gateway = await connectToFabric();

    try {
        const network = gateway.getNetwork(CHANNEL);
        const contract = network.getContract(CONTRACT);

        return await callback(contract);
    } finally {
        gateway.close();
    }
}

// Session-private activity counts.
router.get("/activity-counts", (req, res) => {
    const activity = readActivity(req.sessionId);

    res.json({
        registeredBatches: activity.registeredBatches.length,
        custodyTransfers: activity.custodyTransfers.length
    });
});

// Register a batch using a ledger-backed Manufacturer organization.
router.post("/", async (req, res) => {
    const {
        batchId,
        productName,
        origin,
        originOrgId
    } = req.body;

    if (
        !batchId?.trim() ||
        !productName?.trim() ||
        !origin?.trim() ||
        !originOrgId?.trim()
    ) {
        return res.status(400).json({
            error: "Batch ID, product name, origin, and manufacturer are required."
        });
    }

    if (!sessionOwnsOrganization(req.sessionId, originOrgId)) {
        return res.status(404).json({
            error: "Manufacturer organization not found in this workspace."
        });
    }

    try {
        const result = await withContract(async contract => {
            const organizationResult = await contract.evaluateTransaction(
                "ReadOrganization",
                originOrgId
            );

            const organization = parseResult(organizationResult);

            if (!organization || organization.orgType !== "Manufacturer") {
                const error = new Error(
                    "The selected origin organization must be a Manufacturer."
                );
                error.status = 400;
                throw error;
            }

            await contract.submitTransaction(
                "RegisterBatch",
                batchId.trim(),
                productName.trim(),
                originOrgId,
                origin.trim()
            );

            return organization;
        });

        recordBatch(
            req.sessionId,
            batchId.trim(),
            productName.trim(),
            origin.trim(),
            result.id,
            result.name
        );

        res.status(201).json({
            message: "Batch registered successfully.",
            batchId: batchId.trim(),
            originOrgId: result.id,
            originOrgName: result.name
        });
    } catch (error) {
        console.error("Batch registration failed:", error);

        res.status(error.status || (/already exists/i.test(error.message) ? 409 : 400)).json({
            error: friendlyFabricMessage(error, "Unable to register batch. Please try again.")
        });
    }
});

// Transfer custody to another ledger-backed organization.
router.post("/:batchId/transfers", async (req, res) => {
    const { batchId } = req.params;
    const { newCustodianOrgId, notes = "" } = req.body;

    if (!newCustodianOrgId?.trim()) {
        return res.status(400).json({
            error: "A receiving organization is required."
        });
    }

    if (!sessionOwnsBatch(req.sessionId, batchId)) {
        return res.status(404).json({
            error: "Batch not found in this workspace."
        });
    }

    if (!sessionOwnsOrganization(req.sessionId, newCustodianOrgId)) {
        return res.status(404).json({
            error: "Receiving organization not found in this workspace."
        });
    }

    try {
        const result = await withContract(async contract => {
            const batchResult = await contract.evaluateTransaction(
                "ReadBatch",
                batchId
            );

            const batch = parseResult(batchResult);

            if (!batch) {
                const error = new Error("Batch not found on the ledger.");
                error.status = 404;
                throw error;
            }

            const organizationResult = await contract.evaluateTransaction(
                "ReadOrganization",
                newCustodianOrgId
            );

            const organization = parseResult(organizationResult);

            if (!organization) {
                const error = new Error("Receiving organization not found.");
                error.status = 404;
                throw error;
            }

            if (batch.currentCustodianOrgId === organization.id) {
                const error = new Error(
                    "The receiving organization already has custody."
                );
                error.status = 400;
                throw error;
            }

            await contract.submitTransaction(
                "TransferCustody",
                batchId,
                organization.id,
                notes.trim()
            );

            return {
                batch,
                organization
            };
        });

        recordTransfer(
            req.sessionId,
            batchId,
            result.batch.currentCustodianOrgId || "",
            result.batch.currentCustodianOrgName || result.batch.originOrgName || "Unknown",
            result.organization.id,
            result.organization.name,
            notes.trim()
        );

        res.json({
            message: "Custody transferred successfully.",
            batchId,
            previousCustodianOrgName:
                result.batch.currentCustodianOrgName ||
                result.batch.originOrgName ||
                "Unknown",
            newCustodianOrgId: result.organization.id,
            newCustodianOrgName: result.organization.name
        });
    } catch (error) {
        console.error("Custody transfer failed:", error);

        const status =
            error.status ||
            (/Batch .* does not exist|Batch not found/i.test(error.message)
                ? 404
                : 400);

        res.status(status).json({
            error: friendlyFabricMessage(error, "Unable to transfer custody. Please try again.")
        });
    }
});

// Only return batches registered in this browser session.
router.get("/", async (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        const batches = await withContract(async contract => {
            const result = await contract.evaluateTransaction("GetAllBatches");
            const allBatches = parseResult(result) || [];

            const ownedIds = new Set(
                activity.registeredBatches.map(batch => batch.batchId)
            );

            return allBatches.filter(batch => ownedIds.has(batch.batchId));
        });

        res.json({
            count: batches.length,
            batches
        });
    } catch (error) {
        console.error("Unable to fetch batches:", error);

        res.status(500).json({
            error: "Unable to fetch batches."
        });
    }
});

router.get("/transfer-count", (req, res) => {
    const activity = readActivity(req.sessionId);

    res.json({
        count: activity.custodyTransfers.length
    });
});

// Private session history.
router.get("/:batchId/history", async (req, res) => {
    const { batchId } = req.params;

    if (!sessionOwnsBatch(req.sessionId, batchId)) {
        return res.status(404).json({
            error: "Batch not found in this workspace."
        });
    }

    try {
        const history = await withContract(async contract => {
            const result = await contract.evaluateTransaction(
                "GetBatchHistory",
                batchId
            );

            return parseResult(result) || [];
        });

        res.json({
            batchId,
            history
        });
    } catch (error) {
        console.error("Unable to fetch batch history:", error);

        res.status(500).json({
            error: "Unable to fetch batch history."
        });
    }
});

// Private session batch details.
router.get("/:batchId", async (req, res) => {
    const { batchId } = req.params;

    if (!sessionOwnsBatch(req.sessionId, batchId)) {
        return res.status(404).json({
            error: "Batch not found in this workspace."
        });
    }

    try {
        const batch = await withContract(async contract => {
            const result = await contract.evaluateTransaction(
                "ReadBatch",
                batchId
            );

            return parseResult(result);
        });

        res.json({ batch });
    } catch (error) {
        console.error("Unable to fetch batch:", error);

        res.status(500).json({
            error: "Unable to fetch batch."
        });
    }
});

module.exports = router;
