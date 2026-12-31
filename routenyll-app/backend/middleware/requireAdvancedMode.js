const { getAdvancedMode } = require("../services/activity");

function requireAdvancedMode(req, res, next) {
    try {
        if (getAdvancedMode(req.sessionId) !== true) {
            return res.status(403).json({
                error: "This feature requires Advanced Mode."
            });
        }

        next();
    } catch (error) {
        console.error("Advanced Mode authorization failed:", error.message);

        return res.status(500).json({
            error: "Unable to verify Advanced Mode access."
        });
    }
}

module.exports = requireAdvancedMode;
