const express = require("express");
const { readActivity } = require("../services/activity");

const router = express.Router();

router.get("/", (req, res) => {
    try {
        const activity = readActivity(req.sessionId);

        const events = [...activity.events].sort(
            (a, b) => new Date(b.recordedAt) - new Date(a.recordedAt)
        );

        res.json(events);
    } catch (error) {
        console.error("Activity query failed:", error.message);
        res.status(500).json({
            error: "Unable to retrieve session activity."
        });
    }
});

module.exports = router;
