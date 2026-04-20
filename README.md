# Auto-Fill — AI-Powered Vacation Form Filler

A Chrome extension paired with a local Node.js server that automatically fills out vacation and travel booking forms using your personal profile and the Mistral AI language model.

---

## How It Works

```
User clicks "Grab & Send" in the popup
        ↓
Extension captures the full page HTML
        ↓
HTML is POSTed to the local Node.js server
        ↓
Server extracts form elements (regex — no AI)
        ↓
Mistral Step 1: Is this a vacation page? What are the inputs?
        ↓
Mistral Step 2: Map resume profile fields → detected inputs
        ↓
Server assembles a fill plan + JS script
        ↓
Extension receives the fill plan, previews it
        ↓
User clicks "Run" → fields are filled on the page
```

The server only attempts to fill forms on **vacation/travel/hotel/flight/rental** pages. On all other pages the fill plan is returned empty and nothing is changed.

---

## Project Structure

```
auto-fill/
├── ext/                        # Chrome extension (Manifest V3)
│   ├── manifest.json
│   ├── background/
│   │   └── service_worker.js   # Message relay between popup and content script
│   ├── content/
│   │   └── content.js          # Injected into every page; grabs HTML, applies fill plan
│   ├── popup/
│   │   ├── popup.html          # Extension popup UI
│   │   ├── popup.js            # Orchestrates the grab → API → preview → run flow
│   │   └── popup.css           # Popup styles
│   └── icons/
│
└── server/                     # Node.js / Express API server
    ├── index.js                # Entry point; defines the /analyze route
    ├── config.js               # All env-var configuration
    ├── resume.md               # Your personal profile (name, email, phone, etc.)
    ├── test.txt                # Optional request log output file
    ├── model/
    │   └── lmsService.js       # All Mistral AI logic (init, analysis, mappings)
    └── utils/
        ├── autofillScript.js   # Builds the IIFE JS script from fill mappings
        ├── extractFormElements.js  # Regex-based HTML → compact form JSON
        ├── requestLog.js       # Appends incoming HTML to test.txt (currently a no-op)
        └── resumeProfile.js    # Parses resume.md into a structured profile object
```

---

## Chrome Extension

### `manifest.json`
Declares the extension as Manifest V3. Registers:
- `popup/popup.html` as the action popup.
- `content/content.js` as a content script injected into every URL at `document_idle`.
- `background/service_worker.js` as the background service worker.
- Permissions: `activeTab`, `scripting`, `clipboardWrite`, `storage`.

---

### `background/service_worker.js`

Relays messages between the popup and the content script. The popup cannot talk directly to a tab's content script, so all messages go through the service worker.

| Function | Description |
|---|---|
| `getActiveTabId()` | Returns a Promise resolving to the active tab's ID. |
| `sendToTab(tabId, message)` | Sends a message to a specific tab's content script and returns the response. |
| `injectContentScript(tabId)` | Uses `chrome.scripting.executeScript` to inject `content.js` into a tab that doesn't have it loaded yet. |
| `relayWithFallback(message)` | Tries to send a message to the active tab; if the content script isn't ready, injects it and retries once. |
| `chrome.runtime.onMessage` listener | Handles three actions from the popup: `GET_HTML`, `RUN_SCRIPT`, and `RUN_FILL_PLAN`. All are relayed via `relayWithFallback`. |

---

### `content/content.js`

Injected into every page. Listens for messages from the service worker.

| Function | Description |
|---|---|
| `findElement(entry)` | Finds a DOM element by trying, in order: `entry.selector` (CSS selector), `entry.id` (`getElementById`), then `entry.name` (`[name="…"]`). Returns `null` if not found. |
| `assignValue(el, value)` | Sets a value on a DOM element correctly for its type: `<select>` matches by value or text, `checkbox` checks if value is truthy, `radio` selects the matching option by value, all others set `.value` directly. Dispatches `input` and `change` events so frameworks (React, Vue, etc.) detect the change. |
| `runFillPlan(fillPlan)` | Iterates the `mappings` array from the fill plan, calls `findElement` + `assignValue` for each, and reports the count of successfully filled fields. Exposes debug globals on `window` (`__AUTO_FILL_PLAN__`, `__AUTO_FILL_PROFILE__`, etc.). |
| `chrome.runtime.onMessage` listener | Handles `GET_HTML` (returns `document.documentElement.outerHTML`) and `RUN_FILL_PLAN` (calls `runFillPlan`). |

---

### `popup/popup.js`

Orchestrates the complete user-facing flow.

| Function / Handler | Description |
|---|---|
| `grabHtml()` | Sends a `GET_HTML` message via the service worker and resolves with the page's full HTML string. |
| `sendToApi(html, apiUrl)` | POSTs the HTML to the configured API URL, parses the JSON response, and returns `{ script, fillPlan }`. |
| `buildFillPlanFromApi(data)` | Normalises the API response into the standard `{ mappings, meta, profile }` fill plan shape, handling both the direct `fillPlan` field and the older flat format. |
| `runFillPlan(fillPlan)` | Sends a `RUN_FILL_PLAN` message via the service worker and resolves with `{ filled, total }`. |
| `btnGrab` click handler | Full flow: disables the button → grabs HTML → shows preview → sends to API → displays the fill plan JSON in the script preview box. |
| `btnCopyHtml` / `btnCopyScript` | Copy the respective textarea contents to the clipboard. |
| `btnDownloadHtml` | Creates a Blob download of the grabbed HTML as a `.html` file. |
| `btnRun` click handler | Parses the fill plan from the preview box, calls `runFillPlan`, and shows how many fields were filled. |

The API URL is persisted in `chrome.storage.local` and restored on popup open.

---

## Node.js Server

Start with:
```bash
cd server
npm run dev      # node --watch (auto-restart on file change)
npm start        # plain node
```

The server listens on `http://localhost:3000` by default.

---

### `index.js` — Entry Point & Routes

#### `GET /model-status`
Returns the current Mistral connection state: `{ ready, model, lastError, lastCheckedAt, … }`.

#### `POST /analyze`
Main endpoint. Accepts `{ html: string }` (up to 10 MB).

Processing pipeline:
1. Validates the `html` field.
2. Logs request size and a preview to the console.
3. Calls `appendRequestToTestFile` (currently a no-op).
4. Optionally runs a shell command defined by `TEST_COMMAND`.
5. If the model is not ready, returns a fallback response immediately.
6. **Step 0** — `extractFormElements(html)` converts raw HTML to a compact form context (no AI).
7. **Step 1** — `generatePageAnalysis(formContext)` asks Mistral: is this a vacation page, and what are the inputs?
8. **Step 2** (only if vacation page with a form) — `generateFillMappings(inputs, resumeProfile)` asks Mistral to match profile fields to the detected inputs.
9. **Step 3** — `buildAutoFillScript(mappings, resumeProfile, analysis)` generates the fill IIFE script.
10. Returns `{ script, fillPlan, analysis, isVacationPage, hasForm, mappings, profile }`.

#### `bootstrap()`
Called on startup. Runs `initLocalModel()` to verify the Mistral connection before accepting requests.

---

### `config.js` — Configuration

All settings are read from environment variables (`.env` file supported via `dotenv`).

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Server port |
| `HOST` | `localhost` | Server host |
| `ANALYZE_PATH` | `/analyze` | Route path for the main endpoint |
| `TEST_COMMAND` | `null` | Optional shell command to run on each request |
| `MISTRAL_API_KEY` | _(required)_ | Mistral (or compatible) API key |
| `MISTRAL_MODEL` | `mistral-small-latest` | Model ID to use |
| `MISTRAL_BASE_URL` | `https://api.mistral.ai` | API base URL (swap for a local LM Studio/Ollama server) |
| `MISTRAL_CHAT_PATH` | `/v1/chat/completions` | Chat completions endpoint path |
| `MISTRAL_MODELS_PATH` | `/v1/models` | Models list endpoint path |
| `MISTRAL_STRICT_MODEL` | `true` | Fail if the configured model is not found; set to `false` to fall back to the first available model |
| `MISTRAL_REQUIRED` | `false` | If `true`, the server will refuse to start without a working Mistral connection |
| `MISTRAL_STARTUP_RETRIES` | `5` | Number of connection attempts on startup |
| `MISTRAL_RETRY_DELAY_MS` | `2000` | Delay between startup retries (ms) |
| `MISTRAL_TIMEOUT_MS` | `30000` | Per-request timeout (ms) |

---

### `model/lmsService.js` — Mistral AI Service

Handles all communication with the Mistral API (or any OpenAI-compatible endpoint).

| Function | Description |
|---|---|
| `buildUrl(baseUrl, endpointPath)` | Safely concatenates a base URL and a path, normalising trailing/leading slashes. |
| `getRequestHeaders()` | Returns `{ Authorization: "Bearer …", "Content-Type": "application/json" }`. Throws if `MISTRAL_API_KEY` is missing. |
| `fetchJson(url, options, timeoutMs)` | Axios wrapper. Handles timeouts and maps HTTP error codes to readable error messages. |
| `listModels()` | Calls `GET /v1/models` and returns an array of model ID strings. |
| `chooseModel(availableModels)` | Picks the configured model if available; falls back to the first model if `MISTRAL_STRICT_MODEL=false`; throws otherwise. |
| `normalizeAnalysisText(text)` | Trims the LLM response to the first non-empty line, capped at 240 characters. Used as a fallback summary. |
| `extractJsonObjectFromText(text)` | Extracts a JSON object `{…}` from LLM output, handling fenced code blocks. Returns `null` on failure. |
| `extractJsonArrayFromText(text)` | Same as above but for JSON arrays `[…]`. |
| `extractMessageContent(responseData)` | Reads `choices[0].message.content` from a standard chat completion response. |
| `runChat(prompt, options)` | Sends a two-message chat (system + user) to the Mistral chat endpoint and returns the response text. |
| `smokeTestModel()` | Sends a minimal "Reply with OK" prompt to verify the model is reachable and responding. |
| `initLocalModel()` | On startup: lists available models, selects the right one, runs the smoke test, retries up to `MISTRAL_STARTUP_RETRIES` times. Sets `modelState.ready`. |
| `generatePageAnalysis(formContext)` | **Step 1 AI call.** Prompts Mistral with the compact form context and returns `{ isVacationPage, hasForm, summary, inputs[] }`. Each input has a `fillKey` identifying its semantic purpose. |
| `generateFillMappings(detectedInputs, resumeProfile)` | **Step 2 AI call.** Prompts Mistral with detected inputs + user profile and returns `[{ selector, name, id, value }]` — the concrete values to fill. |
| `getModelStatus()` | Returns the current `modelState` object (read-only). |
| `markModelInferenceError(err)` | Updates `modelState` with the error message from a failed inference call. |

---

### `utils/extractFormElements.js` — HTML Form Extractor

Pure regex-based server-side extractor. Converts raw HTML into a compact JSON structure suitable for sending to the LLM (avoiding multi-MB HTML payloads).

| Function | Description |
|---|---|
| `stripTags(str)` | Removes all HTML tags and entities from a string, collapsing whitespace. |
| `extractAttr(attrsStr, attrName)` | Extracts a single HTML attribute value from an attribute string, supporting single-quoted, double-quoted, and unquoted values. |
| `extractFormElements(html)` | Main export. Parses the page's `<title>`, `<h1>`–`<h3>` headings, `<form>` tags, `<label>` elements, `<input>` elements (excluding hidden/submit/file/etc.), `<select>` elements (including their options), and `<textarea>` elements. Returns `{ title, headings, forms, labels, inputs }`. |

---

### `utils/resumeProfile.js` — Resume Profile Parser

Reads `server/resume.md` and parses it into a structured object used as the fill source.

| Function | Description |
|---|---|
| `findDetailValue(markdown, label)` | Extracts a value from a `- **Label:** value` line using a regex. |
| `parseName(markdown)` | Reads the top-level `# Heading` as the full name and splits it into `firstName` / `lastName`. |
| `parseDateOfBirth(rawDob)` | Parses `DD.MM.YYYY` format and returns both the raw string and an ISO `YYYY-MM-DD` string. |
| `readResumeProfile()` | Reads and parses `resume.md`, returning `{ fullName, firstName, lastName, email, phone, location, city, country, dateOfBirth, dateOfBirthIso, profileSummary }`. |

The `resume.md` file should be edited with your own details. The expected format is:
```markdown
# Full Name
- **Location:** City, Country
- **Phone:** +1234567890
- **Email:** your@email.com
- **Date of Birth:** DD.MM.YYYY
```

---

### `utils/autofillScript.js` — Script Builder

| Function | Description |
|---|---|
| `buildAutoFillScript(mappings, resumeProfile, meta)` | Generates a self-contained IIFE JavaScript string that, when injected into a page, iterates the `mappings` array, finds each element, and calls `assignValue`. Exposes debug globals. Returns the script as a string to be sent to the extension. |

The generated script mirrors the logic in `content.js::runFillPlan` but is a standalone string that can be executed via `chrome.scripting.executeScript`.

---

### `utils/requestLog.js`

| Function | Description |
|---|---|
| `appendRequestToTestFile(testFilePath, html, sizeKb)` | Builds a timestamped log entry and appends it to `test.txt`. The actual `fs.appendFile` call is currently commented out, making this a no-op used only for logging. |

---

## Setup

### 1. Server

```bash
cd server
# Create a .env file
echo "MISTRAL_API_KEY=your_api_key_here" > .env
npm install
npm run dev
```

To use a local model (LM Studio, Ollama, etc.) instead of the Mistral cloud:
```env
MISTRAL_BASE_URL=http://localhost:1234
MISTRAL_MODEL=your-local-model-name
MISTRAL_STRICT_MODEL=false
```

### 2. Edit Your Profile

Edit `server/resume.md` with your personal details. The server reads this on every `/analyze` request.

### 3. Chrome Extension

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `ext/` folder.
4. The extension icon will appear in the toolbar.

### 4. Usage

1. Navigate to any vacation/travel booking site.
2. Click the extension icon.
3. Verify the API URL points to your running server (`http://localhost:3000/analyze`).
4. Click **Grab & Send**.
5. Review the fill plan in the preview box.
6. Click **Run** to apply it to the page.

---

## API Response Shape

```json
{
  "script": "(function () { … })();",
  "fillPlan": {
    "mappings": [
      { "selector": "#firstName", "id": "firstName", "name": "firstName", "value": "Mykola" }
    ],
    "meta": {
      "isVacationPage": true,
      "hasForm": true,
      "analysis": "A hotel booking page with a contact form."
    },
    "profile": { "firstName": "Mykola", "lastName": "Hlibchuk", "email": "…" }
  },
  "isVacationPage": true,
  "hasForm": true,
  "mappings": […],
  "profile": {…}
}
```

If the model is unavailable, the server returns a `warning` field and an empty `mappings` array instead of failing.
