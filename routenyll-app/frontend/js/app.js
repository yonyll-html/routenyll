const pageView = document.getElementById("page-view");
const pageTitles = {
    overview: "Overview",
    batches: "Batches",
    transfers: "Transfers",
    activity: "Transaction history",
    organizations: "Organizations",
    settings: "Settings"
};

let currentPage = "overview";
let selectedBatchId = null;
let cachedBatches = [];
let cachedOrganizations = [];
let cachedEvents = [];

const advancedModeKey = "routenyll-advanced-mode";

function isAdvancedModeEnabled() {
    return localStorage.getItem(advancedModeKey) === "true";
}

function toggleAdvancedMode() {
    const enabled = !isAdvancedModeEnabled();
    localStorage.setItem(advancedModeKey, String(enabled));
    document.documentElement.dataset.theme = enabled ? "advanced" : "standard";

    document.querySelectorAll('[data-action="toggle-advanced-mode"]').forEach(button => {
        button.textContent = enabled ? "Disable Advanced Mode" : "Enable Advanced Mode";
        button.setAttribute("aria-pressed", String(enabled));
    });
}

// Restore the selected theme when the app loads.
document.documentElement.dataset.theme = isAdvancedModeEnabled() ? "advanced" : "standard";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

async function api(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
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

const demoResetKey = "routenyll-demo-reset-v1";

function getDemoResetState() {
    try {
        return JSON.parse(localStorage.getItem(demoResetKey)) || {
            batchIds: [], organizationIds: [], eventRecords: []
        };
    } catch {
        return { batchIds: [], organizationIds: [], eventRecords: [] };
    }
}

function applyDemoResetFilter() {
    const state = getDemoResetState();
    const hiddenBatches = new Set(state.batchIds);
    const hiddenOrganizations = new Set(state.organizationIds);
    const hiddenEvents = new Set(state.eventRecords);

    cachedBatches = cachedBatches.filter(batch => !hiddenBatches.has(batch.batchId));
    cachedOrganizations = cachedOrganizations.filter(org => !hiddenOrganizations.has(org.id));
    cachedEvents = cachedEvents.filter(event => !hiddenEvents.has(JSON.stringify(event)));
}

async function restartDemoLocally() {
    const [batches, organizations, events] = await Promise.all([
        api("/api/batches"),
        api("/api/organizations"),
        api("/api/activity")
    ]);

    const state = getDemoResetState();

    state.batchIds = [...new Set([
        ...state.batchIds,
        ...(batches.batches || []).map(batch => batch.batchId)
    ])];

    state.organizationIds = [...new Set([
        ...state.organizationIds,
        ...(organizations.organizations || []).map(org => org.id)
    ])];

    state.eventRecords = [...new Set([
        ...state.eventRecords,
        ...(Array.isArray(events) ? events.map(event => JSON.stringify(event)) : [])
    ])];

    localStorage.setItem(demoResetKey, JSON.stringify(state));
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
    cachedOrganizations = organizations.organizations || [];
    cachedEvents = Array.isArray(events) ? events : [];
    applyDemoResetFilter();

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
        </section>`;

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
    showTutorialStep(0);
}

let tutorialNoticeTimer;

function finishTutorial(skipped = false) {
    localStorage.setItem("routenyll-tutorial-completed", "true");
    document.getElementById("tutorial-overlay").hidden = true;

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
            settings: renderSettings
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

document.addEventListener("click", event => {
    const tutorialControl = event.target.closest("[data-tutorial]");
    if (tutorialControl) {
        const action = tutorialControl.dataset.tutorial;

        if (action === "next") {
            if (tutorialIndex === tutorialSteps.length - 1) {
                finishTutorial();
            } else {
                showTutorialStep(tutorialIndex + 1);
            }
        } else if (action === "back") {
            showTutorialStep(tutorialIndex - 1);
        } else if (action === "skip") {
            finishTutorial(true);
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
        cachedOrganizations = result.organizations || [];
      applyDemoResetFilter();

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

renderPage(location.hash.slice(1) || "overview").then(() => {
    if (!localStorage.getItem("routenyll-tutorial-completed")) {
        startTutorial();
    }
});
