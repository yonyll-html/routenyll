(function (root) {
    const storageKey = "routenyll-hidden-organizations-v1";

    function getHiddenOrganizationIds(storage = root.localStorage) {
        try {
            const ids = JSON.parse(storage.getItem(storageKey));
            return new Set(Array.isArray(ids) ? ids.map(String) : []);
        } catch {
            return new Set();
        }
    }

    function hideCurrentOrganizations(organizations, storage = root.localStorage) {
        const hidden = getHiddenOrganizationIds(storage);

        organizations.forEach(org => {
            if (org.id) hidden.add(String(org.id));
        });

        storage.setItem(storageKey, JSON.stringify([...hidden]));
    }

    function applyOrganizationVisibility(organizations, storage = root.localStorage) {
        const hidden = getHiddenOrganizationIds(storage);
        return organizations.filter(org => !hidden.has(String(org.id)));
    }

    const api = {
        getHiddenOrganizationIds,
        hideCurrentOrganizations,
        applyOrganizationVisibility
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    } else {
        root.RoutenyllOrganizationVisibility = api;
    }
})(globalThis);
