const fs = require("fs");
const path = require("path");

const sessionsDirectory = path.join(__dirname, "../data/sessions");

function getActivityPath(sessionId) {
    if (
        typeof sessionId !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(sessionId)
    ) {
        throw new Error("Invalid session ID.");
    }

    return path.join(sessionsDirectory, `${sessionId}.json`);
}

function createEmptyActivity() {
    return {
        lastActivityAt: new Date().toISOString(),
        advancedModeEnabled: false,
        advancedModeLastActiveAt: null,
        registeredBatches: [],
        custodyTransfers: [],
        organizations: [],
        events: [],
        batchMetadata: [],
        qualityInspections: [],
        shipments: [],
        advancedEvents: []
    };
}

function saveActivity(sessionId, activity) {
    fs.mkdirSync(sessionsDirectory, { recursive: true });

    const activityPath = getActivityPath(sessionId);
    const temporaryPath = `${activityPath}.${process.pid}.tmp`;

    fs.writeFileSync(temporaryPath, JSON.stringify(activity, null, 2));
    fs.renameSync(temporaryPath, activityPath);
}

function readActivity(sessionId) {
    const activityPath = getActivityPath(sessionId);

    if (!fs.existsSync(activityPath)) {
        const activity = createEmptyActivity();
        saveActivity(sessionId, activity);
        return activity;
    }

    let activity;

    try {
        activity = JSON.parse(fs.readFileSync(activityPath, "utf8"));
    } catch {
        activity = createEmptyActivity();
        saveActivity(sessionId, activity);
        return activity;
    }

    activity.organizations ??= [];
    activity.events ??= [];
    activity.batchMetadata ??= [];
    activity.qualityInspections ??= [];
    activity.shipments ??= [];
    activity.advancedEvents ??= [];
    activity.registeredBatches ??= [];
    activity.custodyTransfers ??= [];
    activity.advancedModeEnabled ??= false;
    activity.lastActivityAt = new Date().toISOString();

    saveActivity(sessionId, activity);
    return activity;
}

function getAdvancedMode(sessionId) {
    const activityPath = getActivityPath(sessionId);

    if (!fs.existsSync(activityPath)) return false;

    const activity = JSON.parse(fs.readFileSync(activityPath, "utf8"));

    if (activity.advancedModeEnabled !== true) return false;

    const lastActive = Date.parse(activity.advancedModeLastActiveAt || 0);

    if (!lastActive || Date.now() - lastActive >= 30 * 60 * 1000) {
        activity.advancedModeEnabled = false;
        activity.advancedModeLastActiveAt = null;
        saveActivity(sessionId, activity);
        return false;
    }

    return true;
}

function recordAdvancedModeActivity(sessionId) {
    const activityPath = getActivityPath(sessionId);
    if (!fs.existsSync(activityPath)) return false;

    const activity = JSON.parse(fs.readFileSync(activityPath, "utf8"));
    if (activity.advancedModeEnabled !== true) return false;

    const lastActive = Date.parse(activity.advancedModeLastActiveAt || 0);

    if (!lastActive || Date.now() - lastActive >= 30 * 60 * 1000) {
        activity.advancedModeEnabled = false;
        activity.advancedModeLastActiveAt = null;
        saveActivity(sessionId, activity);
        return false;
    }

    activity.advancedModeLastActiveAt = new Date().toISOString();
    saveActivity(sessionId, activity);
    return true;
}

function setAdvancedMode(sessionId, enabled) {
    if (typeof enabled !== "boolean") {
        throw new Error("Advanced Mode setting must be a boolean.");
    }

    const activity = readActivity(sessionId);
    activity.advancedModeEnabled = enabled;
    activity.advancedModeLastActiveAt = enabled ? new Date().toISOString() : null;
    saveActivity(sessionId, activity);

    return enabled;
}

function recordBatch(sessionId, batchId, productName, origin, originOrgId, originOrgName) {
    const activity = readActivity(sessionId);
    const recordedAt = new Date().toISOString();

    activity.registeredBatches.push({
        batchId,
        productName,
        origin,
        originOrgId,
        originOrgName,
        recordedAt
    });

    activity.events.push({
        type: "batch_registered",
        title: "Batch registered",
        batchId,
        description: `${productName} · Origin manufacturer: ${originOrgName}`,
        recordedAt
    });

    saveActivity(sessionId, activity);
}

function recordTransfer(
    sessionId,
    batchId,
    previousCustodianOrgId,
    previousCustodianOrgName,
    newCustodianOrgId,
    newCustodianOrgName,
    notes
) {
    const activity = readActivity(sessionId);
    const recordedAt = new Date().toISOString();

    activity.custodyTransfers.push({
        batchId,
        previousCustodianOrgId,
        previousCustodianOrgName,
        newCustodianOrgId,
        newCustodianOrgName,
        notes,
        recordedAt
    });

    activity.events.push({
        type: "custody_transferred",
        title: "Custody transferred",
        batchId,
        previousCustodianOrgId,
        previousCustodianOrgName,
        newCustodianOrgId,
        newCustodianOrgName,
        description: notes,
        recordedAt
    });

    saveActivity(sessionId, activity);
}

function recordOrganization(sessionId, organization) {
    const activity = readActivity(sessionId);
    const recordedAt = new Date().toISOString();

    const savedOrganization = {
        ...organization,
        createdAt: recordedAt
    };

    activity.organizations.push(savedOrganization);

    activity.events.push({
        type: "organization_registered",
        title: "Organization added",
        description: savedOrganization.name,
        recordedAt
    });

    saveActivity(sessionId, activity);
    return savedOrganization;
}

module.exports = {
    readActivity,
    getAdvancedMode,
    setAdvancedMode,
    recordAdvancedModeActivity,
    recordBatch,
    recordTransfer,
    recordOrganization
};

function requireAdvancedMode(sessionId) {
    if (!getAdvancedMode(sessionId)) {
        throw new Error("Advanced Mode is required.");
    }
}

function appendAdvancedEvent(activity, event) {
    const savedEvent = {
        ...event,
        id: require("crypto").randomUUID(),
        recordedAt: new Date().toISOString()
    };

    activity.advancedEvents.push(savedEvent);
    return savedEvent;
}

function recordAdvancedEvent(sessionId, event) {
    requireAdvancedMode(sessionId);

    const activity = readActivity(sessionId);
    const savedEvent = appendAdvancedEvent(activity, event);
    saveActivity(sessionId, activity);

    return savedEvent;
}

function upsertBatchMetadata(sessionId, batchId, metadata) {
    requireAdvancedMode(sessionId);

    const activity = readActivity(sessionId);
    const index = activity.batchMetadata.findIndex(
        item => item.batchId === batchId
    );
    const now = new Date().toISOString();

    const saved = {
        ...(index >= 0 ? activity.batchMetadata[index] : {}),
        ...metadata,
        batchId,
        updatedAt: now
    };

    if (index >= 0) {
        activity.batchMetadata[index] = saved;
    } else {
        activity.batchMetadata.push({
            ...saved,
            createdAt: now
        });
    }

    appendAdvancedEvent(activity, {
        type: "batch_metadata_updated",
        batchId,
        title: "Batch metadata updated"
    });

    saveActivity(sessionId, activity);
    return saved;
}

function recordQualityInspection(sessionId, inspection) {
    requireAdvancedMode(sessionId);

    const activity = readActivity(sessionId);
    const saved = {
        ...inspection,
        id: require("crypto").randomUUID(),
        recordedAt: new Date().toISOString()
    };

    activity.qualityInspections.push(saved);

    appendAdvancedEvent(activity, {
        type: "quality_inspection_recorded",
        batchId: saved.batchId,
        title: "Quality inspection recorded"
    });

    saveActivity(sessionId, activity);
    return saved;
}

function recordShipment(sessionId, shipment) {
    requireAdvancedMode(sessionId);

    const activity = readActivity(sessionId);
    const now = new Date().toISOString();
    const saved = {
        ...shipment,
        id: require("crypto").randomUUID(),
        createdAt: now,
        updatedAt: now
    };

    activity.shipments.push(saved);

    appendAdvancedEvent(activity, {
        type: "shipment_created",
        batchId: saved.batchId,
        title: "Shipment created"
    });

    saveActivity(sessionId, activity);
    return saved;
}

function updateShipment(sessionId, shipmentId, updates) {
    requireAdvancedMode(sessionId);

    const activity = readActivity(sessionId);
    const shipment = activity.shipments.find(
        item => item.id === shipmentId
    );

    if (!shipment) return null;

    Object.assign(shipment, updates, {
        updatedAt: new Date().toISOString()
    });

    appendAdvancedEvent(activity, {
        type: "shipment_updated",
        batchId: shipment.batchId,
        title: "Shipment updated"
    });

    saveActivity(sessionId, activity);
    return shipment;
}

module.exports = {
    readActivity,
    getAdvancedMode,
    setAdvancedMode,
    recordAdvancedModeActivity,
    recordBatch,
    recordTransfer,
    recordOrganization,
    recordAdvancedEvent,
    upsertBatchMetadata,
    recordQualityInspection,
    recordShipment,
    updateShipment
};

function resetActivity(sessionId) {
    const currentActivity = readActivity(sessionId);
    const activity = createEmptyActivity();

    activity.advancedModeEnabled = currentActivity.advancedModeEnabled;
    activity.advancedModeLastActiveAt = currentActivity.advancedModeLastActiveAt || null;

    saveActivity(sessionId, activity);

    return activity;
}

module.exports.resetActivity = resetActivity;
