// content.js — injected into every page
// Listens for messages from the popup/service worker

function findElement(entry) {
    let el = null;

    if (entry?.selector) {
        try {
            el = document.querySelector(entry.selector);
        } catch (_err) {
            // Ignore invalid selectors from model output.
        }
    }

    if (!el && entry?.id) {
        el = document.getElementById(entry.id);
    }

    if (!el && entry?.name) {
        try {
            const escapedName = CSS.escape(String(entry.name));
            el = document.querySelector(`[name="${escapedName}"]`);
        } catch (_err) {
            // Ignore invalid names/selectors.
        }
    }

    return el;
}

function assignValue(el, value) {
    const tag = (el.tagName || "").toLowerCase();
    const type = (el.type || "").toLowerCase();
    const strValue = String(value);

    if (tag === "select") {
        const options = Array.from(el.options || []);
        const matched =
            options.find((opt) => opt.value.toLowerCase() === strValue.toLowerCase()) ||
            options.find((opt) => opt.textContent.trim().toLowerCase() === strValue.toLowerCase());
        if (matched) {
            el.value = matched.value;
        }
    } else if (type === "checkbox") {
        el.checked = ["true", "1", "yes", "on"].includes(strValue.toLowerCase());
    } else if (type === "radio") {
        const escapedName = CSS.escape(String(el.name || ""));
        const radios = document.querySelectorAll(`[name="${escapedName}"]`);
        for (const radio of radios) {
            if (String(radio.value).toLowerCase() === strValue.toLowerCase()) {
                radio.checked = true;
            }
        }
    } else {
        el.value = strValue;
    }

    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
}

function runFillPlan(fillPlan) {
    const mappings = Array.isArray(fillPlan?.mappings) ? fillPlan.mappings : [];
    const meta = fillPlan?.meta || {};
    const profile = fillPlan?.profile || {};

    let filled = 0;

    for (const entry of mappings) {
        if (!entry || entry.value === undefined || entry.value === null || entry.value === "") {
            continue;
        }

        const el = findElement(entry);
        if (!el) {
            continue;
        }

        assignValue(el, entry.value);
        filled += 1;
    }

    window.__AUTO_FILL_PLAN__ = meta;
    window.__AUTO_FILL_PROFILE__ = profile;
    window.__AUTO_FILL_MAPPINGS__ = mappings;
    window.__AUTO_FILL_FILLED_COUNT__ = filled;

    console.log(`[Auto-Fill] Filled ${filled} of ${mappings.length} fields`);
    if (mappings.length) {
        console.log("[Auto-Fill][Mappings]", mappings);
    }
    if (!meta.isVacationPage) {
        console.warn("[Auto-Fill] Page not detected as a vacation page — no fields filled.");
    }

    return { success: true, filled, total: mappings.length };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === "GET_HTML") {
        const html = document.documentElement.outerHTML;
        const sizeKb = (new TextEncoder().encode(html).length / 1024).toFixed(2);
        console.info("[Auto-Fill][ContentScript] GET_HTML received");
        console.info("[Auto-Fill][ContentScript] Size KB:", sizeKb);
        console.info("[Auto-Fill][ContentScript] Characters:", html.length);
        console.log("[Auto-Fill][ContentScript] Full HTML:", html);
        console.group("[Auto-Fill] HTML Grabbed");
        console.log(`Size: ${sizeKb} KB`);
        console.log(`Characters: ${html.length}`);
        console.log("Content (first 2000 chars):", html.slice(0, 2000));
        console.log("Full HTML:", html);
        console.groupEnd();
        sendResponse({ html });
        return true;
    }

    if (message.action === "RUN_FILL_PLAN") {
        try {
            const result = runFillPlan(message.fillPlan);
            sendResponse(result);
        } catch (err) {
            sendResponse({ success: false, error: err.message });
        }
        return true;
    }
});
