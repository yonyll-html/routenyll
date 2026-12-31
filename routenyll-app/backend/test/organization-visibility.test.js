const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getHiddenOrganizationIds,
    hideCurrentOrganizations,
    applyOrganizationVisibility
} = require("../../frontend/js/organization-visibility");

function createStorage(initial = {}) {
    const values = new Map(Object.entries(initial));

    return {
        getItem(key) {
            return values.has(key) ? values.get(key) : null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        }
    };
}

const key = "routenyll-hidden-organizations-v1";

test("reset hides organizations that already exist", () => {
    const storage = createStorage();
    const existing = [
        { id: "org-1", name: "Manufacturer One" },
        { id: "org-2", name: "Distributor Two" }
    ];

    hideCurrentOrganizations(existing, storage);

    assert.deepEqual(applyOrganizationVisibility(existing, storage), []);
});

test("organizations registered after reset remain visible", () => {
    const storage = createStorage();

    hideCurrentOrganizations([{ id: "old-org", name: "Old Org" }], storage);

    const organizations = [
        { id: "old-org", name: "Old Org" },
        { id: "new-org", name: "New Org" }
    ];

    assert.deepEqual(
        applyOrganizationVisibility(organizations, storage).map(org => org.id),
        ["new-org"]
    );
});

test("hidden organizations remain hidden after storage is reused", () => {
    const storage = createStorage();

    hideCurrentOrganizations([{ id: "org-1", name: "Org One" }], storage);

    const refreshedStorage = createStorage({
        [key]: storage.getItem(key)
    });

    assert.deepEqual(
        applyOrganizationVisibility([{ id: "org-1" }, { id: "org-2" }], refreshedStorage)
            .map(org => org.id),
        ["org-2"]
    );
});

test("organization visibility is isolated between browser storage instances", () => {
    const browserA = createStorage();
    const browserB = createStorage();

    hideCurrentOrganizations([{ id: "org-1" }], browserA);

    assert.deepEqual(
        applyOrganizationVisibility([{ id: "org-1" }], browserA),
        []
    );
    assert.deepEqual(
        applyOrganizationVisibility([{ id: "org-1" }], browserB).map(org => org.id),
        ["org-1"]
    );
});

test("invalid stored data does not hide organizations", () => {
    const storage = createStorage({
        [key]: "not valid JSON"
    });

    assert.equal(getHiddenOrganizationIds(storage).size, 0);
    assert.equal(
        applyOrganizationVisibility([{ id: "org-1" }], storage).length,
        1
    );
});
