require("dotenv").config();

const express = require("express");
const path = require("path");
const sessionMiddleware = require("./services/session");

const batchRoutes = require("./routes/batches");
const organizationRoutes = require("./routes/organizations");
const activityRoutes = require("./routes/activity");

const app = express();
const PORT = 3000;

app.use(express.json());

app.use(express.static(path.join(__dirname, "../frontend")));

// Establish a signed anonymous browser session for API requests.
app.use("/api", sessionMiddleware);

app.get("/api/health", (req, res) => {
    res.json({
        status: "ok",
        application: "Routenyll",
        fabric: "connected"
    });
});

app.use("/api/batches", batchRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/activity", activityRoutes);

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Routenyll running at http://localhost:${PORT}`);
});
