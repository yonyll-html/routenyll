const express = require("express");
const crypto = require("crypto");
const { connectToFabric } = require("../services/fabric");
const {
    readActivity,
    recordOrganization
} = require("../services/activity");

const router = express.Router();

const CHANNEL = "mychannel";
const CONTRACT = "routenyll";
const VALID_TYPES = ["Manufacturer", "Distributor", "Market"];

function parseResult(result) {
    const text = Buffer.from(result || []).toString("utf8").trim();

    if (!text) return null;

    try {
        return JSON.parse(text);
    } catch {
        throw new Error("Chaincode returned invalid JSON: " + text.slice(0, 200));
    }
}

function publicOrganization(org) {
    return {
        id: org.id,
        name: org.name,
        country: org.country || "",
        orgType: org.orgType,
        createdAt: org.createdAt || "",
        updatedAt: org.updatedAt || ""
    };
}

function validateOrganization(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const country = typeof body.country === "string" ? body.country.trim() : "";
    const orgType = typeof body.orgType === "string" ? body.orgType.trim() : "";

    if (!name) {
        return { error: "Organization name is required." };
    }

    if (!VALID_TYPES.includes(orgType)) {
        return {
            error: "Organization type must be Manufacturer, Distributor, or Market."
        };
    }

    return { name, country, orgType };
}

async function withContract(callback) {
    const gateway = connectToFabric();

    try {
        const network = gateway.getNetwork(CHANNEL);
        const contract = network.getContract(CONTRACT);
        return await callback(contract);
    } finally {
        gateway.close();
    }
}

// Each browser session sees only organizations it owns.
router.get("/", async (req, res) => {
    try {
        const activity = readActivity(req.sessionId);
        const ownedIds = new Set(
            activity.organizations.map(org => String(org.id))
        );

        const organizations = await withContract(async contract => {
            const result = await contract.evaluateTransaction("GetAllOrganizations");
            const parsed = parseResult(result);

            if (parsed === null) return [];

            if (!Array.isArray(parsed)) {
                throw new Error("Unexpected GetAllOrganizations response.");
            }

            return parsed
                .filter(org => ownedIds.has(String(org.id)))
                .map(publicOrganization);
        });

        res.json({
            count: organizations.length,
            organizations
        });
    } catch (error) {
        console.error("Organization query failed:", error);
        res.status(500).json({ error: "Unable to retrieve organizations." });
    }
});

// New organizations are assigned to the creating browser session.
router.post("/", async (req, res) => {
    const validated = validateOrganization(req.body || {});

    if (validated.error) {
        return res.status(400).json({ error: validated.error });
    }

    const organization = {
        id: crypto.randomUUID(),
        ...validated
    };

    try {
        await withContract(contract =>
            contract.submitTransaction(
                "UpsertOrganization",
                JSON.stringify(organization)
            )
        );

        recordOrganization(req.sessionId, organization);

        res.status(201).json({
            message: "Organization registered on the Fabric ledger.",
            organization: publicOrganization(organization)
        });
    } catch (error) {
        console.error("Organization registration failed:", error);
        const duplicate = /already exists/i.test(error.message);

        res.status(duplicate ? 409 : 500).json({
            error: duplicate
                ? "An organization with this name already exists."
                : "Unable to register organization."
        });
    }
});

// Only the session that created an organization may update it.
router.put("/:id", async (req, res) => {
    try {
        const activity = readActivity(req.sessionId);
        const ownsOrganization = activity.organizations.some(
            org => String(org.id) === String(req.params.id)
        );

        if (!ownsOrganization) {
            return res.status(404).json({ error: "Organization not found." });
        }

        const validated = validateOrganization(req.body || {});

        if (validated.error) {
            return res.status(400).json({ error: validated.error });
        }

        const updated = await withContract(async contract => {
            const existingResult = await contract.evaluateTransaction(
                "ReadOrganization",
                req.params.id
            );

            const existing = parseResult(existingResult);

            if (!existing) {
                throw new Error("Organization does not exist.");
            }

            const organization = {
                id: existing.id,
                ...validated,
                createdAt: existing.createdAt || ""
            };

            await contract.submitTransaction(
                "UpsertOrganization",
                JSON.stringify(organization)
            );

            return organization;
        });

        res.json({
            message: "Organization updated on the Fabric ledger.",
            organization: publicOrganization(updated)
        });
    } catch (error) {
        console.error("Organization update failed:", error);
        const missing = /does not exist/i.test(error.message);
        const duplicate = /already exists/i.test(error.message);

        res.status(missing ? 404 : duplicate ? 409 : 500).json({
            error: missing
                ? "Organization not found."
                : duplicate
                    ? "An organization with this name already exists."
                    : "Unable to update organization."
        });
    }
});

module.exports = router;
