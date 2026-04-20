const axios = require("axios");
const http = require("http");
const https = require("https");
const config = require("../config");

const httpAgent = new http.Agent({ keepAlive: false });
const httpsAgent = new https.Agent({ keepAlive: false });

const modelState = {
    provider: "mistral",
    model: config.MISTRAL_MODEL,
    ready: false,
    lastError: null,
    lastCheckedAt: null,
    required: config.MISTRAL_REQUIRED,
    baseUrl: config.MISTRAL_BASE_URL,
};

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildUrl(baseUrl, endpointPath) {
    const normalizedBase = String(baseUrl || "").replace(/\/$/, "");
    const normalizedPath = String(endpointPath || "").startsWith("/")
        ? endpointPath
        : `/${endpointPath}`;
    return `${normalizedBase}${normalizedPath}`;
}

function getRequestHeaders() {
    if (!config.MISTRAL_API_KEY) {
        throw new Error("Missing MISTRAL_API_KEY. Set it in your environment.");
    }

    return {
        Authorization: `Bearer ${config.MISTRAL_API_KEY}`,
        "Content-Type": "application/json",
    };
}

async function fetchJson(url, options = {}, timeoutMs = config.MISTRAL_TIMEOUT_MS) {
    try {
        const { body, ...restOptions } = options;
        const response = await axios({
            url,
            timeout: timeoutMs,
            httpAgent,
            httpsAgent,
            ...(body !== undefined ? { data: body } : {}),
            ...restOptions,
        });
        return response.data || {};
    } catch (err) {
        if (err.code === "ECONNABORTED") {
            throw new Error(`Mistral request timed out after ${timeoutMs}ms`);
        }

        const status = err.response && err.response.status;
        const apiError =
            err.response && err.response.data && err.response.data.error
                ? err.response.data.error.message || err.response.data.error
                : null;

        if (status) {
            throw new Error(`Mistral HTTP ${status}: ${String(apiError || err.message).slice(0, 400)}`);
        }

        throw new Error(`Mistral request failed: ${err.message}`);
    }
}

async function listModels() {
    const url = buildUrl(config.MISTRAL_BASE_URL, config.MISTRAL_MODELS_PATH);
    const data = await fetchJson(url, {
        method: "GET",
        headers: getRequestHeaders(),
    });

    if (!Array.isArray(data.data)) {
        return [];
    }

    return data.data
        .map((item) => (item && item.id ? String(item.id) : ""))
        .filter(Boolean);
}

function chooseModel(availableModels) {
    if (Array.isArray(availableModels) && availableModels.includes(config.MISTRAL_MODEL)) {
        return config.MISTRAL_MODEL;
    }

    if (config.MISTRAL_STRICT_MODEL) {
        const available = Array.isArray(availableModels) && availableModels.length > 0
            ? availableModels.join(", ")
            : "none";
        throw new Error(
            `Configured model '${config.MISTRAL_MODEL}' was not found at ${config.MISTRAL_BASE_URL}${config.MISTRAL_MODELS_PATH}. Available models: ${available}`
        );
    }

    if (Array.isArray(availableModels) && availableModels.length > 0) {
        return availableModels[0];
    }

    return config.MISTRAL_MODEL;
}

function normalizeAnalysisText(text) {
    const firstLine = String(text || "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.length > 0) || "No analysis generated.";

    return firstLine.slice(0, 240);
}

function extractJsonObjectFromText(text) {
    const raw = String(text || "").trim();
    if (!raw) {
        return null;
    }

    const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    const candidate = fencedMatch ? fencedMatch[1] : raw;

    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
        return null;
    }

    const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
    try {
        return JSON.parse(jsonSlice);
    } catch (_err) {
        return null;
    }
}

function extractJsonArrayFromText(text) {
    const raw = String(text || "").trim();
    if (!raw) return null;

    const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    const candidate = fencedMatch ? fencedMatch[1] : raw;

    const firstBracket = candidate.indexOf("[");
    const lastBracket = candidate.lastIndexOf("]");
    if (firstBracket === -1 || lastBracket <= firstBracket) return null;

    try {
        const parsed = JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
        return Array.isArray(parsed) ? parsed : null;
    } catch (_err) {
        return null;
    }
}

function decodeJsonStringFragment(fragment) {
    if (typeof fragment !== "string") return "";
    try {
        return JSON.parse(`"${fragment}"`);
    } catch (_err) {
        return fragment.replace(/\\"/g, '"').replace(/\\n/g, " ").trim();
    }
}

function extractCompleteObjectsFromArrayText(arrayText) {
    const text = String(arrayText || "");
    if (!text.startsWith("[")) return [];

    const objectSlices = [];
    let inString = false;
    let escaped = false;
    let bracketDepth = 0;
    let braceDepth = 0;
    let objectStart = -1;

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];

        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === '"') {
                inString = false;
            }
            continue;
        }

        if (ch === '"') {
            inString = true;
            continue;
        }

        if (ch === "[") {
            bracketDepth += 1;
            continue;
        }

        if (ch === "]") {
            bracketDepth -= 1;
            if (bracketDepth <= 0) break;
            continue;
        }

        if (bracketDepth !== 1) continue;

        if (ch === "{") {
            if (braceDepth === 0) objectStart = i;
            braceDepth += 1;
            continue;
        }

        if (ch === "}") {
            if (braceDepth > 0) {
                braceDepth -= 1;
                if (braceDepth === 0 && objectStart >= 0) {
                    objectSlices.push(text.slice(objectStart, i + 1));
                    objectStart = -1;
                }
            }
        }
    }

    const objects = [];
    for (const slice of objectSlices) {
        try {
            const parsed = JSON.parse(slice);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                objects.push(parsed);
            }
        } catch (_err) {
            // Ignore malformed trailing objects; keep complete ones.
        }
    }

    return objects;
}

function normalizeAnalysisInputs(inputs) {
    if (!Array.isArray(inputs)) return [];

    return inputs
        .filter((item) => item && typeof item === "object")
        .map((item) => ({
            selector: String(item.selector || "").slice(0, 160),
            id: String(item.id || "").slice(0, 120),
            name: String(item.name || "").slice(0, 120),
            type: String(item.type || "text").toLowerCase().slice(0, 40),
            label: String(item.label || "").slice(0, 160),
            fillKey: String(item.fillKey || "").slice(0, 40),
            required: Boolean(item.required),
        }))
        .filter((item) => item.selector || item.id || item.name);
}

function extractLooseAnalysisFromText(text) {
    const raw = String(text || "");
    if (!raw.trim()) return null;

    const isVacationPageMatch = raw.match(/"isVacationPage"\s*:\s*(true|false)/i);
    const hasFormMatch = raw.match(/"hasForm"\s*:\s*(true|false)/i);
    const summaryMatch = raw.match(/"summary"\s*:\s*"((?:\\.|[^"\\])*)"/i);

    const inputsAnchor = raw.search(/"inputs"\s*:\s*\[/i);
    let inputs = [];
    if (inputsAnchor >= 0) {
        const bracketIndex = raw.indexOf("[", inputsAnchor);
        if (bracketIndex >= 0) {
            inputs = extractCompleteObjectsFromArrayText(raw.slice(bracketIndex));
        }
    }

    const hasAnySignal = Boolean(isVacationPageMatch || hasFormMatch || summaryMatch || inputs.length > 0);
    if (!hasAnySignal) return null;

    const inferredHasForm = hasFormMatch
        ? String(hasFormMatch[1]).toLowerCase() === "true"
        : inputs.length > 0;

    return {
        isVacationPage: isVacationPageMatch
            ? String(isVacationPageMatch[1]).toLowerCase() === "true"
            : false,
        hasForm: inferredHasForm,
        summary: summaryMatch
            ? decodeJsonStringFragment(summaryMatch[1]).slice(0, 240)
            : normalizeAnalysisText(raw),
        inputs: normalizeAnalysisInputs(inputs),
    };
}

function compactFormContextForAnalysis(formContext) {
    const source = formContext && typeof formContext === "object" ? formContext : {};
    const allInputs = Array.isArray(source.inputs) ? source.inputs : [];
    const maxInputs = Math.max(1, Number(config.MISTRAL_ANALYSIS_MAX_INPUTS || 18));

    const compactInputs = allInputs
        .slice(0, maxInputs)
        .map((input) => ({
            tag: String(input.tag || ""),
            type: String(input.type || "text").toLowerCase(),
            id: String(input.id || "").slice(0, 120),
            name: String(input.name || "").slice(0, 120),
            label: String(input.label || "").slice(0, 120),
            placeholder: String(input.placeholder || "").slice(0, 120),
            required: Boolean(input.required),
        }));

    return {
        title: String(source.title || "").slice(0, 200),
        headings: Array.isArray(source.headings)
            ? source.headings.slice(0, 8).map((h) => String(h || "").slice(0, 120))
            : [],
        forms: Array.isArray(source.forms)
            ? source.forms.slice(0, 4).map((form) => ({
                id: String((form && form.id) || "").slice(0, 120),
                action: String((form && form.action) || "").slice(0, 180),
                method: String((form && form.method) || "GET").toUpperCase(),
            }))
            : [],
        inputs: compactInputs,
        inputCount: allInputs.length,
        truncatedInputCount: Math.max(0, allInputs.length - compactInputs.length),
    };
}

function extractMessageContent(responseData) {
    const choice =
        responseData && Array.isArray(responseData.choices) && responseData.choices.length > 0
            ? responseData.choices[0]
            : null;

    const content =
        (choice && choice.message && choice.message.content) ||
        (choice && choice.text) ||
        "";

    return String(content).trim();
}

async function runChat(prompt, options = {}) {
    const url = buildUrl(config.MISTRAL_BASE_URL, config.MISTRAL_CHAT_PATH);

    const systemPrompt =
        typeof options.systemPrompt === "string" && options.systemPrompt.trim().length > 0
            ? options.systemPrompt
            : "You are a concise assistant for web form analysis.";
    const temperature =
        typeof options.temperature === "number" ? options.temperature : 0.2;
    const maxTokens =
        typeof options.maxTokens === "number" ? options.maxTokens : 180;
    const expectJson = Boolean(options.expectJson);

    const payload = {
        model: modelState.model,
        messages: [
            {
                role: "system",
                content: systemPrompt,
            },
            {
                role: "user",
                content: prompt,
            },
        ],
        temperature,
        max_tokens: maxTokens,
    };

    if (expectJson && config.MISTRAL_USE_RESPONSE_FORMAT) {
        payload.response_format = { type: "json_object" };
    }

    let data;
    try {
        data = await fetchJson(
            url,
            {
                method: "POST",
                headers: getRequestHeaders(),
                body: JSON.stringify(payload),
            },
            config.MISTRAL_TIMEOUT_MS
        );
    } catch (err) {
        const message = String(err && err.message ? err.message : "");
        const canRetryWithoutResponseFormat =
            expectJson &&
            config.MISTRAL_USE_RESPONSE_FORMAT &&
            /response_format|json_object|unsupported|invalid/i.test(message);

        if (!canRetryWithoutResponseFormat) {
            throw err;
        }

        const retryPayload = { ...payload };
        delete retryPayload.response_format;

        data = await fetchJson(
            url,
            {
                method: "POST",
                headers: getRequestHeaders(),
                body: JSON.stringify(retryPayload),
            },
            config.MISTRAL_TIMEOUT_MS
        );
    }

    const content = extractMessageContent(data);
    if (!content) {
        throw new Error("LLM returned an empty completion.");
    }

    return content;
}

async function smokeTestModel() {
    const result = await runChat("Reply with exactly: OK", {
        systemPrompt: "You are a concise assistant.",
        maxTokens: 10,
    });
    if (!result) {
        throw new Error("Model smoke test returned empty response.");
    }
}

async function initLocalModel() {
    if (!config.MISTRAL_API_KEY) {
        modelState.ready = false;
        modelState.lastError = "Missing MISTRAL_API_KEY.";
        modelState.lastCheckedAt = new Date().toISOString();

        if (config.MISTRAL_REQUIRED) {
            throw new Error("[Auto-Fill] Missing MISTRAL_API_KEY and MISTRAL_REQUIRED=true.");
        }

        console.warn("[Auto-Fill] Continuing without Mistral. Set MISTRAL_API_KEY or MISTRAL_REQUIRED=false.");
        return;
    }

    let lastError = null;

    for (let attempt = 1; attempt <= config.MISTRAL_STARTUP_RETRIES; attempt += 1) {
        try {
            const availableModels = await listModels();
            const selectedModel = chooseModel(availableModels);
            if (selectedModel !== modelState.model) {
                console.warn(
                    `[Auto-Fill] Configured model '${config.MISTRAL_MODEL}' not found on endpoint. Using '${selectedModel}' instead.`
                );
            }
            modelState.model = selectedModel;

            await smokeTestModel();

            modelState.ready = true;
            modelState.lastError = null;
            modelState.lastCheckedAt = new Date().toISOString();
            console.log(
                `[Auto-Fill] Mistral connection ready: ${modelState.model} @ ${config.MISTRAL_BASE_URL}`
            );
            return;
        } catch (err) {
            lastError = err;
            modelState.ready = false;
            modelState.lastError = err.message;
            modelState.lastCheckedAt = new Date().toISOString();
            console.error(
                `[Auto-Fill] Mistral init attempt ${attempt}/${config.MISTRAL_STARTUP_RETRIES} failed: ${err.message}`
            );

            if (attempt < config.MISTRAL_STARTUP_RETRIES) {
                await sleep(config.MISTRAL_RETRY_DELAY_MS);
            }
        }
    }

    if (config.MISTRAL_REQUIRED) {
        throw new Error(
            `[Auto-Fill] Failed to initialize Mistral model (${modelState.model}) after ${config.MISTRAL_STARTUP_RETRIES} attempts: ${lastError ? lastError.message : "unknown error"
            }`
        );
    }

    console.warn("[Auto-Fill] Continuing without Mistral. Set MISTRAL_REQUIRED=true to fail on startup.");
}

/**
 * Step 1 — Mistral call.
 * Receives a compact form context (title, headings, detected input metadata)
 * and returns structured analysis: is it a vacation page, are there fillable
 * inputs, and what is each input's purpose.
 */
async function generatePageAnalysis(formContext) {
    const compactContext = compactFormContextForAnalysis(formContext);

    const systemPrompt = [
        "You are an expert at analyzing web pages for vacation and travel booking forms.",
        "Given a compact JSON description of a page, you detect whether it is a vacation/travel/hotel/flight/rental page",
        "and identify every user-fillable input along with its purpose.",
        "Return strict JSON only — no markdown, no prose outside the JSON.",
    ].join(" ");

    const allowedFillKeys = [
        "firstName", "lastName", "fullName", "email", "phone",
        "city", "country", "location",
        "dateOfBirth", "destination", "checkIn", "checkOut",
        "guests", "adults", "children", "notes", "budget",
    ].join(", ");

    const prompt = [
        "Analyze this page form context and return a JSON object.",
        "",
        "Page context (JSON):",
        JSON.stringify(compactContext, null, 2),
        "",
        "Required JSON shape:",
        "{",
        '  "isVacationPage": boolean,',
        '  "hasForm": boolean,',
        '  "summary": "one sentence describing the page and form",',
        '  "inputs": [',
        "    {",
        '      "selector": "best CSS selector, prefer #id then [name=\"...\"] ",',
        '      "id": "string",',
        '      "name": "string",',
        '      "type": "string",',
        '      "label": "human readable label",',
        `      "fillKey": "one of: ${allowedFillKeys}",`,
        '      "required": boolean',
        "    }",
        "  ]",
        "}",
        "",
        "Rules:",
        "- isVacationPage=true only for vacation/travel/hotel/flight/rental booking or inquiry pages.",
        "- Include only inputs relevant for personal data, contact info, or booking details.",
        "- Skip hidden, submit, button, file, CAPTCHA and payment fields.",
        "- If the context is truncated, still answer using available fields.",
        "- Return valid JSON only.",
    ].join("\n");

    const completion = await runChat(prompt, {
        systemPrompt,
        temperature: 0,
        maxTokens: config.MISTRAL_ANALYSIS_MAX_TOKENS,
        expectJson: true,
    });

    const parsed = extractJsonObjectFromText(completion);
    if (parsed && typeof parsed === "object") {
        return {
            isVacationPage: Boolean(parsed.isVacationPage),
            hasForm: Boolean(parsed.hasForm),
            summary: String(parsed.summary || ""),
            inputs: normalizeAnalysisInputs(parsed.inputs),
        };
    }

    const looseParsed = extractLooseAnalysisFromText(completion);
    if (looseParsed) {
        return looseParsed;
    }

    return {
        isVacationPage: false,
        hasForm: false,
        summary: normalizeAnalysisText(completion),
        inputs: [],
    };
}

/**
 * Step 2 — Mistral call.
 * Receives detected form inputs + the user's resume profile.
 * Returns concrete fill mappings: [{selector, name, id, value}].
 */
async function generateFillMappings(detectedInputs, resumeProfile) {
    const systemPrompt = [
        "You are a form auto-fill assistant.",
        "Given a list of form inputs and a user profile, determine the best value from the profile for each input.",
        "Return strict JSON only — no markdown, no prose outside the JSON.",
    ].join(" ");

    const prompt = [
        "Map these form inputs to values from the user profile.",
        "",
        "Form inputs:",
        JSON.stringify(detectedInputs, null, 2),
        "",
        "User profile:",
        JSON.stringify(resumeProfile, null, 2),
        "",
        "Return a JSON array of fill mappings:",
        "[",
        "  {",
        '    "selector": "CSS selector, prefer #id then [name=\"...\"] ",',
        '    "name": "input name attribute value",',
        '    "id": "input id attribute value",',
        '    "value": "value to fill from the profile"',
        "  }",
        "]",
        "",
        "Rules:",
        "- Only include inputs you are confident can be filled from the profile.",
        "- Skip CAPTCHA, password, verification, and payment fields.",
        "- For type=date inputs use ISO format YYYY-MM-DD.",
        "- selector: use #id when id is non-empty, else [name=\"...\"] when name is non-empty.",
        "- Return a valid JSON array only.",
    ].join("\n");

    const completion = await runChat(prompt, {
        systemPrompt,
        temperature: 0,
        maxTokens: 700,
    });

    const mappings = extractJsonArrayFromText(completion);
    if (mappings) {
        return mappings;
    }

    return [];
}

function getModelStatus() {
    return {
        provider: modelState.provider,
        model: modelState.model,
        ready: modelState.ready,
        lastError: modelState.lastError,
        lastCheckedAt: modelState.lastCheckedAt,
        required: modelState.required,
        baseUrl: modelState.baseUrl,
    };
}

function markModelInferenceError(err) {
    modelState.ready = false;
    modelState.lastError = err.message;
    modelState.lastCheckedAt = new Date().toISOString();
}

module.exports = {
    initLocalModel,
    generatePageAnalysis,
    generateFillMappings,
    getModelStatus,
    markModelInferenceError,
};
