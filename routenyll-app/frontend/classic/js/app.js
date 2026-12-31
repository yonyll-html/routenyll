const pageView = document.getElementById("page-view");
const pageTitles = {
    overview: "Overview",
    batches: "Batches",
    transfers: "Transfers",
    activity: "Transaction history",
    organizations: "Organizations",
    settings: "Settings",
    shipments: "Shipment management",
    analytics: "Operational analytics",
    audit: "Advanced audit history"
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
            <a href="#shipments" class="nav-link" data-page="shipments" data-advanced-nav style="display:none"><i data-lucide="truck"></i><span>Shipments</span></a>
            <a href="#analytics" class="nav-link" data-page="analytics" data-advanced-nav style="display:none"><i data-lucide="chart-no-axes-combined"></i><span>Analytics</span></a>
            <a href="#audit" class="nav-link" data-page="audit" data-advanced-nav style="display:none"><i data-lucide="clipboard-list"></i><span>Advanced audit</span></a>
        `);
        if (window.lucide) window.lucide.createIcons();
    }

    document.querySelectorAll("[data-advanced-nav]").forEach(link => {
        link.style.display = enabled ? "flex" : "none";
    });

    const advancedTutorialSettings = document.getElementById("advanced-tutorial-settings");
    if (advancedTutorialSettings) {
        advancedTutorialSettings.hidden = !enabled;
    }

    document.querySelectorAll('[data-action="toggle-advanced-mode"]').forEach(button => {
        button.textContent = enabled ? "Disable Advanced Mode" : "Enable Advanced Mode";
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
                ? "Disable Advanced Mode"
                : "Enable Advanced Mode";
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

function iconRefresh() {
    if (window.lucide) lucide.createIcons();
}

function formatDate(value) {
    if (!value) return "Timestamp unavailable";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Timestamp unavailable" : date.toLocaleString();
}

function pageHeader(title, description, action = "") {
    return `
        <div class="page-heading">
            <div>
                <div class="eyebrow">SUPPLY CHAIN MANAGEMENT</div>
                <h1>${escapeHTML(title)}<span class="heading-period">.</span></h1>
                <p>${escapeHTML(description)}</p>
            </div>
            ${action}
        </div>`;
}

function emptyState(title, description, icon = "inbox") {
    return `
        <div class="empty-state">
            <div class="empty-icon"><i data-lucide="${icon}"></i></div>
            <strong>${escapeHTML(title)}</strong>
            <p>${escapeHTML(description)}</p>
        </div>`;
}

function errorState(error) {
    return `<div class="notice notice-error">${escapeHTML(error)}</div>`;
}

function batchRows(batches) {
    if (!batches.length) {
        return `<tr><td colspan="5" class="table-empty">No batches registered in this session.</td></tr>`;
    }

    return batches.map(batch => `
        <tr>
            <td><div class="product-name">${escapeHTML(batch.productName)}</div></td>
            <td class="mono">${escapeHTML(batch.batchId)}</td>
            <td>${escapeHTML(batch.origin)}</td>
            <td><span class="org-tag purple-tag">${escapeHTML(batch.currentCustodian || "Unknown")}</span></td>
            <td><button class="table-action" data-detail="${escapeHTML(batch.batchId)}">View details <i data-lucide="arrow-up-right"></i></button></td>
        </tr>`).join("");
}

async function restartDemoLocally() {
    const result = await api("/api/organizations");
    organizationVisibility.hideCurrentOrganizations(result.organizations || []);

    await api("/api/settings/reset-demo", {
        method: "POST"
    });

    selectedBatchId = null;

    document.getElementById("reset-demo-modal").hidden = true;
    await renderPage("overview");
}

async function loadWorkspaceData() {
    const [batches, organizations, events, health, counts] = await Promise.all([
        api("/api/batches"),
        api("/api/organizations"),
        api("/api/activity"),
        api("/api/health"),
        api("/api/batches/activity-counts")
    ]);

    cachedBatches = Array.isArray(batches.batches) ? batches.batches : [];
    cachedOrganizations = organizationVisibility.applyOrganizationVisibility(organizations.organizations || []);
    cachedEvents = Array.isArray(events) ? events : [];

    updateNetworkStatus(health.fabric === "connected");
    return { health, counts };
}

function updateNetworkStatus(connected) {
    const label = document.getElementById("sidebar-network-status");
    const dot = document.getElementById("sidebar-status-dot");

    if (label) label.textContent = connected ? "Connected to Fabric" : "Fabric unavailable";
    if (dot) {
        dot.style.background = connected ? "#48c78e" : "#d66a6a";
        dot.style.boxShadow = connected
            ? "0 0 9px rgba(72,199,142,.35)"
            : "0 0 9px rgba(214,106,106,.35)";
    }
}

function activityMarkup(events) {
    if (!events.length) {
        return `<p class="activity-empty">No activity recorded in this session.</p>`;
    }

    return events.map(event => {
        const isTransfer = event.type === "custody_transferred";
        const isBatch = event.type === "batch_registered";
        const marker = isTransfer ? "purple-marker" : isBatch ? "green-marker" : "blue-marker";
        const symbol = isTransfer ? "arrow-left-right" : isBatch ? "package-plus" : "building-2";
        const description = isTransfer
            ? `${event.batchId} · ${escapeHTML(event.previousCustodianOrgName || "Unknown")} → ${escapeHTML(event.newCustodianOrgName || "Unknown")}`
            : event.batchId
                ? `${event.batchId} · ${event.description || ""}`
                : event.description || "";

        return `
            <div class="activity-item">
                <div class="activity-marker ${marker}"><i data-lucide="${symbol}"></i></div>
                <div class="activity-details">
                    <strong>${escapeHTML(event.title || "Activity recorded")}</strong>
                    <p>${escapeHTML(description)}</p>
                    <span>${escapeHTML(formatDate(event.recordedAt))}</span>
                </div>
            </div>`;
    }).join("");
}

async function renderOverview() {
    const { counts, health } = await loadWorkspaceData();
    const connected = health.fabric === "connected";

    pageView.innerHTML = `
        ${pageHeader("Overview", "Monitor registered products, custody movements, and supply chain activity.",
            `<button class="primary-button" data-action="register"><i data-lucide="plus"></i>Register batch</button>`)}
        <section class="stats-grid">
            <article class="stat-card"><div class="stat-top"><span>Total batches</span><div class="stat-icon purple"><i data-lucide="package"></i></div></div><div class="stat-number">${cachedBatches.length}</div><div class="stat-description">Registered in this session</div></article>
            <article class="stat-card"><div class="stat-top"><span>Participants</span><div class="stat-icon blue"><i data-lucide="building-2"></i></div></div><div class="stat-number">${cachedOrganizations.length}</div><div class="stat-description">Registered on the ledger</div></article>
            <article class="stat-card"><div class="stat-top"><span>Custody transfers</span><div class="stat-icon cyan"><i data-lucide="arrow-left-right"></i></div></div><div class="stat-number">${cachedEvents.filter(event => event.type === "custody_transferred").length}</div><div class="stat-description">Recorded in this session</div></article>
            <article class="stat-card"><div class="stat-top"><span>Network status</span><div class="stat-icon green"><i data-lucide="activity"></i></div></div><div class="stat-number status-text">${connected ? "Connected" : "Offline"}</div><div class="stat-description">Hyperledger Fabric gateway</div></article>
        </section>
        <section class="content-grid">
            <article class="panel batches-panel">
                <div class="panel-header"><div><h2>Recent batches</h2><p>Products registered through this workspace</p></div><a href="#batches" class="text-link" data-page="batches">View all <i data-lucide="arrow-up-right"></i></a></div>
                <div class="table-wrapper"><table><thead><tr><th>PRODUCT</th><th>BATCH ID</th><th>ORIGIN</th><th>CUSTODIAN</th><th></th></tr></thead><tbody>${batchRows(cachedBatches.slice(0, 6))}</tbody></table></div>
            </article>
            <article class="panel activity-panel">
                <div class="panel-header"><div><h2>Recent activity</h2><p>Latest workspace events</p></div><i data-lucide="clock-3" class="muted-icon"></i></div>
                <div class="activity-list">${activityMarkup(cachedEvents.slice(0, 7))}</div>
            </article>
        </section>`;
    iconRefresh();
}

async function renderBatches() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("Batches", "Register and inspect product batches recorded on the Fabric ledger.",
            `<button class="primary-button" data-action="register"><i data-lucide="plus"></i>Register batch</button>`)}
        <article class="panel">
            <div class="panel-header"><div><h2>Registered products</h2><p>${cachedBatches.length} batch(es) in this session</p></div><span class="subtle-label">SESSION DATA</span></div>
            <div class="table-wrapper"><table><thead><tr><th>PRODUCT</th><th>BATCH ID</th><th>ORIGIN</th><th>CURRENT CUSTODIAN</th><th></th></tr></thead><tbody>${batchRows(cachedBatches)}</tbody></table></div>
        </article>`;
    iconRefresh();
}

async function renderBatchDetails(batchId) {
    selectedBatchId = batchId;

    currentPage = "batches";
    document.getElementById("breadcrumb-current").textContent = "Batch details";

    document.querySelectorAll(".nav-link[data-page]").forEach(link => {
        link.classList.toggle("active", link.dataset.page === "batches");
    });

    pageView.innerHTML = `<div class="loading-state">Loading batch details...</div>`;

    const batchResponse = await api(
        `/api/batches/${encodeURIComponent(batchId)}`
    );
    const batchResult = batchResponse.batch || batchResponse;

    let history = [];
    let historyError = "";

    try {
        const historyResponse = await api(
            `/api/batches/${encodeURIComponent(batchId)}/history`
        );
        history = Array.isArray(historyResponse.history)
            ? historyResponse.history
            : Array.isArray(historyResponse) ? historyResponse : [];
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

    const batchMetadata = (advancedData.metadata || []).find(
        item => item.batchId === batchId
    ) || {};

    const batchInspections = (advancedData.inspections || []).filter(
        item => item.batchId === batchId
    );

    pageView.innerHTML = `
        <div class="back-row">
            <button class="secondary-button" data-page="batches">
                <i data-lucide="arrow-left"></i> Back to batches
            </button>
        </div>

        ${pageHeader(
            batchResult.productName || "Batch details",
            `Batch record · ${batchResult.batchId}`
        )}

        <section class="detail-grid">
            <article class="panel">
                <div class="panel-header">
                    <div>
                        <h2>Product information</h2>
                        <p>Current ledger state</p>
                    </div>
                    <span class="status-badge registered">On ledger</span>
                </div>

                <dl class="detail-list">
                    <div><dt>Batch ID</dt><dd class="mono">${escapeHTML(batchResult.batchId)}</dd></div>
                    <div><dt>Product</dt><dd>${escapeHTML(batchResult.productName)}</dd></div>
                    <div><dt>Origin</dt><dd>${escapeHTML(batchResult.origin)}</dd></div>
                    <div><dt>Current custodian</dt><dd>${escapeHTML(batchResult.currentCustodian || "Unknown")}</dd></div>
                </dl>

                <button class="primary-button detail-transfer"
                    data-transfer-batch="${escapeHTML(batchResult.batchId)}">
                    <i data-lucide="arrow-left-right"></i>Transfer custody
                </button>
            </article>

            <article class="panel">
                <div class="panel-header">
                    <div>
                        <h2>Custody history</h2>
                        <p>Transfer records returned by Fabric</p>
                    </div>
                </div>

                ${historyError
                    ? errorState(`Batch loaded successfully, but custody history could not be retrieved: ${historyError}`)
                    : history.length
                        ? `<div class="history-list">${history.map(record => `
                            <div class="history-record">
                                <div class="history-line"></div>
                                <strong>${escapeHTML(record.fromOrganization)} <span>→</span> ${escapeHTML(record.toOrganization)}</strong>
                                <p>${escapeHTML(record.notes || "No transfer notes supplied.")}</p>
                                <small>${escapeHTML(formatDate(record.timestamp))}</small>
                                <small class="mono">${escapeHTML(record.transactionId || "")}</small>
                            </div>`).join("")}</div>`
                        : emptyState("No custody transfers yet", "The batch is registered, but no custody transfer records have been returned.", "route")}
            </article>
        </section>

        ${isAdvancedModeEnabled() ? `
            <section class="detail-grid advanced-detail-section">
                <article class="panel">
                    <div class="panel-header">
                        <div><h2>Advanced batch metadata</h2><p>Operational details for this batch</p></div>
                        <span class="subtle-label">WORKSPACE DATA</span>
                    </div>
                    <div class="notice notice-info">These fields are stored in this browser workspace, not as Fabric ledger transactions.</div>
                    <form id="advanced-metadata-form" class="form-layout">
                        <input type="hidden" name="batchId" value="${escapeHTML(batchId)}">
                        <label>Expiry date<input type="date" name="expiryDate" value="${escapeHTML(batchMetadata.expiryDate || "")}"></label>
                        <label>Lot reference<input name="lotReference" maxlength="120" value="${escapeHTML(batchMetadata.lotReference || "")}"></label>
                        <label>Storage requirements<textarea name="storageRequirements" rows="2" maxlength="1000">${escapeHTML(batchMetadata.storageRequirements || "")}</textarea></label>
                        <label>Description<textarea name="description" rows="2" maxlength="1000">${escapeHTML(batchMetadata.description || "")}</textarea></label>
                        <button class="primary-button" type="submit">Save metadata</button>
                    </form>
                </article>

                <article class="panel">
                    <div class="panel-header">
                        <div><h2>Quality inspections</h2><p>Record and review inspection outcomes</p></div>
                        <span class="subtle-label">WORKSPACE DATA</span>
                    </div>
                    <form id="advanced-inspection-form" class="form-layout">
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
                    <div class="panel-header"><div><h2>Inspection history</h2><p>${batchInspections.length} inspection(s)</p></div></div>
                    ${batchInspections.length ? `
                        <div class="history-list">${batchInspections.map(item => `
                            <div class="history-record">
                                <div class="history-line"></div>
                                <strong>${escapeHTML(item.result)} · ${escapeHTML(item.inspector)}</strong>
                                <p>${escapeHTML(item.notes || "No notes supplied.")}</p>
                                <small>Inspection date: ${escapeHTML(item.inspectionDate)}</small>
                                <small>Recorded: ${escapeHTML(formatDate(item.recordedAt))}</small>
                            </div>`).join("")}</div>
                    ` : emptyState("No inspections recorded", "Quality inspection records for this batch will appear here.", "clipboard-check")}
                </article>
            </section>
        ` : ""}`;

    iconRefresh();
}

async function renderTransfers() {
    await loadWorkspaceData();

    const options = cachedBatches.map(batch =>
        `<option value="${escapeHTML(batch.batchId)}">${escapeHTML(batch.batchId)} — ${escapeHTML(batch.productName)}</option>`
    ).join("");

    const distinctOrganizations = new Map();

    cachedOrganizations.forEach(org => {
        const orgId = String(org.id || "").trim();
        if (orgId) distinctOrganizations.set(orgId, org);
    });

    const hasTwoOrganizations = distinctOrganizations.size >= 2;

    pageView.innerHTML = `
        ${pageHeader("Custody transfers", "Record a product handoff between recognized network participants.")}
        <section class="form-layout">
            <article class="panel">
                <div class="panel-header">
                    <div>
                        <h2>Initiate transfer</h2>
                        <p>Submit a custody change to Hyperledger Fabric.</p>
                    </div>
                    <div class="stat-icon purple"><i data-lucide="arrow-left-right"></i></div>
                </div>

                ${cachedBatches.length ? `
                    <form id="transfer-form">
                        <label for="transfer-batch">Batch</label>
                        <select id="transfer-batch" name="batchId" required>
                            ${options}
                        </select>

                        <label for="transfer-recipient">Receiving organization</label>
                        <select id="transfer-recipient" name="newCustodianOrgId" required disabled>
                            <option value="">Select a batch first</option>
                        </select>

                        <label for="transfer-notes">Handoff notes</label>
                        <textarea id="transfer-notes" name="notes" rows="3" maxlength="500" placeholder="Optional transfer details"></textarea>

                        <div class="notice notice-info" id="transfer-eligibility">
                            ${hasTwoOrganizations
                                ? "Checking whether the registered participants can complete this transfer..."
                                : `Register at least two different participants before initiating a transfer. Currently registered: ${distinctOrganizations.size}.`}
                        </div>

                        <p class="form-message" id="transfer-message" role="status"></p>

                        <button class="primary-button" type="submit" id="submit-transfer" disabled>
                            <i data-lucide="send"></i>Submit custody transfer
                        </button>
                    </form>` : emptyState("No batches available", "Register a batch before initiating a custody transfer.", "package")}
            </article>

            <article class="panel">
                <div class="panel-header">
                    <div>
                        <h2>Recent transfers</h2>
                        <p>Transfers recorded in this session</p>
                    </div>
                </div>

                ${cachedEvents.filter(event => event.type === "custody_transferred").length
                    ? `<div class="activity-list">${activityMarkup(cachedEvents.filter(event => event.type === "custody_transferred"))}</div>`
                    : emptyState("No transfers recorded", "Successful custody transfers will appear here.", "arrow-left-right")}
            </article>
        </section>`;

    const batchSelect = document.getElementById("transfer-batch");
    const recipientSelect = document.getElementById("transfer-recipient");
    const submitButton = document.getElementById("submit-transfer");
    const eligibility = document.getElementById("transfer-eligibility");

    if (!batchSelect || !recipientSelect || !submitButton || !eligibility) {
        iconRefresh();
        return;
    }

    function updateTransferRecipients() {
        const selectedBatch = cachedBatches.find(
            batch => batch.batchId === batchSelect.value
        );

        recipientSelect.innerHTML = "";
        recipientSelect.disabled = true;
        submitButton.disabled = true;

        if (!hasTwoOrganizations) {
            eligibility.textContent =
                `Register at least two different participants. Currently registered: ${distinctOrganizations.size}.`;
            recipientSelect.innerHTML =
                '<option value="">At least two participants required</option>';
            return;
        }

        if (!selectedBatch) {
            eligibility.textContent = "Select a valid batch.";
            recipientSelect.innerHTML =
                '<option value="">No batch selected</option>';
            return;
        }

        const currentCustodian = String(
            selectedBatch.currentCustodian || ""
        ).trim();

        if (currentCustodian !== "Org1MSP") {
            eligibility.textContent =
                `This batch is currently held by ${currentCustodian || "an unknown organization"}. The backend currently signs as Org1MSP, so it cannot initiate this transfer.`;
            recipientSelect.innerHTML =
                '<option value="">Transfer unavailable for this batch</option>';
            return;
        }

        const recipients = [...distinctOrganizations.values()].filter(org =>
            org.id !== selectedBatch.currentCustodianOrgId &&
            Boolean(org.id)
        );

        if (!recipients.length) {
            eligibility.textContent =
                "No other registered organization can receive this batch. Register another organization first.";
            recipientSelect.innerHTML =
                '<option value="">No eligible registered recipient</option>';
            return;
        }

        recipientSelect.innerHTML =
            '<option value="">Choose a receiving organization</option>' +
            recipients.map(org =>
                `<option value="${escapeHTML(org.id)}">${escapeHTML(org.name)} (${escapeHTML(org.orgType || "Organization")})</option>`
            ).join("");

        recipientSelect.disabled = false;
        eligibility.textContent =
            "Choose the organization that will receive custody. This submits a transaction to the Fabric ledger.";

        submitButton.disabled = !recipientSelect.value;
    }

    batchSelect.addEventListener("change", updateTransferRecipients);

    recipientSelect.addEventListener("change", () => {
        submitButton.disabled = !recipientSelect.value;
    });

    updateTransferRecipients();
    iconRefresh();
}

async function renderActivity() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("Transaction history", "A session-level record of actions submitted through Routenyll.")}
        <article class="panel">
            <div class="panel-header"><div><h2>Workspace activity</h2><p>${cachedEvents.length} event(s) recorded</p></div><span class="subtle-label">SESSION EVENTS</span></div>
            <div class="activity-list activity-full">${activityMarkup(cachedEvents)}</div>
        </article>`;
    iconRefresh();
}

async function renderOrganizations() {
    await loadWorkspaceData();
    pageView.innerHTML = `
        ${pageHeader("Organizations", "Register the organizations in your supply chain. Each one is recorded on the Hyperledger Fabric ledger.")}
        <section class="form-layout">
            <article class="panel">
                <div class="panel-header"><div><h2>Register organization</h2><p>Record an organization on the Fabric ledger.</p></div></div>
                <form id="organization-form">
                    <label for="organization-name">Organization name</label>
                    <input id="organization-name" name="name" required maxlength="120" placeholder="e.g. Colombia Coffee Cooperative">
                    <label for="organization-country">Country</label>
                    <input id="organization-country" name="country" maxlength="100" placeholder="e.g. Colombia">
                    <label for="organization-type">Organization type</label>
                    <select id="organization-type" name="orgType" required>
                        <option value="">Select a type</option>
                        <option value="Manufacturer">Manufacturer</option>
                        <option value="Distributor">Distributor</option>
                        <option value="Market">Market</option>
                    </select>
                    <div class="notice notice-info">Organizations you add are recorded on the Hyperledger Fabric ledger. Only Manufacturers can be selected when registering a batch.</div>
                    <p class="form-message" id="organization-message" role="status"></p>
                    <button class="primary-button" type="submit" id="submit-organization"><i data-lucide="plus"></i>Add participant</button>
                </form>
            </article>
            <article class="panel">
                <div class="panel-header"><div><h2>Registered organizations</h2><p>${cachedOrganizations.length} participant(s) registered</p></div></div>
                ${cachedOrganizations.length ? `<div class="participant-list">${cachedOrganizations.map(org => `
                    <div class="participant-row">
                        <div class="participant-avatar"><i data-lucide="building-2"></i></div>
                        <div>
                            <strong>${escapeHTML(org.name)}</strong>
                            <p>${org.country ? `${escapeHTML(org.country)} · ` : ""}${escapeHTML(org.orgType || "Organization")} · Registered on ledger</p>
                        </div>
                    </div>`).join("")}</div>` : emptyState("No organizations registered", "Organizations you register on the ledger will appear here.", "building-2")}
            </article>
        </section>`;
    iconRefresh();
}


async function renderShipments() {
    await loadWorkspaceData();

    const response = await api("/api/advanced/shipments");
    const shipments = response.shipments || [];

    pageView.innerHTML = `
        ${pageHeader("Shipment management", "Track logistics movements associated with your workspace batches.")}
        <div class="notice notice-info">
            Shipment records are private to this browser workspace. They are operational records, not Fabric ledger transactions.
        </div>
        <section class="detail-grid">
            <article class="panel">
                <div class="panel-header"><div><h2>Create shipment</h2><p>Associate a shipment with an existing batch.</p></div></div>
                ${cachedBatches.length ? `
                    <form id="advanced-shipment-form" class="form-layout">
                        <label>Batch
                            <select name="batchId" required>
                                <option value="">Select a batch</option>
                                ${cachedBatches.map(batch => `<option value="${escapeHTML(batch.batchId)}">${escapeHTML(batch.productName || "Product")} · ${escapeHTML(batch.batchId)}</option>`).join("")}
                            </select>
                        </label>
                        <label>Carrier<input name="carrier" required maxlength="120"></label>
                        <label>Tracking reference<input name="trackingReference" required maxlength="160"></label>
                        <label>Origin<input name="origin" required maxlength="180"></label>
                        <label>Destination<input name="destination" required maxlength="180"></label>
                        <button class="primary-button" type="submit">Create shipment</button>
                    </form>
                ` : emptyState("No workspace batches", "Register a batch before creating a shipment.", "package")}
            </article>
            <article class="panel">
                <div class="panel-header"><div><h2>Shipment records</h2><p>${shipments.length} shipment(s) in this workspace</p></div><span class="subtle-label">SESSION DATA</span></div>
                ${shipments.length ? `
                    <div class="table-wrapper"><table>
                        <thead><tr><th>BATCH</th><th>CARRIER</th><th>ROUTE</th><th>STATUS</th><th>UPDATE</th></tr></thead>
                        <tbody>${shipments.map(item => `
                            <tr>
                                <td class="mono">${escapeHTML(item.batchId)}</td>
                                <td>${escapeHTML(item.carrier)}</td>
                                <td>${escapeHTML(item.origin)} → ${escapeHTML(item.destination)}</td>
                                <td><span class="status-badge">${escapeHTML(item.status)}</span></td>
                                <td><select data-shipment-status="${escapeHTML(item.id)}" aria-label="Update shipment status">
                                    ${["Planned", "In Transit", "Delivered", "Delayed", "Cancelled"].map(status => `<option value="${status}" ${item.status === status ? "selected" : ""}>${status}</option>`).join("")}
                                </select></td>
                            </tr>`).join("")}</tbody>
                    </table></div>
                ` : emptyState("No shipments recorded", "Create a shipment to begin tracking a batch movement.", "truck")}
            </article>
        </section>`;
    iconRefresh();
}

async function renderAnalytics() {
    const data = await api("/api/advanced/analytics");
    const statuses = data.shipmentsByStatus || {};

    pageView.innerHTML = `
        <div class="analytics-page">
        ${pageHeader("Operational analytics", "A summary of advanced operational records in this browser workspace.")}
        <div class="notice notice-info">These metrics summarize session-level application records. They are not on-chain analytics.</div>
        <section class="stats-grid">
            <article class="stat-card"><span>Total batches</span><strong>${Number(data.totalBatches) || 0}</strong></article>
            <article class="stat-card"><span>Batches with metadata</span><strong>${Number(data.batchesWithMetadata) || 0}</strong></article>
            <article class="stat-card"><span>Quality inspections</span><strong>${Number(data.totalInspections) || 0}</strong></article>
            <article class="stat-card"><span>Total shipments</span><strong>${Number(data.totalShipments) || 0}</strong></article>
        </section>
        <section class="detail-grid">
            <article class="panel">
                <div class="panel-header"><div><h2>Inspection outcomes</h2><p>Recorded quality inspections</p></div></div>
                <dl class="detail-list">
                    <div><dt>Passed</dt><dd>${Number(data.passedInspections) || 0}</dd></div>
                    <div><dt>Failed</dt><dd>${Number(data.failedInspections) || 0}</dd></div>
                    <div><dt>Conditional</dt><dd>${Number(data.conditionalInspections) || 0}</dd></div>
                </dl>
            </article>
            <article class="panel">
                <div class="panel-header"><div><h2>Shipment statuses</h2><p>Current shipment distribution</p></div></div>
                <dl class="detail-list">
                    ${["Planned", "In Transit", "Delivered", "Delayed", "Cancelled"].map(status => `<div><dt>${status}</dt><dd>${Number(statuses[status]) || 0}</dd></div>`).join("")}
                </dl>
            </article>
        </section>
        </div>`;
    iconRefresh();
}

async function renderAdvancedAudit() {
    const response = await api("/api/advanced/audit");
    const events = response.events || [];

    pageView.innerHTML = `
        ${pageHeader("Advanced audit history", "A chronological view of advanced operational changes.")}
        <div class="notice notice-info">This history contains application-level events private to this browser workspace. It is separate from Fabric transaction history.</div>
        <article class="panel">
            <div class="panel-header"><div><h2>Advanced events</h2><p>${events.length} event(s)</p></div><span class="subtle-label">SESSION DATA</span></div>
            ${events.length ? `<div class="history-list">${events.map(event => `
                <div class="history-record">
                    <div class="history-line"></div>
                    <strong>${escapeHTML(event.title || event.type || "Advanced event")}</strong>
                    <p>${event.batchId ? `Batch: ${escapeHTML(event.batchId)}` : "Workspace event"}</p>
                    <small>${escapeHTML(formatDate(event.recordedAt))}</small>
                </div>`).join("")}</div>` : emptyState("No advanced events", "Advanced operational changes will appear here.", "clipboard-list")}
        </article>`;
    iconRefresh();
}

async function renderSettings() {
    const health = await api("/api/health");
    const connected = health.fabric === "connected";

    pageView.innerHTML = `
        ${pageHeader("Settings", "Connection information and workspace configuration.")}
        <section class="settings-grid">
            <article class="panel">
                <div class="panel-header"><div><h2>Fabric connection</h2><p>Live status reported by the backend</p></div><span class="status-badge ${connected ? "registered" : "offline"}">${connected ? "Connected" : "Disconnected"}</span></div>
                <dl class="detail-list">
                    <div><dt>Application</dt><dd>Routenyll</dd></div>
                    <div><dt>Network</dt><dd>Hyperledger Fabric</dd></div>
                    <div><dt>Channel</dt><dd>${escapeHTML(health.channel || "Configured in backend")}</dd></div>
                    <div><dt>Chaincode</dt><dd>${escapeHTML(health.chaincode || "Configured in backend")}</dd></div>
                    <div><dt>Signing identity</dt><dd>Org1MSP</dd></div>
                    <div><dt>Connection</dt><dd>${connected ? "Available" : "Unavailable"}</dd></div>
                </dl>
            </article>
            <article class="panel">
                <div class="panel-header"><div><h2>Workspace behavior</h2><p>Current prototype configuration</p></div></div>
                <div class="settings-note">
                    <strong>Session-scoped records</strong>
                    <p>Batches, participants, and activity are shown only when recorded in the current browser session.</p>
                </div>
                <div class="settings-note">
                    <strong>Session expiry</strong>
                    <p>Session activity expires after 30 minutes of inactivity under the current backend configuration.</p>
                </div>
                <div class="settings-note">
                    <strong>Transfer signing</strong>
                    <p>The current backend uses Org1MSP credentials. Org2MSP signing is not configured yet.</p>
                </div>
                <div class="settings-note">
                    <strong>Advanced Mode</strong>
                    <p>Enable expanded batch records, quality inspections, shipment management, operational analytics, and advanced audit history.</p>
                    <button type="button" class="secondary-button"
                        data-action="toggle-advanced-mode"
                        aria-pressed="${isAdvancedModeEnabled()}">
                        ${isAdvancedModeEnabled() ? "Disable Advanced Mode" : "Enable Advanced Mode"}
                    </button>
                </div>
                <div class="settings-note" id="advanced-tutorial-settings" ${isAdvancedModeEnabled() ? "" : "hidden"}>
                    <strong>Advanced Mode guided tour</strong>
                    <p>Review shipment management, operational analytics, and advanced audit history.</p>
                    <button type="button" class="secondary-button" data-action="replay-advanced-tutorial">
                        <i data-lucide="book-open"></i> Replay Advanced Mode tutorial
                    </button>
                </div>
                <div class="settings-note">
                    <strong>Guided tour</strong>
                    <p>Review the Routenyll introduction and step-by-step workspace instructions.</p>
                    <button type="button" class="secondary-button" data-action="replay-tutorial">
                        <i data-lucide="book-open"></i> Replay tutorial
                    </button>
                </div>
                <div class="settings-note">
                    <strong>Demo administration</strong>
                    <p>Restart the demonstration environment. This control is not active during development.</p>
                    <button type="button" class="secondary-button" data-action="open-reset-demo">
                        <i data-lucide="refresh-ccw"></i> Restart demo
                    </button>
                </div>
            <div class="settings-note">
                    <strong>Interface</strong>
                    <p>Switch to the redesigned Routenyll experience.</p>
                    <a class="secondary-button interface-switch" href="/">Switch to Modern Interface</a>
                </div>
            </article>
        </section>`;
    iconRefresh();
}


const tutorialSteps = [
    {
        page: "overview",
        title: "Welcome to Routenyll",
        description: "Routenyll is a supply-chain tracking demo built with Hyperledger Fabric. It demonstrates how product batches and custody changes can be recorded and reviewed. This is a prototype environment, so use demonstration information rather than treating it as a production system."
    },
    {
        page: "overview",
        title: "Your workspace overview",
        description: "The Overview page summarizes the workspace, including batches, participants, custody transfers, and network status. Use the sidebar to move between the different parts of the application."
    },
    {
        page: "organizations",
        title: "Organizations and participants",
        description: "Add the organizations participating in your demonstration. Each organization has a type (Manufacturer, Distributor, or Market) and is recorded on the Hyperledger Fabric ledger, so it can be selected when registering batches."
    },
    {
        page: "batches",
        title: "Register and review batches",
        description: "The Batches page displays product batches available in the workspace. Use Register batch to enter a batch ID, product name, origin, and connected manufacturer. Submitting the form sends a registration transaction to the Fabric network."
    },
    {
        page: "transfers",
        title: "Track custody transfers",
        description: "The Transfers page lets you select a batch, choose its receiving organization, and add handoff notes. Submitting a transfer sends a custody transaction to Fabric. Review the details before submitting because this action changes the ledger."
    },
    {
        page: "activity",
        title: "Review transaction history",
        description: "Transaction history provides a view of activity recorded in the current workspace. Use it to review the actions demonstrated during your session. The displayed workspace history is session-scoped."
    },
    {
        page: "settings",
        title: "Advanced Mode",
        description: "Advanced Mode adds expanded supply-chain management features, including quality inspections, shipment management, operational analytics, and detailed audit history. You can enable or disable it here or later from Settings.",
        showAdvancedToggle: true
    },
    {
        page: "settings",
        title: "You're ready to explore",
        description: "That completes the Routenyll walkthrough. You can now explore the workspace and try its demo workflows. To view these instructions again at any time, open Settings and click Replay tutorial. The walkthrough itself never submits transactions."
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
        `STEP ${tutorialIndex + 1} OF ${tutorialSteps.length}`;

    document.getElementById("tutorial-title").textContent = step.title;
    document.getElementById("tutorial-description").textContent = step.description;

    document.getElementById("tutorial-progress-fill").style.width =
        `${((tutorialIndex + 1) / tutorialSteps.length) * 100}%`;

    document.getElementById("tutorial-back").disabled = tutorialIndex === 0;

    const nextButton = document.getElementById("tutorial-next");
    nextButton.innerHTML = tutorialIndex === tutorialSteps.length - 1
        ? 'Finish <span aria-hidden="true">✓</span>'
        : 'Next <span aria-hidden="true">→</span>';

    const advancedToggle = document.getElementById("tutorial-advanced-toggle");
    if (advancedToggle) {
        advancedToggle.hidden = !step.showAdvancedToggle;
        advancedToggle.textContent = isAdvancedModeEnabled()
            ? "Disable Advanced Mode"
            : "Enable Advanced Mode";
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
        title: "Shipment management",
        description: "The Shipments page provides an expanded view of product movement. Review shipment records and their associated batches to follow logistics activity across the supply chain."
    },
    {
        page: "analytics",
        title: "Operational analytics",
        description: "Analytics summarizes activity across the workspace. Use these views to examine batch and supply-chain activity recorded during your demonstration."
    },
    {
        page: "audit",
        title: "Advanced audit history",
        description: "The advanced audit history provides a more detailed view of recorded operations, helping you review changes and trace activity across the demonstration."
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
        `ADVANCED · STEP ${advancedTutorialIndex + 1} OF ${advancedTutorialSteps.length}`;
    document.getElementById("tutorial-title").textContent = step.title;
    document.getElementById("tutorial-description").textContent = step.description;
    document.getElementById("tutorial-progress-fill").style.width =
        `${((advancedTutorialIndex + 1) / advancedTutorialSteps.length) * 100}%`;
    document.getElementById("tutorial-back").disabled = advancedTutorialIndex === 0;

    document.getElementById("tutorial-next").innerHTML =
        advancedTutorialIndex === advancedTutorialSteps.length - 1
            ? 'Finish <span aria-hidden="true">✓</span>'
            : 'Next <span aria-hidden="true">→</span>';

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
    document.getElementById("breadcrumb-current").textContent = pageTitles[currentPage];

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
            ${pageHeader(pageTitles[currentPage], "The requested workspace data could not be loaded.")}
            ${errorState(error.message)}
            <button class="secondary-button" data-action="refresh"><i data-lucide="refresh-cw"></i>Try again</button>`;
        iconRefresh();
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
        navigate("transfers");
        setTimeout(() => {
            const select = document.getElementById("transfer-batch");
            if (select) select.value = transfer.dataset.transferBatch;
        }, 0);
        return;
    }

    if (event.target.closest('[data-action="register"]')) {
        openRegisterModal();
        return;
    }

    if (event.target.closest('[data-action="refresh"]') || event.target.closest("#refresh-button")) {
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
                `<option value="${escapeHTML(org.id)}">${escapeHTML(org.name)}${org.country ? ` · ${escapeHTML(org.country)}` : ""}</option>`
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
        registerMessage.style.color = "#65c98b";
        registerForm.reset();
        await renderPage(currentPage);
        setTimeout(closeRegisterModal, 900);
    } catch (error) {
        registerMessage.textContent = error.message;
        registerMessage.style.color = "#f08b8b";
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
            message.style.color = "#65c98b";
            message.textContent = result.message || "Custody transfer submitted.";
            await loadWorkspaceData();
            setTimeout(() => renderBatchDetails(batchId), 700);
        } catch (error) {
            message.style.color = "#f08b8b";
            message.textContent = error.message;
        } finally {
            button.disabled = false;
            button.innerHTML = '<i data-lucide="send"></i>Submit custody transfer';
            iconRefresh();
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
        button.textContent = "Adding participant...";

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
            message.style.color = "#f08b8b";
            message.textContent = error.message;
            button.disabled = false;
            button.textContent = "Add participant";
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
