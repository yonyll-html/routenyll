const express = require("express");
const { connectToFabric } = require("../services/fabric");
const {
    readActivity,
    recordBatch,
    recordTransfer
} = require("../services/activity");

const router = express.Router();

// Return counts for this browser session.
router.get("/activity-counts", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        res.json({
            totalBatches: activity.registeredBatches.length,
            custodyTransfers: activity.custodyTransfers.length
        });
    } catch (error) {
        console.error("Activity count query failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve activity counts."
        });
    }
});

// Register a batch through Routenyll.
router.post("/", async (req, res) => {
    let gateway;

    try {
        const { batchId, productName, origin } = req.body;

        if (![batchId, productName, origin].every(
            value => typeof value === "string" && value.trim()
        )) {
            return res.status(400).json({
                error: "Batch ID, product name, and origin are required."
            });
        }

        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);

        await contract.submitTransaction(
            "RegisterBatch",
            batchId.trim(),
            productName.trim(),
            origin.trim()
        );

        recordBatch(
            req.sessionId,
            batchId.trim(),
            productName.trim(),
            origin.trim()
        );

        res.status(201).json({
            message: "Batch registered successfully.",
            batchId: batchId.trim()
        });
    } catch (error) {
        console.error("Batch registration failed:", error.message);
        res.status(500).json({
            error: "Batch registration failed. Check the Fabric transaction."
        });
    } finally {
        if (gateway) gateway.close();
    }
});

// Transfer custody through Routenyll.
router.post("/:batchId/transfers", async (req, res) => {
    let gateway;

    try {
        const { newCustodian, notes } = req.body;
        const batchId = req.params.batchId;

        if (typeof newCustodian !== "string" || !newCustodian.trim()) {
            return res.status(400).json({
                error: "A new custodian is required."
            });
        }

        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);

        const batchResult = await contract.evaluateTransaction(
            "ReadBatch",
            batchId
        );

        const currentBatch = JSON.parse(
            Buffer.from(batchResult).toString("utf8")
        );

        const previousCustodian = currentBatch.currentCustodian;

        if (!previousCustodian) {
            throw new Error("Unable to determine the current custodian.");
        }

        const transferNotes =
            typeof notes === "string" ? notes.trim() : "";

        await contract.submitTransaction(
            "TransferCustody",
            batchId,
            newCustodian.trim(),
            transferNotes
        );

        recordTransfer(
            req.sessionId,
            batchId,
            previousCustodian,
            newCustodian.trim(),
            transferNotes
        );

        res.status(201).json({
            message: "Custody transferred successfully.",
            batchId,
            previousCustodian,
            newCustodian: newCustodian.trim()
        });
    } catch (error) {
        console.error("Custody transfer failed:", error);

        const notFound =
            error.message.toLowerCase().includes("does not exist") ||
            error.message.toLowerCase().includes("not found");

        res.status(notFound ? 404 : 500).json({
            error: notFound
                ? "Batch not found on the Fabric ledger."
                : "Custody transfer failed. Check the Fabric transaction."
        });
    } finally {
        if (gateway) gateway.close();
    }
});

// Return all batches stored on the Fabric ledger.
router.get("/", async (req, res) => {
    let gateway;

    try {
        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);

        const result = await contract.evaluateTransaction("GetAllBatches");

        const allBatches = JSON.parse(
            Buffer.from(result).toString("utf8")
        );

        res.json(allBatches);
    } catch (error) {
        console.error("Batch query failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve batches from Fabric."
        });
    } finally {
        if (gateway) gateway.close();
    }
});

// Return transfer count for this browser session.
router.get("/transfer-count", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        res.json({
            transferCount: activity.custodyTransfers.length
        });
    } catch (error) {
        console.error("Transfer count query failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve transfer count."
        });
    }
});

// Retrieve any batch stored on the Fabric ledger.
router.get("/:batchId", async (req, res) => {
    let gateway;

    try {
        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);

        const result = await contract.evaluateTransaction(
            "ReadBatch",
            req.params.batchId
        );

        res.json(JSON.parse(Buffer.from(result).toString("utf8")));
    } catch (error) {
        console.error("Batch query failed:", error.message);

        const notFound =
            error.message.toLowerCase().includes("does not exist") ||
            error.message.toLowerCase().includes("not found");

        res.status(notFound ? 404 : 500).json({
            error: notFound
                ? "Batch not found on the Fabric ledger."
                : "Unable to retrieve batch from Fabric."
        });
    } finally {
        if (gateway) gateway.close();
    }
});

module.exports = router;
