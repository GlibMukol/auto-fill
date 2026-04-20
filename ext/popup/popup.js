// popup.js — orchestrates the full grab → send → preview → run flow

const API_STORAGE_KEY = "autoFillApiUrl";

// DOM refs
const statusEl = document.getElementById("status");
const apiUrlInput = document.getElementById("apiUrl");
const btnGrab = document.getElementById("btnGrab");
const htmlSection = document.getElementById("htmlSection");
const htmlPreview = document.getElementById("htmlPreview");
const htmlSizeEl = document.getElementById("htmlSize");
const btnCopyHtml = document.getElementById("btnCopyHtml");
const btnDownloadHtml = document.getElementById("btnDownloadHtml");
const scriptSection = document.getElementById("scriptSection");
const scriptPreview = document.getElementById("scriptPreview");
const btnCopyScript = document.getElementById("btnCopyScript");
const btnRun = document.getElementById("btnRun");
const resultEl = document.getElementById("result");

const DEFAULT_API_URL = "http://localhost:3000/analyze";

// Persist API URL
chrome.storage.local.get([API_STORAGE_KEY], (data) => {
    apiUrlInput.value = data[API_STORAGE_KEY] || DEFAULT_API_URL;
});

apiUrlInput.addEventListener("change", () => {
    chrome.storage.local.set({ [API_STORAGE_KEY]: apiUrlInput.value.trim() });
});

// Helpers
function setStatus(text, type = "idle") {
    statusEl.textContent = text;
    statusEl.className = `status ${type}`;
}

function setResult(text, type = "success") {
    resultEl.textContent = text;
    resultEl.className = type;
    resultEl.hidden = false;
}

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Step 1: Grab HTML from active tab via service worker relay
async function grabHtml() {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: "GET_HTML" }, (response) => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else if (response?.error) {
                reject(new Error(response.error));
            } else {
                resolve(response.html);
            }
        });
    });
}

function buildFillPlanFromApi(data) {
    if (data.fillPlan && typeof data.fillPlan === "object") {
        return data.fillPlan;
    }

    const mappings = Array.isArray(data.mappings) ? data.mappings : [];
    const meta = {
        isVacationPage: Boolean(data.isVacationPage),
        hasForm: Boolean(data.hasForm),
        analysis: data.analysis || "",
    };
    const profile = data.profile && typeof data.profile === "object" ? data.profile : {};

    return { mappings, meta, profile };
}

// Step 2: Send HTML to external API, receive fill plan (+ optional script preview)
async function sendToApi(html, apiUrl) {
    const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html }),
    });

    if (!response.ok) {
        throw new Error(`API responded with status ${response.status}`);
    }

    const data = await response.json();

    return {
        script: typeof data.script === "string" ? data.script : "",
        fillPlan: buildFillPlanFromApi(data),
    };
}

// Step 3: Execute fill plan on the active tab via service worker relay
async function runFillPlan(fillPlan) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: "RUN_FILL_PLAN", fillPlan }, (response) => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else if (response?.error) {
                reject(new Error(response.error));
            } else {
                resolve(response || { success: true });
            }
        });
    });
}

// Main grab & send flow
btnGrab.addEventListener("click", async () => {
    const apiUrl = apiUrlInput.value.trim();
    // alert()

    // // Validate URL only if provided
    // if (apiUrl) {
    //     try {
    //         new URL(apiUrl);
    //     } catch {
    //         setStatus("Invalid API URL.", "error");
    //         return;
    //     }
    // }

    btnGrab.disabled = true;
    htmlSection.hidden = true;
    scriptSection.hidden = true;
    resultEl.hidden = true;

    try {
        // Grab HTML — always runs, with or without API URL
        setStatus("Grabbing page HTML…", "loading");
        const html = await grabHtml();

        // Always log grabbed content in popup console for testing visibility.
        console.group("[Auto-Fill][Popup] HTML Grabbed");
        console.log("Characters:", html.length);
        console.log("Content (first 2000 chars):", html.slice(0, 2000));
        console.log("Full HTML:", html);
        console.groupEnd();

        const sizeLabel = formatBytes(new TextEncoder().encode(html).length);
        htmlPreview.value = html;
        htmlSizeEl.textContent = `(${sizeLabel})`;
        htmlSection.hidden = false;

        if (!apiUrl) {
            setStatus(`HTML grabbed (${sizeLabel}) — no API endpoint set, skipping send.`, "success");
            return;
        }

        // Send to API
        setStatus(`Sending ${sizeLabel} to API…`, "loading");
        const { fillPlan } = await sendToApi(html, apiUrl);

        if (fillPlan) {
            console.group("[Auto-Fill][Popup] Fill Plan Returned By API");
            console.log(fillPlan);
            console.groupEnd();
        }

        scriptPreview.value = JSON.stringify(fillPlan, null, 2);
        scriptSection.hidden = false;

        setStatus("Fill plan received — click Run to apply it safely.", "success");
    } catch (err) {
        setStatus(`Error: ${err.message}`, "error");
    } finally {
        btnGrab.disabled = false;
    }
});

// Copy HTML
btnCopyHtml.addEventListener("click", () => {
    navigator.clipboard.writeText(htmlPreview.value).then(() => {
        setResult("HTML copied to clipboard.");
    });
});

// Download HTML
btnDownloadHtml.addEventListener("click", () => {
    const blob = new Blob([htmlPreview.value], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `page-${Date.now()}.html`;
    a.click();
    URL.revokeObjectURL(url);
});

// Copy Script
btnCopyScript.addEventListener("click", () => {
    navigator.clipboard.writeText(scriptPreview.value).then(() => {
        setResult("Script copied to clipboard.");
    });
});

// Run Fill Plan
btnRun.addEventListener("click", async () => {
    const raw = scriptPreview.value.trim();
    if (!raw) {
        setResult("No fill plan to run.", "error");
        return;
    }

    let fillPlan;
    try {
        fillPlan = JSON.parse(raw);
    } catch {
        setResult("Preview is not valid JSON fill plan.", "error");
        return;
    }

    btnRun.disabled = true;
    setStatus("Applying fill plan on page…", "loading");

    try {
        const result = await runFillPlan(fillPlan);
        const filled = typeof result.filled === "number" ? result.filled : 0;
        const total = typeof result.total === "number" ? result.total : 0;
        setStatus("Fill plan executed successfully.", "success");
        setResult(`Filled ${filled} of ${total} fields.`);
    } catch (err) {
        setStatus("Fill execution failed.", "error");
        setResult(`Error: ${err.message}`, "error");
    } finally {
        btnRun.disabled = false;
    }
});
