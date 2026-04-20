# Auto-Fill — Chrome Extension

A Manifest V3 Chrome extension that captures the full HTML of the active page, sends it to a configurable external API, receives a JavaScript snippet in response, and executes that snippet on the page after explicit user confirmation.

---

## Table of Contents

- [How It Works](#how-it-works)
- [Folder Structure](#folder-structure)
- [File Responsibilities](#file-responsibilities)
- [Popup UI](#popup-ui)
- [API Contract](#api-contract)
- [Permissions](#permissions)
- [Message Flow (Internal)](#message-flow-internal)
- [Error Handling](#error-handling)
- [Installing Locally (Unpacked)](#installing-locally-unpacked)

---

## How It Works

```
1. User opens the popup and enters an API endpoint URL
        ↓
2. User clicks "Grab & Send"
        ↓
3. popup.js sends GET_HTML message → service_worker.js relays → content.js
        ↓
4. content.js captures document.documentElement.outerHTML and returns it
        ↓
5. popup.js receives the HTML, shows a preview with size info
        ↓
6. popup.js POSTs the HTML to the configured API endpoint
        ↓
7. API returns { "script": "..." }
        ↓
8. popup.js displays the script in a read-only preview textarea
        ↓
9. User reviews the script and clicks "Run Script on Page"
        ↓
10. popup.js sends RUN_SCRIPT message → service_worker.js relays → content.js
        ↓
11. content.js executes the script inside the page context via new Function()
        ↓
12. Success / error status is reported back to the popup
```

> **HTML-only mode:** If no API URL is set, the extension still grabs the HTML and shows the preview — it simply skips the API call. This is useful for testing or manual inspection.

---

## Folder Structure

```
ext/
├── manifest.json              # Extension manifest (Manifest V3)
├── README.md                  # This file
├── PLAN.md                    # Development plan and design notes
├── background/
│   └── service_worker.js      # MV3 background service worker — message relay
├── content/
│   └── content.js             # Injected into every page — captures HTML, runs scripts
├── popup/
│   ├── popup.html             # Extension popup markup
│   ├── popup.js               # Popup logic — orchestrates the full flow
│   └── popup.css              # Popup styles (dark Catppuccin-inspired theme)
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## File Responsibilities

### `manifest.json`

Declares the extension's identity and capabilities:

- **Manifest V3** format
- Registers `popup/popup.html` as the browser action popup
- Registers `background/service_worker.js` as the MV3 service worker
- Injects `content/content.js` into all pages at `document_idle`
- Requests permissions: `activeTab`, `scripting`, `clipboardWrite`, `storage`
- Requests host permissions for all URLs (`<all_urls>`)

---

### `background/service_worker.js`

Acts as a **message relay** between the popup and the active tab's content script.

Key behaviors:

- Listens for `GET_HTML` and `RUN_SCRIPT` messages from the popup
- Resolves the active tab ID via `chrome.tabs.query`
- Forwards the message to the content script via `chrome.tabs.sendMessage`
- **Auto-inject fallback:** if the content script is not loaded in the tab (e.g., extension was just installed or the page was already open), it automatically injects `content/content.js` via `chrome.scripting.executeScript` and retries the message once
- Returns the content script's response (or error) back to the popup
- Returns `true` from the `onMessage` listener to keep the channel open for async responses

---

### `content/content.js`

Injected into every page at `document_idle`. Listens for two messages:

| Message action | Behavior                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET_HTML`     | Captures `document.documentElement.outerHTML`, logs size info to the page console, and responds with `{ html }`                                |
| `RUN_SCRIPT`   | Wraps the received script string in `new Function(script)` and calls it, then responds with `{ success: true }` or `{ success: false, error }` |

The `new Function()` approach runs the script in the page's JavaScript context without using `eval` in the extension context, keeping the extension CSP clean.

---

### `popup/popup.html`

Minimal single-page popup UI (380 px wide). Contains:

- **Status bar** — reflects current state (idle / loading / success / error)
- **API Endpoint input** — `<input type="url">` for the external API URL; value is persisted to `chrome.storage.local`
- **Grab & Send button** — primary action trigger
- **Grabbed HTML section** (`<details>`) — collapsible preview with character count / byte size, Copy HTML, Download `.html` buttons
- **Script section** — read-only textarea showing the API-returned script, Copy Script, and Run Script on Page buttons
- **Result bar** — inline feedback for copy / run operations

---

### `popup/popup.js`

Orchestrates the entire flow. Key sections:

| Section                   | Description                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| Storage restore           | Loads the previously saved API URL from `chrome.storage.local` on popup open                     |
| `grabHtml()`              | Sends `GET_HTML` via `chrome.runtime.sendMessage`, returns the HTML string                       |
| `sendToApi(html, apiUrl)` | POSTs `{ html }` as JSON to the configured endpoint, validates response, returns `script` string |
| `runScript(script)`       | Sends `RUN_SCRIPT` via `chrome.runtime.sendMessage`, returns on success                          |
| `btnGrab` click handler   | Sequentially: grabs HTML → shows preview → (if API set) sends to API → shows script              |
| Copy / Download helpers   | Clipboard and Blob-URL download for grabbed HTML                                                 |
| `btnRun` click handler    | Reads script from preview textarea, calls `runScript()`, reports result                          |

---

### `popup/popup.css`

Dark-themed styles inspired by the Catppuccin Mocha palette:

- Background `#1e1e2e`, text `#cdd6f4`, accent `#cba6f7`
- Status bar changes background and text color based on state class: `idle`, `loading`, `success`, `error`
- Buttons: primary (purple fill), secondary (neutral), danger (red) for the Run action

---

## API Contract

### Request

```
POST <your configured endpoint>
Content-Type: application/json

{
  "html": "<full page outerHTML string>"
}
```

### Response

```json
{
  "script": "document.querySelector('#email').value = 'user@example.com';"
}
```

- The response **must** be JSON with a top-level `"script"` key of type `string`.
- Any non-2xx HTTP status or missing/wrong-type `script` field throws an error displayed in the popup status bar.

---

## Permissions

| Permission                     | Purpose                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `activeTab`                    | Access the URL and properties of the current tab                                                  |
| `scripting`                    | Inject `content.js` into tabs that don't already have it loaded (fallback path in service worker) |
| `clipboardWrite`               | Allow `navigator.clipboard.writeText()` for Copy HTML / Copy Script buttons                       |
| `storage`                      | Persist the API endpoint URL across popup sessions via `chrome.storage.local`                     |
| `host_permissions: <all_urls>` | Allow content script injection and `fetch()` to any domain                                        |

---

## Message Flow (Internal)

```
popup.js
  │
  │  chrome.runtime.sendMessage({ action: "GET_HTML" })
  ▼
service_worker.js
  │
  │  chrome.tabs.sendMessage(tabId, { action: "GET_HTML" })
  │  (auto-injects content.js if not present, then retries)
  ▼
content.js  →  responds with { html: "..." }
  │
  ▲  response bubbles back through service_worker.js → popup.js
```

```
popup.js
  │
  │  chrome.runtime.sendMessage({ action: "RUN_SCRIPT", script: "..." })
  ▼
service_worker.js
  │
  │  chrome.tabs.sendMessage(tabId, { action: "RUN_SCRIPT", script })
  ▼
content.js  →  new Function(script)()  →  responds with { success: true/false }
  │
  ▲  response bubbles back through service_worker.js → popup.js
```

---

## Error Handling

| Scenario                                        | Handled by                       | User feedback                                        |
| ----------------------------------------------- | -------------------------------- | ---------------------------------------------------- |
| No active tab found                             | `service_worker.js`              | Status bar error                                     |
| Content script not loaded                       | `service_worker.js`              | Auto-inject + retry; error shown if retry also fails |
| `chrome.runtime.lastError` on any `sendMessage` | `popup.js` / `service_worker.js` | Status bar error                                     |
| API non-2xx response                            | `popup.js → sendToApi()`         | Status bar error with HTTP status code               |
| API response missing `script` field             | `popup.js → sendToApi()`         | Status bar error                                     |
| Script execution throws                         | `content.js`                     | `{ success: false, error }` → status bar error       |
| No API URL set                                  | `popup.js`                       | Skips API step, shows HTML-only success message      |

---

## Installing Locally (Unpacked)

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `ext/` folder of this repository
5. The extension icon appears in the toolbar — pin it for easy access
6. Open any webpage, click the icon, enter your API endpoint, and click **Grab & Send**
