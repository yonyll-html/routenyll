const pageView = document.getElementById("page-view");
const pageTitles = {
    overview: "Overview",
    batches: "Batches",
    transfers: "Transfers",
    activity: "History",
    organizations: "Organizations",
    settings: "Settings",
    shipments: "Shipments",
    analytics: "Analytics",
    audit: "Audit log"
};

let currentPage = "overview";
let selectedBatchId = null;
let cachedBatches = [];
let cachedOrganizations = [];

const organizationVisibility = window.RoutenyllOrganizationVisibility;
let cachedEvents = [];

const advancedModeKey = "routenyll-advanced-mode";
let advancedModeEnabled = false;

function isAdvancedModeEnabled() {
    return advancedModeEnabled;
}

function applyAdvancedMode(enabled) {
    advancedModeEnabled = enabled;
    localStorage.setItem(advancedModeKey, String(enabled));
    document.documentElement.dataset.theme = enabled ? "advanced" : "standard";

    const navMenu = document.querySelector(".nav-menu");
    if (navMenu && !navMenu.querySelector("[data-advanced-nav]")) {
        navMenu.insertAdjacentHTML("beforeend", `
            <a href="#shipments" class="nav-link" data-page="shipments" data-advanced-nav style="display:none"><span>Shipments</span></a>
            <a href="#analytics" class="nav-link" data-page="analytics" data-advanced-nav style="display:none"><span>Analytics</span></a>
            <a href="#audit" class="nav-link" data-page="audit" data-advanced-nav style="display:none"><span>Audit log</span></a>
        `);
    }

    document.querySelectorAll("[data-advanced-nav]").forEach(link => {
        link.style.display = enabled ? "flex" : "none";
    });

    const advancedTutorialSettings = document.getElementById("advanced-tutorial-settings");
    if (advancedTutorialSettings) {
        advancedTutorialSettings.hidden = !enabled;
    }

    document.querySelectorAll('[data-action="toggle-advanced-mode"]').forEach(button => {
        button.textContent = enabled ? "Turn off Advanced Mode" : "Turn on Advanced Mode";
        button.setAttribute("aria-pressed", String(enabled));
    });

    if (!enabled && ["shipments", "analytics", "audit"].includes(currentPage)) {
        navigate("overview");
    }
}

async function loadAdvancedMode() {
    const settings = await api("/api/settings");
    applyAdvancedMode(settings.advancedModeEnabled === true);
}

async function toggleAdvancedMode() {
    const button = document.querySelector('[data-action="toggle-advanced-mode"]');
    const enabled = !isAdvancedModeEnabled();

    if (button) {
        button.disabled = true;
        button.textContent = "Saving...";
    }

    try {
        const settings = await api("/api/settings/advanced-mode", {
            method: "PATCH",
            body: JSON.stringify({ enabled })
        });

        applyAdvancedMode(settings.advancedModeEnabled === true);

        if (settings.advancedModeEnabled === true) {
            handleAdvancedModeTutorialTrigger();
        }
    } catch (error) {
        alert(`Could not update Advanced Mode: ${error.message}`);
    } finally {
        document.querySelectorAll('[data-action="toggle-advanced-mode"]').forEach(item => {
            item.disabled = false;
            item.textContent = isAdvancedModeEnabled()
                ? "Turn off Advanced Mode"
                : "Turn on Advanced Mode";
            item.setAttribute("aria-pressed", String(isAdvancedModeEnabled()));
        });
    }
}

let lastAdvancedActivityPing = 0;

async function pingAdvancedModeActivity() {
    if (!advancedModeEnabled) return;

    const now = Date.now();
    if (now - lastAdvancedActivityPing < 30000) return;

    lastAdvancedActivityPing = now;

    try {
        const result = await api("/api/settings/advanced-mode/activity", {
            method: "POST"
        });

        if (result.advancedModeEnabled !== true) {
            applyAdvancedMode(false);
        }
    } catch (error) {
        console.warn("Advanced Mode activity update failed:", error);
    }
}

async function checkAdvancedModeExpiry() {
    if (!advancedModeEnabled) return;

    try {
        const settings = await api("/api/settings");

        if (settings.advancedModeEnabled !== true) {
            applyAdvancedMode(false);
        }
    } catch (error) {
        console.warn("Advanced Mode expiry check failed:", error);
    }
}

setInterval(checkAdvancedModeExpiry, 30000);

// Use Standard Mode until the server restores this browser's saved setting.
document.documentElement.dataset.theme = "standard";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

async function api(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        cache: "no-store",
        ...options,
        headers: {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });

    const text = await response.text();
    let data = {};

    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status}).`);
    }

    return data;
}

function formatDate(value) {
    if (!value) return "Time not recorded";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "Time not recorded"
        : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function plural(count, word, many = `${word}s`) {
    return `${count} ${count === 1 ? word : many}`;
}

function pageHeader(title, description, action = "", hero = false) {
    return `
        <header class="page-heading${hero ? " hero" : ""}">
            <div>
                <h1>${escapeHTML(title)}</h1>
                ${description ? `<p>${escapeHTML(description)}</p>` : ""}
            </div>
            ${action}
        </header>`;
}

function sectionHeading(title, description = "") {
    return `<div class="section-heading"><h2>${escapeHTML(title)}</h2>${description ? `<p>${escapeHTML(description)}</p>` : ""}</div>`;
}

function emptyState(title, description) {
    return `<div class="empty-state"><strong>${escapeHTML(title)}</strong>${description ? `<p>${escapeHTML(description)}</p>` : ""}</div>`;
}

function errorState(error) {
    return `<div class="notice-error" role="alert">${escapeHTML(error)}</div>`;
}

const registerButton = `<button class="primary-button" data-action="register">Register batch</button>`;

// Origin, then every holder this session knows about, ending with the current one.
function batchStops(batch) {
    const transfers = cachedEvents
        .filter(event => event.type === "custody_transferred" && event.batchId === batch.batchId)
        .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
    const current = cachedOrganizations.find(
        org => String(org.id) === String(batch.currentCustodianOrgId)
    );
    const holders = transfers.length
        ? [transfers[0].previousCustodianOrgName, ...transfers.map(t => t.newCustodianOrgName)]
            .map(name => name || "Unknown")
        : [];
    const holder = current?.name || holders.at(-1) || batch.currentCustodian || "Unknown";
    if (holders.at(-1) !== holder) holders.push(holder);

    return [
        { name: batch.origin || "Unknown", role: "Origin" },
        ...holders.map((name, index) => ({
            name,
            role: index === holders.length - 1 ? "Holds it now" : "Held it",
            here: index === holders.length - 1
        }))
    ];
}

function batchList(batches) {
    if (!batches.length) {
        return `<div class="empty-state">
            <strong>No batches yet</strong>
            <p>Add a manufacturer under Organizations, then register your first batch.</p>
        </div>`;
    }

    return `<ul class="batch-list">${batches.map(batch => `
        <li class="batch">
            <span class="ledger-stamp">On ledger</span>
            <div class="batch-title">
                <button class="batch-name" data-detail="${escapeHTML(batch.batchId)}">${escapeHTML(batch.productName)}</button>
                <span class="code">${escapeHTML(batch.batchId)}</span>
            </div>
            <hr class="tear">
            <ol class="route">${batchStops(batch).map(stop => `
                <li${stop.here ? ' class="here"' : ""}><strong>${escapeHTML(stop.name)}</strong><span>${stop.role}</span></li>`).join("")}
            </ol>
        </li>`).join("")}</ul>`;
}

async function restartDemoLocally() {
    const result = await api("/api/organizations");

    await api("/api/settings/reset-demo", {
        method: "POST"
    });

    organizationVisibility.hideCurrentOrganizations(result.organizations || []);

    selectedBatchId = null;

    document.getElementById("reset-demo-modal").hidden = true;
    await renderPage("overview");
}

async function loadWorkspaceData() {
    const [batches, organizations, events, health] = await Promise.all([
        api("/api/batches"),
        api("/api/organizations"),
        api("/api/activity"),
        api("/api/health")
    ]);

    cachedBatches = Array.isArray(batches.batches) ? batches.batches : [];
    cachedOrganizations = organizationVisibility.applyOrganizationVisibility(organizations.organizations || []);
    cachedEvents = Array.isArray(events) ? events : [];

    updateNetworkStatus(health.fabric === "connected");
    return { health };
}

function updateNetworkStatus(connected) {
    const label = document.getElementById("sidebar-network-status");
    const dot = document.getElementById("sidebar-status-dot");

    if (label) label.textContent = connected ? "Fabric connected" : "Fabric unavailable";
    if (dot) dot.className = `status-dot ${connected ? "ok" : "bad"}`;
}

function activityMarkup(events) {
    if (!events.length) {
        return emptyState("Nothing recorded yet", "Registrations and transfers will be listed here.");
    }

    return `<ul class="log">${events.map(event => {
        const description = event.type === "custody_transferred"
            ? `${event.batchId} moved from ${event.previousCustodianOrgName || "Unknown"} to ${event.newCustodianOrgName || "Unknown"}`
            : event.batchId
                ? `${event.batchId}: ${event.description || ""}`
                : event.description || "";

        return `
            <li>
                <strong>${escapeHTML(event.title || "Activity recorded")}</strong>
                ${description ? `<p>${escapeHTML(description)}</p>` : ""}
                <time>${escapeHTML(formatDate(event.recordedAt))}</time>
            </li>`;
    }).join("")}</ul>`;
}

async function renderOverview() {
    await loadWorkspaceData();
    const transfers = cachedEvents.filter(event => event.type === "custody_transferred").length;

    const stats = `<ul class="stat-chips">
        <li><strong>${cachedBatches.length}</strong><span>${plural(cachedBatches.length, "batch", "batches").split(" ")[1]}</span></li>
        <li><strong>${cachedOrganizations.length}</strong><span>${plural(cachedOrganizations.length, "organization").split(" ")[1]}</span></li>
        <li><strong>${transfers}</strong><span>${plural(transfers, "transfer").split(" ")[1]}</span></li>
    </ul>`;

    pageView.innerHTML = `
        ${pageHeader("Where your batches are", "", registerButton, true)}
        ${stats}
        ${batchList(cachedBatches.slice(0, 6))}
        ${cachedBatches.length > 6 ? `<p class="more"><a href="#batches" data-page="batches">See all ${cachedBatches.length} batches</a></p>` : ""}
        <section class="block">
            ${sectionHeading("Latest activity")}
            ${activityMarkup(cachedEvents.slice(0, 5))}
        </section>`;
}

async function renderBatches() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("Batches", "Batches registered in this session. Select a name to see its full record.", registerButton)}
        ${batchList(cachedBatches)}`;
}

function detailRows(rows) {
    return `<dl class="detail-list">${rows.map(([term, value]) =>
        `<div><dt>${escapeHTML(term)}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}</dl>`;
}

async function renderBatchDetails(batchId) {
    selectedBatchId = batchId;
    currentPage = "batches";
    document.title = "Batch details | Routenyll";

    document.querySelectorAll(".nav-link[data-page]").forEach(link => {
        link.classList.toggle("active", link.dataset.page === "batches");
    });

    pageView.innerHTML = `<p class="loading-state">Loading batch...</p>`;

    const batchResponse = await api(`/api/batches/${encodeURIComponent(batchId)}`);
    const batch = batchResponse.batch || batchResponse;

    let history = [];
    let historyError = "";

    try {
        const response = await api(`/api/batches/${encodeURIComponent(batchId)}/history`);
        history = Array.isArray(response.history)
            ? response.history
            : Array.isArray(response) ? response : [];
    } catch (error) {
        console.error("Batch history could not be loaded:", error);
        historyError = error.message;
    }

    let advancedData = { metadata: [], inspections: [] };

    if (isAdvancedModeEnabled()) {
        try {
            advancedData = await api("/api/advanced");
        } catch (error) {
            console.error("Advanced batch records could not be loaded:", error);
        }
    }

    const metadata = (advancedData.metadata || []).find(item => item.batchId === batchId) || {};
    const inspections = (advancedData.inspections || []).filter(item => item.batchId === batchId);

    pageView.innerHTML = `
        <p class="back-row"><a href="#batches" data-page="batches">Back to batches</a></p>
        ${pageHeader(batch.productName || "Batch", batch.batchId,
            `<button class="primary-button" data-transfer-batch="${escapeHTML(batch.batchId)}">Transfer custody</button>`)}

        <div class="split">
            <section>
                ${sectionHeading("Current record", "As stored on the ledger.")}
                ${detailRows([
                    ["Batch ID", batch.batchId],
                    ["Product", batch.productName],
                    ["Origin", batch.origin],
                    ["Current custodian", batch.currentCustodian || "Unknown"]
                ])}
            </section>
            <section>
                ${sectionHeading("Custody history", "Transfers returned by Fabric.")}
                ${historyError
                    ? errorState(`The batch loaded, but its custody history did not: ${historyError}`)
                    : history.length
                        ? `<ol class="timeline">${history.map(record => `
                            <li>
                                <strong>${escapeHTML(record.fromOrganization)} to ${escapeHTML(record.toOrganization)}</strong>
                                <p>${escapeHTML(record.notes || "No notes.")}</p>
                                <time>${escapeHTML(formatDate(record.timestamp))}</time>
                                <span class="code">${escapeHTML(record.transactionId || "")}</span>
                            </li>`).join("")}</ol>`
                        : emptyState("Not transferred yet", "Each handoff will appear here once it is on the ledger.")}
            </section>
        </div>

        ${isAdvancedModeEnabled() ? `
            <div class="split block">
                <section>
                    ${sectionHeading("Batch details", "Saved in this browser workspace, not on the ledger.")}
                    <form id="advanced-metadata-form">
                        <input type="hidden" name="batchId" value="${escapeHTML(batchId)}">
                        <label>Expiry date<input type="date" name="expiryDate" value="${escapeHTML(metadata.expiryDate || "")}"></label>
                        <label>Lot reference<input name="lotReference" maxlength="120" value="${escapeHTML(metadata.lotReference || "")}"></label>
                        <label>Storage requirements<textarea name="storageRequirements" rows="2" maxlength="1000">${escapeHTML(metadata.storageRequirements || "")}</textarea></label>
                        <label>Description<textarea name="description" rows="2" maxlength="1000">${escapeHTML(metadata.description || "")}</textarea></label>
                        <button class="primary-button" type="submit">Save details</button>
                    </form>
                </section>
                <section>
                    ${sectionHeading("Quality inspections", "Saved in this browser workspace, not on the ledger.")}
                    <form id="advanced-inspection-form">
                        <input type="hidden" name="batchId" value="${escapeHTML(batchId)}">
                        <label>Inspection date<input type="date" name="inspectionDate" required></label>
                        <label>Inspector<input name="inspector" required maxlength="120"></label>
                        <label>Result
                            <select name="result" required>
                                <option value="Passed">Passed</option>
                                <option value="Failed">Failed</option>
                                <option value="Conditional">Conditional</option>
                            </select>
                        </label>
                        <label>Notes<textarea name="notes" rows="2" maxlength="1000"></textarea></label>
                        <button class="primary-button" type="submit">Record inspection</button>
                    </form>
                    ${inspections.length ? `<ul class="log">${inspections.map(item => `
                        <li>
                            <strong>${escapeHTML(item.result)}, inspected by ${escapeHTML(item.inspector)}</strong>
                            <p>${escapeHTML(item.notes || "No notes.")}</p>
                            <time>Inspected ${escapeHTML(item.inspectionDate)}, recorded ${escapeHTML(formatDate(item.recordedAt))}</time>
                        </li>`).join("")}</ul>` : emptyState("No inspections yet", "Recorded results for this batch will appear here.")}
                </section>
            </div>` : ""}`;
}

async function renderTransfers() {
    await loadWorkspaceData();

    const options = cachedBatches.map(batch =>
        `<option value="${escapeHTML(batch.batchId)}">${escapeHTML(batch.batchId)}, ${escapeHTML(batch.productName)}</option>`
    ).join("");

    const distinctOrganizations = new Map();

    cachedOrganizations.forEach(org => {
        const orgId = String(org.id || "").trim();
        if (orgId) distinctOrganizations.set(orgId, org);
    });

    const hasTwoOrganizations = distinctOrganizations.size >= 2;
    const transfers = cachedEvents.filter(event => event.type === "custody_transferred");

    pageView.innerHTML = `
        ${pageHeader("Transfers", "Record a handoff from one organization to another.")}
        <div class="split form-first">
            <section>
                ${sectionHeading("New transfer")}
                ${cachedBatches.length ? `
                    <form id="transfer-form">
                        <label for="transfer-batch">Batch</label>
                        <select id="transfer-batch" name="batchId" required>${options}</select>

                        <label for="transfer-recipient">Receiving organization</label>
                        <select id="transfer-recipient" name="newCustodianOrgId" required disabled>
                            <option value="">Select a batch first</option>
                        </select>

                        <label for="transfer-notes">Handoff notes (optional)</label>
                        <textarea id="transfer-notes" name="notes" rows="3" maxlength="500"></textarea>

                        <p class="note" id="transfer-eligibility"></p>
                        <p class="form-message" id="transfer-message" role="status"></p>
                        <button class="primary-button" type="submit" id="submit-transfer" disabled>Transfer custody</button>
                    </form>` : emptyState("No batches to transfer", "Register a batch first.")}
            </section>
            <section>
                ${sectionHeading("Recent transfers")}
                ${transfers.length ? activityMarkup(transfers) : emptyState("No transfers yet", "Completed transfers will be listed here.")}
            </section>
        </div>`;

    const batchSelect = document.getElementById("transfer-batch");
    const recipientSelect = document.getElementById("transfer-recipient");
    const submitButton = document.getElementById("submit-transfer");
    const eligibility = document.getElementById("transfer-eligibility");

    if (!batchSelect || !recipientSelect || !submitButton || !eligibility) return;

    function block(reason, placeholder) {
        eligibility.textContent = reason;
        recipientSelect.innerHTML = `<option value="">${placeholder}</option>`;
    }

    function updateTransferRecipients() {
        const selectedBatch = cachedBatches.find(batch => batch.batchId === batchSelect.value);

        recipientSelect.innerHTML = "";
        recipientSelect.disabled = true;
        submitButton.disabled = true;

        if (!hasTwoOrganizations) {
            block(`Add at least two organizations first. You have ${distinctOrganizations.size}.`, "Not enough organizations");
            return;
        }

        if (!selectedBatch) {
            block("Select a batch.", "No batch selected");
            return;
        }

        const currentCustodian = String(selectedBatch.currentCustodian || "").trim();

        if (currentCustodian !== "Org1MSP") {
            block(`${currentCustodian || "An unknown organization"} holds this batch. This app signs as Org1MSP, so it cannot transfer it.`, "Transfer unavailable");
            return;
        }

        const recipients = [...distinctOrganizations.values()].filter(org =>
            org.id !== selectedBatch.currentCustodianOrgId && Boolean(org.id)
        );

        if (!recipients.length) {
            block("No other organization can receive this batch. Add one first.", "No eligible recipient");
            return;
        }

        recipientSelect.innerHTML =
            '<option value="">Choose who receives it</option>' +
            recipients.map(org =>
                `<option value="${escapeHTML(org.id)}">${escapeHTML(org.name)} (${escapeHTML(org.orgType || "Organization")})</option>`
            ).join("");

        recipientSelect.disabled = false;
        eligibility.textContent = "This writes a transaction to the Fabric ledger.";
    }

    batchSelect.addEventListener("change", updateTransferRecipients);
    recipientSelect.addEventListener("change", () => {
        submitButton.disabled = !recipientSelect.value;
    });

    updateTransferRecipients();
}

async function renderActivity() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("History", `${plural(cachedEvents.length, "action")} recorded in this session.`)}
        ${activityMarkup(cachedEvents)}`;
}

async function renderOrganizations() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("Organizations", "The manufacturers, distributors and markets that can hold a batch.")}
        <div class="split form-first">
            <section>
                ${sectionHeading("Add an organization")}
                <form id="organization-form">
                    <label for="organization-name">Name</label>
                    <input id="organization-name" name="name" required maxlength="120" placeholder="e.g. Colombia Coffee Cooperative">
                    <label for="organization-country">Country (optional)</label>
                    <input id="organization-country" name="country" maxlength="100" placeholder="e.g. Colombia">
                    <label for="organization-type">Type</label>
                    <select id="organization-type" name="orgType" required>
                        <option value="">Select a type</option>
                        <option value="Manufacturer">Manufacturer</option>
                        <option value="Distributor">Distributor</option>
                        <option value="Market">Market</option>
                    </select>
                    <p class="note">This is written to the Fabric ledger. Only manufacturers can register batches.</p>
                    <p class="form-message" id="organization-message" role="status"></p>
                    <button class="primary-button" type="submit" id="submit-organization">Add organization</button>
                </form>
            </section>
            <section>
                ${sectionHeading("On the ledger", plural(cachedOrganizations.length, "organization"))}
                ${cachedOrganizations.length ? `<ul class="log">${cachedOrganizations.map(org => `
                    <li>
                        <strong>${escapeHTML(org.name)}</strong>
                        <p>${escapeHTML(org.orgType || "Organization")}${org.country ? `, ${escapeHTML(org.country)}` : ""}</p>
                    </li>`).join("")}</ul>` : emptyState("No organizations yet", "Add a manufacturer to start registering batches.")}
            </section>
        </div>`;
}

const shipmentStatuses = ["Planned", "In Transit", "Delivered", "Delayed", "Cancelled"];

async function renderShipments() {
    await loadWorkspaceData();

    const response = await api("/api/advanced/shipments");
    const shipments = response.shipments || [];

    pageView.innerHTML = `
        ${pageHeader("Shipments", "Saved in this browser workspace. These are not Fabric ledger transactions.")}
        <section>
            ${shipments.length ? `
                <div class="table-wrapper"><table>
                    <thead><tr><th>Batch</th><th>Carrier</th><th>From</th><th>To</th><th>Status</th></tr></thead>
                    <tbody>${shipments.map(item => `
                        <tr>
                            <td class="code">${escapeHTML(item.batchId)}</td>
                            <td>${escapeHTML(item.carrier)}</td>
                            <td>${escapeHTML(item.origin)}</td>
                            <td>${escapeHTML(item.destination)}</td>
                            <td><select data-shipment-status="${escapeHTML(item.id)}" aria-label="Status for ${escapeHTML(item.batchId)}">
                                ${shipmentStatuses.map(status => `<option value="${status}" ${item.status === status ? "selected" : ""}>${status}</option>`).join("")}
                            </select></td>
                        </tr>`).join("")}</tbody>
                </table></div>` : emptyState("No shipments yet", "Create one below to start tracking a movement.")}
        </section>
        <section class="block narrow">
            ${sectionHeading("New shipment")}
            ${cachedBatches.length ? `
                <form id="advanced-shipment-form">
                    <label>Batch
                        <select name="batchId" required>
                            <option value="">Select a batch</option>
                            ${cachedBatches.map(batch => `<option value="${escapeHTML(batch.batchId)}">${escapeHTML(batch.productName || "Product")}, ${escapeHTML(batch.batchId)}</option>`).join("")}
                        </select>
                    </label>
                    <label>Carrier<input name="carrier" required maxlength="120"></label>
                    <label>Tracking reference<input name="trackingReference" required maxlength="160"></label>
                    <label>From<input name="origin" required maxlength="180"></label>
                    <label>To<input name="destination" required maxlength="180"></label>
                    <button class="primary-button" type="submit">Create shipment</button>
                </form>` : emptyState("No batches to ship", "Register a batch first.")}
        </section>`;
}

async function renderAnalytics() {
    const data = await api("/api/advanced/analytics");
    const statuses = data.shipmentsByStatus || {};
    const count = value => Number(value) || 0;

    pageView.innerHTML = `
        ${pageHeader("Analytics", "Counts from this browser workspace. These are not on-chain figures.")}
        <div class="split thirds">
            <section>
                ${sectionHeading("Records")}
                ${detailRows([
                    ["Batches", count(data.totalBatches)],
                    ["Batches with details", count(data.batchesWithMetadata)],
                    ["Inspections", count(data.totalInspections)],
                    ["Shipments", count(data.totalShipments)]
                ])}
            </section>
            <section>
                ${sectionHeading("Inspection results")}
                ${detailRows([
                    ["Passed", count(data.passedInspections)],
                    ["Failed", count(data.failedInspections)],
                    ["Conditional", count(data.conditionalInspections)]
                ])}
            </section>
            <section>
                ${sectionHeading("Shipment status")}
                ${detailRows(shipmentStatuses.map(status => [status, count(statuses[status])]))}
            </section>
        </div>`;
}

async function renderAdvancedAudit() {
    const response = await api("/api/advanced/audit");
    const events = response.events || [];

    pageView.innerHTML = `
        ${pageHeader("Audit log", "Changes to advanced records in this browser workspace. Separate from Fabric history.")}
        ${events.length ? `<ul class="log">${events.map(event => `
            <li>
                <strong>${escapeHTML(event.title || event.type || "Advanced event")}</strong>
                <p>${event.batchId ? `Batch ${escapeHTML(event.batchId)}` : "Workspace change"}</p>
                <time>${escapeHTML(formatDate(event.recordedAt))}</time>
            </li>`).join("")}</ul>` : emptyState("No changes yet", "Edits to advanced records will be listed here.")}`;
}

async function renderSettings() {
    const health = await api("/api/health");
    const connected = health.fabric === "connected";
    updateNetworkStatus(connected);

    const setting = (title, text, button, attrs = "") =>
        `<div class="setting" ${attrs}><div><h3>${title}</h3><p>${text}</p></div>${button}</div>`;

    pageView.innerHTML = `
        ${pageHeader("Settings", "Connection details and workspace options.")}
        <div class="split">
            <section>
                ${sectionHeading("Options")}
                ${setting("Advanced Mode", "Adds batch details, inspections, shipments, analytics and an audit log.",
                    `<button type="button" class="secondary-button" data-action="toggle-advanced-mode" aria-pressed="${isAdvancedModeEnabled()}">${isAdvancedModeEnabled() ? "Turn off Advanced Mode" : "Turn on Advanced Mode"}</button>`)}
                ${setting("Advanced Mode tour", "Shipments, analytics and the audit log.",
                    `<button type="button" class="secondary-button" data-action="replay-advanced-tutorial">Replay advanced tour</button>`,
                    `id="advanced-tutorial-settings" ${isAdvancedModeEnabled() ? "" : "hidden"}`)}
                ${setting("Guided tour", "A short introduction to each page.",
                    `<button type="button" class="secondary-button" data-action="replay-tutorial">Replay tour</button>`)}
                ${setting("Restart demo", "Hides current records in this browser. The ledger is not changed.",
                    `<button type="button" class="secondary-button" data-action="open-reset-demo">Restart demo</button>`)}
                ${setting("Interface", "Return to the original Routenyll layout.",
                    `<a class="secondary-button interface-switch" href="/classic/">Switch to Classic Interface</a>`)}
            </section>
            <section>
                ${sectionHeading("Fabric connection", "Reported by the backend.")}
                ${detailRows([
                    ["Status", connected ? "Connected" : "Disconnected"],
                    ["Channel", health.channel || "Set in backend"],
                    ["Chaincode", health.chaincode || "Set in backend"],
                    ["Signing identity", "Org1MSP"]
                ])}
                <p class="note">Batches, organizations and history show only what this browser session recorded, and expire after 30 minutes without activity.</p>
            </section>
        </div>`;
}


const tutorialSteps = [
    {
        page: "overview",
        title: "Welcome to Routenyll",
        description: "Routenyll records product batches and who holds them on Hyperledger Fabric. This is a prototype, so enter demonstration data only."
    },
    {
        page: "overview",
        title: "Overview",
        description: "Each batch is drawn as a route, from where it started to who holds it now."
    },
    {
        page: "organizations",
        title: "Organizations",
        description: "Add the manufacturers, distributors and markets in your supply chain. Each one is written to the ledger."
    },
    {
        page: "batches",
        title: "Batches",
        description: "Register a batch with an ID, product name, origin and manufacturer. Submitting it sends a transaction to Fabric."
    },
    {
        page: "transfers",
        title: "Transfers",
        description: "Choose a batch and who receives it, then add any handoff notes. Check the details first, because a transfer changes the ledger."
    },
    {
        page: "activity",
        title: "History",
        description: "Everything you have done in this session, listed here."
    },
    {
        page: "settings",
        title: "Advanced Mode",
        description: "Adds batch details, quality inspections, shipments, analytics and an audit log. You can turn it off later in Settings.",
        showAdvancedToggle: true
    },
    {
        page: "settings",
        title: "That's the tour",
        description: "You can replay it from Settings. The tour never submits transactions."
    }
];

let tutorialIndex = 0;

function drawTutorialStep() {
    const step = tutorialSteps[tutorialIndex];
    const overlay = document.getElementById("tutorial-overlay");
    if (!overlay || !step) return;

    const isIntro = tutorialIndex === 0;
    const isOutro = tutorialIndex === tutorialSteps.length - 1;

    overlay.classList.toggle("tutorial-intro", isIntro);
    overlay.classList.toggle("tutorial-outro", isOutro);

    document.getElementById("tutorial-step-count").textContent =
        `Step ${tutorialIndex + 1} of ${tutorialSteps.length}`;

    document.getElementById("tutorial-title").textContent = step.title;
    document.getElementById("tutorial-description").textContent = step.description;

    document.getElementById("tutorial-progress-fill").style.width =
        `${((tutorialIndex + 1) / tutorialSteps.length) * 100}%`;

    document.getElementById("tutorial-back").disabled = tutorialIndex === 0;

    const nextButton = document.getElementById("tutorial-next");
    nextButton.textContent = tutorialIndex === tutorialSteps.length - 1
        ? "Finish"
        : "Next";

    const advancedToggle = document.getElementById("tutorial-advanced-toggle");
    if (advancedToggle) {
        advancedToggle.hidden = !step.showAdvancedToggle;
        advancedToggle.textContent = isAdvancedModeEnabled()
            ? "Turn off Advanced Mode"
            : "Turn on Advanced Mode";
        advancedToggle.setAttribute("aria-pressed", String(isAdvancedModeEnabled()));
    }

    overlay.hidden = false;
}

async function showTutorialStep(index) {
    tutorialIndex = Math.max(0, Math.min(index, tutorialSteps.length - 1));

    const page = tutorialSteps[tutorialIndex].page;
    if (location.hash !== `#${page}`) {
        location.hash = page;
    }

    await renderPage(page);
    drawTutorialStep();
}

function startTutorial() {
    activeTutorial = "standard";
    showTutorialStep(0);
}

let tutorialNoticeTimer;

function finishTutorial(skipped = false) {
    localStorage.setItem("routenyll-tutorial-dismissed-at", String(Date.now()));
    localStorage.removeItem("routenyll-tutorial-completed");
    document.getElementById("tutorial-overlay").hidden = true;
    activeTutorial = "standard";

    if (advancedTutorialPending && isAdvancedModeEnabled()) {
        advancedTutorialPending = false;
        setTimeout(() => startAdvancedTutorial(), 0);
    }

    if (skipped) {
        const notice = document.getElementById("tutorial-notice");
        notice.hidden = false;

        clearTimeout(tutorialNoticeTimer);
        tutorialNoticeTimer = setTimeout(() => {
            notice.hidden = true;
        }, 5000);
    }
}

const advancedTutorialSteps = [
    {
        page: "shipments",
        title: "Shipments",
        description: "Record a carrier and route for a batch, and update its status as it moves."
    },
    {
        page: "analytics",
        title: "Analytics",
        description: "Counts of batches, inspections and shipments in this workspace."
    },
    {
        page: "audit",
        title: "Audit log",
        description: "A dated list of changes to advanced records."
    }
];

let advancedTutorialIndex = 0;
let advancedTutorialPending = false;
let activeTutorial = "standard";

function drawAdvancedTutorialStep() {
    const step = advancedTutorialSteps[advancedTutorialIndex];
    const overlay = document.getElementById("tutorial-overlay");
    if (!overlay || !step) return;

    overlay.classList.remove("tutorial-intro", "tutorial-outro");

    document.getElementById("tutorial-step-count").textContent =
        `Advanced tour, step ${advancedTutorialIndex + 1} of ${advancedTutorialSteps.length}`;
    document.getElementById("tutorial-title").textContent = step.title;
    document.getElementById("tutorial-description").textContent = step.description;
    document.getElementById("tutorial-progress-fill").style.width =
        `${((advancedTutorialIndex + 1) / advancedTutorialSteps.length) * 100}%`;
    document.getElementById("tutorial-back").disabled = advancedTutorialIndex === 0;

    document.getElementById("tutorial-next").textContent =
        advancedTutorialIndex === advancedTutorialSteps.length - 1
            ? "Finish"
            : "Next";

    document.getElementById("tutorial-advanced-toggle").hidden = true;
    overlay.hidden = false;
}

async function showAdvancedTutorialStep(index) {
    advancedTutorialIndex = Math.max(
        0,
        Math.min(index, advancedTutorialSteps.length - 1)
    );

    const page = advancedTutorialSteps[advancedTutorialIndex].page;
    if (location.hash !== `#${page}`) location.hash = page;

    await renderPage(page);
    drawAdvancedTutorialStep();
}

function startAdvancedTutorial(force = false) {
    if (!isAdvancedModeEnabled()) return;

    if (!force && localStorage.getItem("routenyll-advanced-tutorial-dismissed-at")) {
        return;
    }

    if (!document.getElementById("tutorial-overlay").hidden) {
        advancedTutorialPending = true;
        return;
    }

    advancedTutorialPending = false;
    activeTutorial = "advanced";
    advancedTutorialIndex = 0;
    showAdvancedTutorialStep(0);
}

function handleAdvancedModeTutorialTrigger() {
    startAdvancedTutorial();
}

function finishAdvancedTutorial(skipped = false) {
    localStorage.setItem(
        "routenyll-advanced-tutorial-dismissed-at",
        String(Date.now())
    );
    document.getElementById("tutorial-overlay").hidden = true;
    activeTutorial = "standard";

    if (skipped) {
        const notice = document.getElementById("tutorial-notice");
        notice.hidden = false;
        clearTimeout(tutorialNoticeTimer);
        tutorialNoticeTimer = setTimeout(() => {
            notice.hidden = true;
        }, 5000);
    }
}

async function renderPage(page = "overview") {
    const advancedPages = ["shipments", "analytics", "audit"];
    if (advancedPages.includes(page) && !isAdvancedModeEnabled()) {
        page = "overview";
        if (location.hash !== "#overview") location.hash = "overview";
    }

    currentPage = pageTitles[page] ? page : "overview";
    document.title = `${pageTitles[currentPage]} | Routenyll`;

    document.querySelectorAll(".nav-link[data-page]").forEach(link => {
        link.classList.toggle("active", link.dataset.page === currentPage);
    });

    pageView.innerHTML = `<div class="loading-state">Loading ${escapeHTML(pageTitles[currentPage])}...</div>`;

    try {
        const renderers = {
            overview: renderOverview,
            batches: renderBatches,
            transfers: renderTransfers,
            activity: renderActivity,
            organizations: renderOrganizations,
            settings: renderSettings,
            shipments: renderShipments,
            analytics: renderAnalytics,
            audit: renderAdvancedAudit
        };
        await renderers[currentPage]();
    } catch (error) {
        console.error("Page load failed:", error);
        pageView.innerHTML = `
            ${pageHeader(pageTitles[currentPage], "This page could not be loaded.")}
            ${errorState(error.message)}
            <button class="secondary-button" data-action="refresh">Try again</button>`;
    }
}

function navigate(page) {
    if (!pageTitles[page]) return;
    if (location.hash !== `#${page}`) location.hash = page;
    renderPage(page);
}

["pointerdown", "keydown", "touchstart", "wheel"].forEach(eventName => {
    document.addEventListener(eventName, pingAdvancedModeActivity, { passive: true });
});

document.addEventListener("click", event => {
    const tutorialControl = event.target.closest("[data-tutorial]");
    if (tutorialControl) {
        const action = tutorialControl.dataset.tutorial;
        const advanced = activeTutorial === "advanced";
        const index = advanced ? advancedTutorialIndex : tutorialIndex;
        const steps = advanced ? advancedTutorialSteps : tutorialSteps;
        const showStep = advanced ? showAdvancedTutorialStep : showTutorialStep;
        const finish = advanced ? finishAdvancedTutorial : finishTutorial;

        if (action === "next") {
            if (index === steps.length - 1) {
                finish();
            } else {
                showStep(index + 1);
            }
        } else if (action === "back") {
            showStep(index - 1);
        } else if (action === "skip") {
            finish(true);
        }
        return;
    }

    if (event.target.closest('[data-action="toggle-advanced-mode"]')) {
        toggleAdvancedMode();
        return;
    }

    if (event.target.closest('[data-action="replay-tutorial"]')) {
        startTutorial();
        return;
    }

    if (event.target.closest('[data-action="replay-advanced-tutorial"]')) {
        if (isAdvancedModeEnabled()) {
            startAdvancedTutorial(true);
        }
        return;
    }

    if (event.target.closest('[data-action="open-reset-demo"]')) {
        document.getElementById("reset-demo-modal").hidden = false;
        return;
    }

    if (event.target.closest('[data-action="close-reset-demo"]')) {
        document.getElementById("reset-demo-modal").hidden = true;
        return;
    }

    if (event.target.closest('[data-action="confirm-reset-demo"]')) {
        const button = event.target.closest('[data-action="confirm-reset-demo"]');
        button.disabled = true;
        button.textContent = "Restarting...";
        restartDemoLocally().catch(error => {
            alert(`Could not restart the local demo: ${error.message}`);
        }).finally(() => {
            button.disabled = false;
            button.textContent = "Restart demo";
        });
        return;
    }

    const nav = event.target.closest("[data-page]");
    if (nav) {
        event.preventDefault();
        navigate(nav.dataset.page);
        return;
    }

    const detail = event.target.closest("[data-detail]");
    if (detail) {
        renderBatchDetails(detail.dataset.detail).catch(error => {
            pageView.innerHTML = errorState(error.message);
        });
        return;
    }

    const transfer = event.target.closest("[data-transfer-batch]");
    if (transfer) {
        if (location.hash !== "#transfers") location.hash = "transfers";
        renderPage("transfers").then(() => {
            const select = document.getElementById("transfer-batch");
            if (!select) return;
            select.value = transfer.dataset.transferBatch;
            select.dispatchEvent(new Event("change"));
        });
        return;
    }

    if (event.target.closest('[data-action="register"]')) {
        openRegisterModal();
        return;
    }

    if (event.target.closest('[data-action="refresh"]')) {
        renderPage(currentPage);
    }
});

window.addEventListener("hashchange", () => {
    const page = location.hash.slice(1) || "overview";
    if (pageTitles[page] && page !== currentPage) renderPage(page);
});

const registerModal = document.getElementById("register-modal");
const registerForm = document.getElementById("register-form");
const registerMessage = document.getElementById("register-message");
const submitRegister = document.getElementById("submit-register");

async function openRegisterModal() {
    registerMessage.textContent = "";
    registerMessage.style.color = "";
    registerModal.hidden = false;

    const manufacturerSelect = document.getElementById("manufacturer-organization");
    manufacturerSelect.disabled = true;
    submitRegister.disabled = true;
    manufacturerSelect.innerHTML = '<option value="">Loading organizations...</option>';

    try {
        const result = await api("/api/organizations");
        cachedOrganizations = organizationVisibility.applyOrganizationVisibility(result.organizations || []);

        const eligibleOrganizations = cachedOrganizations.filter(
            org => org.orgType === "Manufacturer"
        );

        if (!eligibleOrganizations.length) {
            manufacturerSelect.innerHTML =
                '<option value="">No Manufacturer organizations available</option>';
            registerMessage.textContent =
                "Add a Manufacturer organization before registering a batch.";
            submitRegister.disabled = true;
            return;
        }

        manufacturerSelect.innerHTML =
            '<option value="">Choose the manufacturer</option>' +
            eligibleOrganizations.map(org =>
                `<option value="${escapeHTML(org.id)}">${escapeHTML(org.name)}${org.country ? `, ${escapeHTML(org.country)}` : ""}</option>`
            ).join("");

        manufacturerSelect.disabled = false;
        submitRegister.disabled = false;
        document.getElementById("batch-id").focus();
    } catch (error) {
        manufacturerSelect.innerHTML =
            '<option value="">Unable to load organizations</option>';
        registerMessage.textContent = error.message;
        submitRegister.disabled = true;
    }
}

function closeRegisterModal() {
    registerModal.hidden = true;
    registerForm.reset();
    registerMessage.textContent = "";
}

document.getElementById("close-register-modal").addEventListener("click", closeRegisterModal);
document.getElementById("cancel-register").addEventListener("click", closeRegisterModal);
registerModal.addEventListener("click", event => {
    if (event.target === registerModal) closeRegisterModal();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !registerModal.hidden) closeRegisterModal();
});

registerForm.addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(registerForm);
    const batch = {
        batchId: String(form.get("batchId")).trim(),
        productName: String(form.get("productName")).trim(),
        origin: String(form.get("origin")).trim(),
        originOrgId: String(
            form.get("manufacturerOrganizationId")
        ).trim()
    };

    submitRegister.disabled = true;
    submitRegister.textContent = "Registering...";
    registerMessage.textContent = "Submitting transaction to Fabric...";

    try {
        const result = await api("/api/batches", {
            method: "POST",
            body: JSON.stringify(batch)
        });
        registerMessage.textContent = result.message || `Registered ${batch.batchId}.`;
        registerMessage.style.color = "var(--ok)";
        registerForm.reset();
        await renderPage(currentPage);
        setTimeout(closeRegisterModal, 900);
    } catch (error) {
        registerMessage.textContent = error.message;
        registerMessage.style.color = "var(--bad)";
    } finally {
        submitRegister.disabled = false;
        submitRegister.textContent = "Register batch";
    }
});

document.addEventListener("change", async event => {
    const select = event.target.closest("[data-shipment-status]");
    if (!select) return;

    if (!isAdvancedModeEnabled()) return;

    const shipmentId = select.dataset.shipmentStatus;
    const status = select.value;
    select.disabled = true;

    try {
        await api(`/api/advanced/shipments/${encodeURIComponent(shipmentId)}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
        await renderShipments();
    } catch (error) {
        alert(`Could not update shipment: ${error.message}`);
        await renderShipments();
    }
});

document.addEventListener("submit", async event => {
    if (event.target.id === "transfer-form") {
        event.preventDefault();
        const form = new FormData(event.target);
        const batchId = String(form.get("batchId"));
        const button = document.getElementById("submit-transfer");
        const message = document.getElementById("transfer-message");

        button.disabled = true;
        button.textContent = "Submitting transfer...";

        try {
            const result = await api(`/api/batches/${encodeURIComponent(batchId)}/transfers`, {
                method: "POST",
                body: JSON.stringify({
                    newCustodianOrgId: form.get("newCustodianOrgId"),
                    notes: form.get("notes")
                })
            });
            message.style.color = "var(--ok)";
            message.textContent = result.message || "Custody transfer submitted.";
            await loadWorkspaceData();
            setTimeout(() => renderBatchDetails(batchId), 700);
        } catch (error) {
            message.style.color = "var(--bad)";
            message.textContent = error.message;
        } finally {
            button.disabled = false;
            button.textContent = "Transfer custody";
        }
    }

    if (event.target.id === "advanced-shipment-form") {
        event.preventDefault();

        if (!isAdvancedModeEnabled()) return;

        const form = new FormData(event.target);
        const button = event.target.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = "Creating shipment...";

        try {
            await api("/api/advanced/shipments", {
                method: "POST",
                body: JSON.stringify({
                    batchId: form.get("batchId"),
                    carrier: form.get("carrier"),
                    trackingReference: form.get("trackingReference"),
                    origin: form.get("origin"),
                    destination: form.get("destination")
                })
            });

            await renderShipments();
        } catch (error) {
            alert(`Could not create shipment: ${error.message}`);
            button.disabled = false;
            button.textContent = "Create shipment";
        }
    }

    if (
        event.target.id === "advanced-metadata-form" ||
        event.target.id === "advanced-inspection-form"
    ) {
        event.preventDefault();

        if (!isAdvancedModeEnabled()) return;

        const formElement = event.target;
        const form = new FormData(formElement);
        const button = formElement.querySelector('button[type="submit"]');
        const batchId = form.get("batchId");
        const isMetadata = formElement.id === "advanced-metadata-form";

        button.disabled = true;
        button.textContent = isMetadata ? "Saving metadata..." : "Recording inspection...";

        try {
            if (isMetadata) {
                await api(`/api/advanced/batches/${encodeURIComponent(batchId)}/metadata`, {
                    method: "PUT",
                    body: JSON.stringify({
                        expiryDate: form.get("expiryDate"),
                        lotReference: form.get("lotReference"),
                        storageRequirements: form.get("storageRequirements"),
                        description: form.get("description")
                    })
                });
            } else {
                await api(`/api/advanced/batches/${encodeURIComponent(batchId)}/inspections`, {
                    method: "POST",
                    body: JSON.stringify({
                        inspectionDate: form.get("inspectionDate"),
                        inspector: form.get("inspector"),
                        result: form.get("result"),
                        notes: form.get("notes")
                    })
                });
            }

            await renderBatchDetails(batchId);
        } catch (error) {
            alert(`Could not save advanced record: ${error.message}`);
            button.disabled = false;
            button.textContent = isMetadata ? "Save metadata" : "Record inspection";
        }
    }

    if (event.target.id === "organization-form") {
        event.preventDefault();
        const form = new FormData(event.target);
        const button = document.getElementById("submit-organization");
        const message = document.getElementById("organization-message");

        button.disabled = true;
        button.textContent = "Adding organization...";

        try {
            await api("/api/organizations", {
                method: "POST",
                body: JSON.stringify({
                    name: form.get("name"),
                    country: form.get("country"),
                    orgType: form.get("orgType")
                })
            });
            await renderPage("organizations");
        } catch (error) {
            message.style.color = "var(--bad)";
            message.textContent = error.message;
            button.disabled = false;
            button.textContent = "Add organization";
        }
    }
});

loadAdvancedMode()
    .then(() => renderPage(location.hash.slice(1) || "overview"))
    .then(() => {
        const dismissedAt = Number(localStorage.getItem("routenyll-tutorial-dismissed-at")) || 0;
        const thirtyMinutes = 30 * 60 * 1000;

        if (!dismissedAt || Date.now() - dismissedAt >= thirtyMinutes) {
            startTutorial();
        }
    })
    .catch(error => {
        console.error("Could not load browser settings:", error);
        alert("Could not load your settings. Please refresh the page.");
    });
