async function loadActivity() {
    const activityList = document.getElementById("activity-list");

    if (!activityList) return;

    const response = await fetch("/api/activity");

    if (!response.ok) {
        throw new Error("Unable to load session activity.");
    }

    const events = await response.json();

    activityList.replaceChildren();

    if (!events.length) {
        const emptyMessage = document.createElement("p");
        emptyMessage.className = "activity-empty";
        emptyMessage.textContent = "No activity recorded in this session.";
        activityList.appendChild(emptyMessage);
        return;
    }

    events.forEach((event) => {
        const item = document.createElement("div");
        item.className = "activity-item";

        const marker = document.createElement("div");
        marker.className = "activity-marker";

        const icon = document.createElement("i");

        if (event.type === "batch_registered") {
            marker.classList.add("green-marker");
            icon.setAttribute("data-lucide", "package-plus");
        } else if (event.type === "custody_transferred") {
            marker.classList.add("purple-marker");
            icon.setAttribute("data-lucide", "arrow-right-left");
        } else {
            marker.classList.add("blue-marker");
            icon.setAttribute("data-lucide", "building-2");
        }

        marker.appendChild(icon);

        const details = document.createElement("div");
        details.className = "activity-details";

        const title = document.createElement("strong");
        title.textContent = event.title;

        const description = document.createElement("p");

        if (event.type === "custody_transferred") {
            description.textContent =
                `${event.batchId} · ${event.previousCustodian} → ${event.newCustodian}`;
        } else if (event.batchId) {
            description.textContent =
                `${event.batchId} · ${event.description || ""}`;
        } else {
            description.textContent = event.description || "";
        }

        const timestamp = document.createElement("span");
        timestamp.textContent = new Date(event.recordedAt).toLocaleString();

        details.append(title, description, timestamp);
        item.append(marker, details);
        activityList.appendChild(item);
    });

    if (window.lucide) {
        lucide.createIcons();
    }
}

async function loadDashboard() {
    const tableBody = document.getElementById("batch-table-body");

    try {
        const response = await fetch("/api/batches");

        if (!response.ok) {
            throw new Error(`API returned ${response.status}`);
        }

        const batches = await response.json();

        if (!Array.isArray(batches)) {
            throw new Error("Unexpected batch response format");
        }

        tableBody.innerHTML = "";

        batches.forEach((batch) => {
            const row = document.createElement("tr");

            const productCell = document.createElement("td");
            const productName = document.createElement("div");
            const category = document.createElement("small");

            productName.className = "product-name";
            productName.textContent = batch.productName;

            category.textContent = batch.productName.toLowerCase().includes("tea")
                ? "Tea"
                : batch.productName.toLowerCase().includes("coffee")
                    ? "Coffee"
                    : "Product";

            productCell.append(productName, category);

            const idCell = document.createElement("td");
            idCell.className = "mono";
            idCell.textContent = batch.batchId;

            const originCell = document.createElement("td");
            originCell.textContent = batch.origin;

            const custodianCell = document.createElement("td");
            const organization = document.createElement("span");
            organization.className = "org-tag purple-tag";
            organization.textContent = batch.currentCustodian;
            custodianCell.appendChild(organization);

            const statusCell = document.createElement("td");
            const status = document.createElement("span");
            status.className = "status-badge registered";
            status.textContent = batch.status;
            statusCell.appendChild(status);

            row.append(
                productCell,
                idCell,
                originCell,
                custodianCell,
                statusCell
            );

            tableBody.appendChild(row);
        });

        const activityResponse = await fetch("/api/batches/activity-counts");

        if (!activityResponse.ok) {
            throw new Error("Unable to load Routenyll activity counts");
        }

        const activityData = await activityResponse.json();

        const metrics = document.querySelectorAll(
            ".stats-grid .stat-card .stat-number"
        );

        if (metrics[0]) {
            metrics[0].textContent = String(activityData.totalBatches).padStart(2, "0");
        }

        if (metrics[2]) {
            metrics[2].textContent = String(activityData.custodyTransfers);
        }

        const organizationResponse = await fetch("/api/organizations");

        if (!organizationResponse.ok) {
            throw new Error("Unable to load organization count");
        }

        const organizationData = await organizationResponse.json();

        const organizationMetric = document.querySelectorAll(
            ".stats-grid .stat-card .stat-number"
        )[1];

        if (organizationMetric) {
            organizationMetric.textContent = String(organizationData.count);
        }

        await loadActivity();

    } catch (error) {
        console.error("Dashboard loading failed:", error);

        tableBody.innerHTML = `
            <tr>
                <td colspan="5">Unable to load batches from Fabric.</td>
            </tr>
        `;
    }
}

if (window.lucide) {
    lucide.createIcons();
}

loadDashboard();

// Batch registration modal
const registerButton = document.getElementById("register-button");
const registerModal = document.getElementById("register-modal");
const registerForm = document.getElementById("register-form");
const closeRegisterButton = document.getElementById("close-register-modal");
const cancelRegisterButton = document.getElementById("cancel-register");
const registerMessage = document.getElementById("register-message");
const submitRegisterButton = document.getElementById("submit-register");

function openRegisterModal() {
    registerMessage.textContent = "";
    registerMessage.style.color = "";
    registerModal.hidden = false;
    document.getElementById("batch-id").focus();
}

function closeRegisterModal() {
    registerModal.hidden = true;
    registerForm.reset();
    registerMessage.textContent = "";
    registerMessage.style.color = "";
}

registerButton.addEventListener("click", openRegisterModal);
closeRegisterButton.addEventListener("click", closeRegisterModal);
cancelRegisterButton.addEventListener("click", closeRegisterModal);

registerModal.addEventListener("click", (event) => {
    if (event.target === registerModal) {
        closeRegisterModal();
    }
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !registerModal.hidden) {
        closeRegisterModal();
    }
});

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(registerForm);

    const batch = {
        batchId: formData.get("batchId").trim(),
        productName: formData.get("productName").trim(),
        origin: formData.get("origin").trim()
    };

    submitRegisterButton.disabled = true;
    submitRegisterButton.textContent = "Registering...";
    registerMessage.style.color = "#aaa3b5";
    registerMessage.textContent = "Submitting batch to Hyperledger Fabric...";

    try {
        const response = await fetch("/api/batches", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(batch)
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || result.message || "Batch registration failed.");
        }

        registerMessage.style.color = "#65c98b";
        registerMessage.textContent =
            `Successfully registered ${result.batchId || batch.batchId}.`;

        await loadDashboard();

        registerForm.reset();

    } catch (error) {
        console.error("Batch registration failed:", error);
        registerMessage.style.color = "#f08b8b";
        registerMessage.textContent = error.message;

    } finally {
        submitRegisterButton.disabled = false;
        submitRegisterButton.textContent = "Register batch";
    }
});
