const fs = require("fs");
const path = require("path");

const sessionsDirectory = path.join(__dirname, "../data/sessions");
const SESSION_TIMEOUT = 30 * 60 * 1000;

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
        registeredBatches: [],
        custodyTransfers: [],
        organizations: [],
        events: []
    };
}

function saveActivity(sessionId, activity) {
    fs.mkdirSync(sessionsDirectory, { recursive: true });

    const activityPath = getActivityPath(sessionId);
    const temporaryPath = `${activityPath}.${process.pid}.tmp`;

    fs.writeFileSync(
        temporaryPath,
        JSON.stringify(activity, null, 2)
    );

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

    const lastActivity = Date.parse(activity.lastActivityAt || "");

    if (
        !Number.isFinite(lastActivity) ||
        Date.now() - lastActivity >= SESSION_TIMEOUT
    ) {
        activity = createEmptyActivity();
    } else {
        activity.organizations ??= [];
        activity.events ??= [];
        activity.registeredBatches ??= [];
        activity.custodyTransfers ??= [];
        activity.lastActivityAt = new Date().toISOString();
    }

    saveActivity(sessionId, activity);
    return activity;
}

function recordBatch(sessionId, batchId, productName, origin) {
    const activity = readActivity(sessionId);
    const recordedAt = new Date().toISOString();

    activity.registeredBatches.push({
        batchId,
        productName,
        origin,
        recordedAt
    });

    activity.events.push({
        type: "batch_registered",
        title: "Batch registered",
        batchId,
        description: productName,
        recordedAt
    });

    saveActivity(sessionId, activity);
}

function recordTransfer(
    sessionId,
    batchId,
    previousCustodian,
    newCustodian,
    notes
) {
    const activity = readActivity(sessionId);
    const recordedAt = new Date().toISOString();

    activity.custodyTransfers.push({
        batchId,
        previousCustodian,
        newCustodian,
        notes,
        recordedAt
    });

    activity.events.push({
        type: "custody_transferred",
        title: "Custody transferred",
        batchId,
        previousCustodian,
        newCustodian,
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
    recordBatch,
    recordTransfer,
    recordOrganization
};
