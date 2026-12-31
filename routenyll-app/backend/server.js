require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const sessionMiddleware = require("./services/session");
const { connectToFabric } = require("./services/fabric");

const batchRoutes = require("./routes/batches");
const organizationRoutes = require("./routes/organizations");
const activityRoutes = require("./routes/activity");
const settingsRoutes = require("./routes/settings");
const advancedRoutes = require("./routes/advanced");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

app.use(express.static(path.join(__dirname, "../frontend")));

// Establish a signed anonymous browser session for API requests.
app.use("/api", sessionMiddleware);

app.get("/api/health", async (req, res) => {
    let gateway;

    try {
        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);
        const result = await contract.evaluateTransaction("GetAllBatches");
        const batches = JSON.parse(Buffer.from(result).toString("utf8"));

        if (!Array.isArray(batches)) {
            throw new Error("Unexpected ledger response.");
        }

        const organizationsDirectory = path.resolve(
            __dirname,
            "../../fabric-samples/test-network/organizations/peerOrganizations"
        );

        const organizations = fs.existsSync(organizationsDirectory)
            ? fs.readdirSync(organizationsDirectory).filter(
                name => name.endsWith(".example.com")
            )
            : [];

        res.json({
            status: "ok",
            application: "Routenyll",
            fabric: "connected",
            batchCount: batches.length,
            organizations: organizations.length
        });
    } catch (error) {
        console.error("Fabric health check failed:", error.message);

        res.status(503).json({
            status: "error",
            application: "Routenyll",
            fabric: "disconnected",
            error: "Unable to verify the Fabric ledger."
        });
    } finally {
        if (gateway) gateway.close();
    }
});

app.use("/api/batches", batchRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/activity", activityRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/advanced", advancedRoutes);

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Routenyll running at http://localhost:${PORT}`);
});
