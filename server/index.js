require("dotenv").config();
const express = require("express");
const { exec } = require("child_process");
const config = require("./config");
const { appendRequestToTestFile } = require("./utils/requestLog");
const {
    initLocalModel,
    generatePageAnalysis,
    generateFillMappings,
    getModelStatus,
    markModelInferenceError,
} = require("./model/lmsService");
const { extractFormElements } = require("./utils/extractFormElements");
const { readResumeProfile } = require("./utils/resumeProfile");
const { buildAutoFillScript } = require("./utils/autofillScript");

const app = express();

app.use(express.json({ limit: "10mb" }));

// Allow requests from the Chrome extension
app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
});

app.get("/model-status", (req, res) => {
    res.json(getModelStatus());
});

app.post(config.ANALYZE_PATH, async (req, res) => {
    const { html } = req.body;

    if (typeof html !== "string") {
        return res.status(400).json({ error: 'Missing or invalid "html" field.' });
    }

    const sizeKb = (Buffer.byteLength(html, "utf8") / 1024).toFixed(2);

    console.log("─".repeat(60));
    console.log(`[Auto-Fill] POST /analyze`);
    console.log(`  Size    : ${sizeKb} KB`);
    console.log(`  Chars   : ${html.length}`);
    console.log(`  Preview : ${html.slice(0, 300).replace(/\n/g, " ")}...`);
    console.log("-".repeat(60));

    appendRequestToTestFile(config.TEST_FILE, html, sizeKb);

    // Run bash test command if configured
    if (config.TEST_COMMAND) {
        exec(config.TEST_COMMAND, { cwd: __dirname }, (err, stdout, stderr) => {
            if (err) {
                console.error("[Auto-Fill] TEST_COMMAND error:", err.message);
                return;
            }
            if (stdout) console.log("[Auto-Fill] TEST_COMMAND stdout:\n" + stdout.trimEnd());
            if (stderr) console.error("[Auto-Fill] TEST_COMMAND stderr:\n" + stderr.trimEnd());
        });
    }

    const modelStatus = getModelStatus();
    if (!modelStatus.ready) {
        const fillPlan = {
            mappings: [],
            meta: {
                isVacationPage: false,
                hasForm: false,
                analysis: "Model unavailable; server received the page HTML.",
            },
            profile: {},
        };
        return res.json({
            script: "console.log('[Auto-Fill] Model unavailable; server received the page HTML.');",
            fillPlan,
            warning: modelStatus.lastError || "Model not initialized.",
        });
    }

    try {
        // --- Step 0: extract compact form context from raw HTML (no AI) ---
        const formContext = extractFormElements(html);
        console.log(`[Auto-Fill][FormContext] inputs=${formContext.inputs.length} forms=${formContext.forms.length} title="${formContext.title.slice(0, 80)}"`);

        // --- Step 1: Mistral — detect vacation page + identify input purposes ---
        const analysis = await generatePageAnalysis(formContext);
        const summary = analysis.summary || "No summary generated.";
        console.log(`[Auto-Fill][LLM][Step1] isVacationPage=${analysis.isVacationPage} hasForm=${analysis.hasForm} inputs=${analysis.inputs.length}`);
        console.log(`[Auto-Fill][LLM][Step1] ${summary}`);

        let mappings = [];
        let resumeProfile = {};

        if (analysis.isVacationPage && analysis.hasForm && analysis.inputs.length > 0) {
            // --- Step 2: Mistral — map resume profile fields to detected inputs ---
            resumeProfile = readResumeProfile();
            mappings = await generateFillMappings(analysis.inputs, resumeProfile);
            console.log(`[Auto-Fill][LLM][Step2] mappings=${mappings.length}`);
        } else {
            console.log("[Auto-Fill][LLM] Not a vacation page or no form detected — skipping fill mapping.");
        }

        // --- Step 3: assemble DOM-fill script from AI-resolved mappings ---
        const script = buildAutoFillScript(mappings, resumeProfile, analysis);
        const fillPlan = {
            mappings,
            meta: {
                isVacationPage: Boolean(analysis.isVacationPage),
                hasForm: Boolean(analysis.hasForm),
                analysis: summary,
            },
            profile: resumeProfile,
        };

        res.json({
            script,
            fillPlan,
            analysis: summary,
            isVacationPage: analysis.isVacationPage,
            hasForm: analysis.hasForm,
            mappings,
            profile: resumeProfile,
        });
    } catch (err) {
        markModelInferenceError(err);
        console.error("[Auto-Fill] Model inference failed:", err.message);
        const fillPlan = {
            mappings: [],
            meta: {
                isVacationPage: false,
                hasForm: false,
                analysis: `Model inference failed: ${err.message}`,
            },
            profile: {},
        };
        res.json({
            script: "console.log('[Auto-Fill] Model inference failed; request was received.');",
            fillPlan,
            warning: `Model inference failed: ${err.message}`,
        });
    }
});

async function bootstrap() {
    try {
        await initLocalModel();
    } catch (err) {
        console.error(err.message);
        process.exit(1);
    }

    const startupModelStatus = getModelStatus();
    if (startupModelStatus.ready) {
        console.log(
            `[Auto-Fill] Mistral connection OK -> provider=${startupModelStatus.provider}, model=${startupModelStatus.model}, url=${startupModelStatus.baseUrl}`
        );
    } else {
        console.warn(
            `[Auto-Fill] Mistral connection NOT ready -> provider=${startupModelStatus.provider}, model=${startupModelStatus.model}, url=${startupModelStatus.baseUrl}, reason=${startupModelStatus.lastError || "unknown"}`
        );
    }

    app.listen(config.PORT, () => {
        console.log(`Auto-Fill server running -> http://${config.HOST}:${config.PORT}`);
        console.log(`Extension endpoint   -> http://${config.HOST}:${config.PORT}${config.ANALYZE_PATH}`);
        console.log(`Model status endpoint -> http://${config.HOST}:${config.PORT}/model-status`);
    });
}

bootstrap();
