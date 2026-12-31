const express = require("express");
const {
    getAdvancedMode,
    setAdvancedMode,
    recordAdvancedModeActivity,
    resetActivity
} = require("../services/activity");

const router = express.Router();

router.get("/", (req, res) => {
    try {
        res.json({
            advancedModeEnabled: getAdvancedMode(req.sessionId)
        });
    } catch (error) {
        console.error("Settings retrieval failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve settings."
        });
    }
});

router.patch("/advanced-mode", (req, res) => {
    try {
        const { enabled } = req.body;

        if (typeof enabled !== "boolean") {
            return res.status(400).json({
                error: "Advanced Mode must be true or false."
            });
        }

        setAdvancedMode(req.sessionId, enabled);

        res.json({
            advancedModeEnabled: enabled
        });
    } catch (error) {
        console.error("Settings update failed:", error.message);
        res.status(500).json({
            error: "Unable to update settings."
        });
    }
});

router.post("/advanced-mode/activity", (req, res) => {
    try {
        const active = recordAdvancedModeActivity(req.sessionId);
        res.json({ advancedModeEnabled: active });
    } catch (error) {
        console.error("Advanced Mode activity update failed:", error.message);
        res.status(500).json({
            error: "Unable to update Advanced Mode activity."
        });
    }
});

router.post("/reset-demo", (req, res) => {
    try {
        const activity = resetActivity(req.sessionId);

        res.json({
            success: true,
            advancedModeEnabled: activity.advancedModeEnabled
        });
    } catch (error) {
        console.error("Demo reset failed:", error.message);
        res.status(500).json({
            error: "Unable to reset the demonstration workspace."
        });
    }
});

module.exports = router;
