const express = require("express");
const requireAdvancedMode = require("../middleware/requireAdvancedMode");
const {
    readActivity,
    upsertBatchMetadata,
    recordQualityInspection,
    recordShipment,
    updateShipment
} = require("../services/activity");

const router = express.Router();

const SHIPMENT_STATUSES = [
    "Planned",
    "In Transit",
    "Delivered",
    "Delayed",
    "Cancelled"
];

router.use(requireAdvancedMode);

function ownsBatch(sessionId, batchId) {
    return readActivity(sessionId).registeredBatches.some(
        batch => batch.batchId === batchId
    );
}

function validText(value, maxLength = 200) {
    return typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLength;
}

function getErrorStatus(error) {
    return error.message === "Advanced Mode is required." ? 403 : 500;
}

// Overview of Advanced Mode records for this browser session.
router.get("/", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        res.json({
            metadata: activity.batchMetadata,
            inspections: activity.qualityInspections,
            shipments: activity.shipments,
            recentEvents: [...activity.advancedEvents]
                .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))
                .slice(0, 10)
        });
    } catch (error) {
        console.error("Advanced overview failed:", error.message);
        res.status(500).json({ error: "Unable to retrieve Advanced Mode data." });
    }
});

// Update expanded metadata for a session-owned batch.
router.put("/batches/:batchId/metadata", (req, res) => {
    const { batchId } = req.params;
    const {
        expiryDate = "",
        lotReference = "",
        storageRequirements = "",
        description = ""
    } = req.body || {};

    if (!ownsBatch(req.sessionId, batchId)) {
        return res.status(404).json({ error: "Batch not found in this workspace." });
    }

    if (
        typeof expiryDate !== "string" ||
        typeof lotReference !== "string" ||
        lotReference.length > 100 ||
        typeof storageRequirements !== "string" ||
        storageRequirements.length > 200 ||
        typeof description !== "string" ||
        description.length > 1000
    ) {
        return res.status(400).json({ error: "Invalid batch metadata." });
    }

    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
        return res.status(400).json({ error: "Expiry date must use YYYY-MM-DD." });
    }

    try {
        const metadata = upsertBatchMetadata(req.sessionId, batchId, {
            expiryDate,
            lotReference: lotReference.trim(),
            storageRequirements: storageRequirements.trim(),
            description: description.trim()
        });

        res.json({ metadata });
    } catch (error) {
        console.error("Batch metadata update failed:", error.message);
        res.status(getErrorStatus(error)).json({ error: "Unable to update batch metadata." });
    }
});

// Record a quality inspection for a session-owned batch.
router.post("/batches/:batchId/inspections", (req, res) => {
    const { batchId } = req.params;
    const { inspectionDate, inspector, result, notes = "" } = req.body || {};

    if (!ownsBatch(req.sessionId, batchId)) {
        return res.status(404).json({ error: "Batch not found in this workspace." });
    }

    if (
        typeof inspectionDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(inspectionDate) ||
        !validText(inspector, 120) ||
        !["Passed", "Failed", "Conditional"].includes(result) ||
        typeof notes !== "string" ||
        notes.length > 1000
    ) {
        return res.status(400).json({ error: "Invalid quality inspection details." });
    }

    try {
        const inspection = recordQualityInspection(req.sessionId, {
            batchId,
            inspectionDate,
            inspector: inspector.trim(),
            result,
            notes: notes.trim()
        });

        res.status(201).json({ inspection });
    } catch (error) {
        console.error("Quality inspection failed:", error.message);
        res.status(getErrorStatus(error)).json({ error: "Unable to record quality inspection." });
    }
});

// List shipments belonging to this browser session.
router.get("/shipments", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);
        res.json({ shipments: activity.shipments });
    } catch (error) {
        res.status(500).json({ error: "Unable to retrieve shipments." });
    }
});

// Create a shipment for a session-owned batch.
router.post("/shipments", (req, res) => {
    const {
        batchId,
        carrier,
        trackingReference,
        origin,
        destination
    } = req.body || {};

    if (!validText(batchId, 100) || !ownsBatch(req.sessionId, batchId)) {
        return res.status(404).json({ error: "Batch not found in this workspace." });
    }

    if (
        !validText(carrier, 120) ||
        !validText(trackingReference, 120) ||
        !validText(origin, 200) ||
        !validText(destination, 200)
    ) {
        return res.status(400).json({ error: "Invalid shipment details." });
    }

    try {
        const shipment = recordShipment(req.sessionId, {
            batchId,
            carrier: carrier.trim(),
            trackingReference: trackingReference.trim(),
            origin: origin.trim(),
            destination: destination.trim(),
            status: "Planned"
        });

        res.status(201).json({ shipment });
    } catch (error) {
        console.error("Shipment creation failed:", error.message);
        res.status(getErrorStatus(error)).json({ error: "Unable to create shipment." });
    }
});

// Update only the shipment status.
router.patch("/shipments/:shipmentId/status", (req, res) => {
    const { shipmentId } = req.params;
    const { status } = req.body || {};

    if (!SHIPMENT_STATUSES.includes(status)) {
        return res.status(400).json({ error: "Invalid shipment status." });
    }

    try {
        const activity = readActivity(req.sessionId);
        const existing = activity.shipments.find(
            shipment => shipment.id === shipmentId
        );

        if (!existing) {
            return res.status(404).json({ error: "Shipment not found." });
        }

        const shipment = updateShipment(req.sessionId, shipmentId, { status });
        res.json({ shipment });
    } catch (error) {
        console.error("Shipment update failed:", error.message);
        res.status(getErrorStatus(error)).json({ error: "Unable to update shipment." });
    }
});

// Advanced audit history, separate from Standard Mode transaction history.
router.get("/audit", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);
        const events = [...activity.advancedEvents].sort(
            (a, b) => new Date(b.recordedAt) - new Date(a.recordedAt)
        );

        res.json({ events });
    } catch (error) {
        res.status(500).json({ error: "Unable to retrieve Advanced audit history." });
    }
});

// Session-scoped operational analytics.
router.get("/analytics", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        const inspections = activity.qualityInspections;
        const shipments = activity.shipments;

        res.json({
            totalBatches: activity.registeredBatches.length,
            batchesWithMetadata: activity.batchMetadata.length,
            totalInspections: inspections.length,
            passedInspections: inspections.filter(item => item.result === "Passed").length,
            failedInspections: inspections.filter(item => item.result === "Failed").length,
            conditionalInspections: inspections.filter(item => item.result === "Conditional").length,
            totalShipments: shipments.length,
            shipmentsByStatus: Object.fromEntries(
                SHIPMENT_STATUSES.map(status => [
                    status,
                    shipments.filter(item => item.status === status).length
                ])
            )
        });
    } catch (error) {
        res.status(500).json({ error: "Unable to retrieve operational analytics." });
    }
});

module.exports = router;
