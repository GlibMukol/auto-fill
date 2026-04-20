const path = require("path");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "localhost";
const ANALYZE_PATH = process.env.ANALYZE_PATH || "/analyze";
const TEST_COMMAND = process.env.TEST_COMMAND || null;
const TEST_FILE = path.join(__dirname, "test.txt");

const MISTRAL_MODEL = process.env.MISTRAL_MODEL || process.env.LLM_MODEL || "mistral-small-latest";
const MISTRAL_BASE_URL = process.env.MISTRAL_BASE_URL || process.env.LLM_BASE_URL || "https://api.mistral.ai";
const MISTRAL_CHAT_PATH = process.env.MISTRAL_CHAT_PATH || process.env.LLM_CHAT_PATH || "/v1/chat/completions";
const MISTRAL_MODELS_PATH = process.env.MISTRAL_MODELS_PATH || process.env.LLM_MODELS_PATH || "/v1/models";
const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY || process.env.LLM_API_KEY || "";
const MISTRAL_STRICT_MODEL = String(process.env.MISTRAL_STRICT_MODEL || process.env.LLM_STRICT_MODEL || "true").toLowerCase() === "true";
const MISTRAL_REQUIRED = String(process.env.MISTRAL_REQUIRED || process.env.LLM_REQUIRED || process.env.LMS_REQUIRED || "false").toLowerCase() === "true";
const MISTRAL_STARTUP_RETRIES = Number(process.env.MISTRAL_STARTUP_RETRIES || process.env.LLM_STARTUP_RETRIES || process.env.LMS_STARTUP_RETRIES || 5);
const MISTRAL_RETRY_DELAY_MS = Number(process.env.MISTRAL_RETRY_DELAY_MS || process.env.LLM_RETRY_DELAY_MS || process.env.LMS_RETRY_DELAY_MS || 2000);
const MISTRAL_TIMEOUT_MS = Number(process.env.MISTRAL_TIMEOUT_MS || process.env.LLM_TIMEOUT_MS || process.env.LMS_TIMEOUT_MS || 30000);
const MISTRAL_ANALYSIS_MAX_TOKENS = Number(process.env.MISTRAL_ANALYSIS_MAX_TOKENS || 1400);
const MISTRAL_ANALYSIS_MAX_INPUTS = Number(process.env.MISTRAL_ANALYSIS_MAX_INPUTS || 18);
const MISTRAL_USE_RESPONSE_FORMAT = String(process.env.MISTRAL_USE_RESPONSE_FORMAT || "true").toLowerCase() === "true";

module.exports = {
    PORT,
    HOST,
    ANALYZE_PATH,
    TEST_COMMAND,
    TEST_FILE,
    MISTRAL_MODEL,
    MISTRAL_BASE_URL,
    MISTRAL_CHAT_PATH,
    MISTRAL_MODELS_PATH,
    MISTRAL_API_KEY,
    MISTRAL_STRICT_MODEL,
    MISTRAL_REQUIRED,
    MISTRAL_STARTUP_RETRIES,
    MISTRAL_RETRY_DELAY_MS,
    MISTRAL_TIMEOUT_MS,
    MISTRAL_ANALYSIS_MAX_TOKENS,
    MISTRAL_ANALYSIS_MAX_INPUTS,
    MISTRAL_USE_RESPONSE_FORMAT,
};
