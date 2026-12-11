const express = require("express");
const crypto = require("crypto");
const {
    readActivity,
    recordOrganization
} = require("../services/activity");

const router = express.Router();

// Retrieve organizations created during this browser session.
router.get("/", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        res.json({
            count: activity.organizations.length,
            organizations: activity.organizations
        });
    } catch (error) {
        console.error("Organization query failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve organizations."
        });
    }
});

// Register an organization for this browser session.
router.post("/", (req, res) => {
    try {
        const { name, mspId, country } = req.body;

        if (
            typeof name !== "string" ||
            !name.trim() ||
            typeof mspId !== "string" ||
            !mspId.trim()
        ) {
            return res.status(400).json({
                error: "Organization name and MSP ID are required."
            });
        }

        const activity = readActivity(req.sessionId);

        const duplicate = activity.organizations.some(
            organization =>
                organization.mspId.toLowerCase() ===
                mspId.trim().toLowerCase()
        );

        if (duplicate) {
            return res.status(409).json({
                error: "An organization with this MSP ID already exists."
            });
        }

        const organization = recordOrganization(req.sessionId, {
            id: crypto.randomUUID(),
            name: name.trim(),
            mspId: mspId.trim(),
            country: typeof country === "string" ? country.trim() : ""
        });

        const updatedActivity = readActivity(req.sessionId);

        res.status(201).json({
            message: "Organization registered successfully.",
            organization,
            count: updatedActivity.organizations.length
        });
    } catch (error) {
        console.error("Organization registration failed:", error.message);
        res.status(500).json({
            error: "Unable to register organizations."
        });
    }
});

module.exports = router;
