# Chrome Extension: Auto-Fill with AI Script Execution

## Overview

A Chrome extension that grabs the full HTML content of the current page, sends it to an external API, receives a JS script in response, and executes that script on the page after user confirmation.

---

## Folder Structure

```
auto-fill/
├── manifest.json                  # Extension manifest (Manifest V3)
├── PLAN.md                        # This file
├── popup/
│   ├── popup.html                 # Extension popup UI
│   ├── popup.js                   # Grabs HTML, calls API, shows script preview
│   └── popup.css                  # Popup styles
├── content/
│   └── content.js                 # Injected into page: grabs outerHTML, runs scripts
├── background/
│   └── service_worker.js          # Relays messages between popup and content script
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Core Flow

```
1. User opens extension popup
       ↓
2. popup.js sends message → content.js
       ↓
3. content.js captures document.documentElement.outerHTML
       ↓
4. popup.js receives HTML → sends POST request to external API
       ↓
5. API responds with { "script": "..." }
       ↓
6. popup.js displays script preview to user
       ↓
7. User clicks "Run" button to confirm
       ↓
8. chrome.scripting.executeScript injects script into active tab
       ↓
9. Script runs in page context (not extension context)
```

---

## File Responsibilities

| File                | Responsibility                                                          |
| ------------------- | ----------------------------------------------------------------------- |
| `manifest.json`     | Declares permissions, content scripts, popup, service worker            |
| `popup.html`        | UI: status display, script preview box, Copy / Download / Run buttons   |
| `popup.js`          | Orchestrates: request HTML → call API → show result → trigger execution |
| `content.js`        | Captures `outerHTML`; listens for execution messages                    |
| `service_worker.js` | Background message relay between popup and content script               |

---

## API Contract

**Request**

```
POST https://your-api.com/analyze
Content-Type: application/json

{
  "html": "<full page outerHTML string>"
}
```

**Response**

```json
{
  "script": "document.querySelector('#email').value = 'user@example.com';"
}
```

---

## Permissions (`manifest.json`)

```json
{
  "permissions": ["activeTab", "scripting", "clipboardWrite"],
  "host_permissions": ["<all_urls>"]
}
```

- `activeTab` — access the current tab's DOM
- `scripting` — inject and execute scripts via `chrome.scripting.executeScript`
- `clipboardWrite` — copy grabbed HTML or returned script to clipboard
- `host_permissions: <all_urls>` — allow fetch to any external API URL

---

## Security Measures

| Measure                                          | Why                                               |
| ------------------------------------------------ | ------------------------------------------------- |
| Script preview shown before execution            | User sees exactly what will run                   |
| Explicit "Run" button required                   | No auto-execution of API-returned code            |
| Script runs via `chrome.scripting.executeScript` | Runs in tab context, not extension context        |
| No `eval()` in extension pages                   | Complies with Manifest V3 Content Security Policy |
| API URL configurable, not hardcoded              | Easier to audit and rotate                        |

---

## Popup UI Elements

- **Status bar** — shows current step (grabbing, sending, waiting, ready)
- **Script preview** — read-only `<textarea>` showing the returned script
- **Copy HTML** button — copies grabbed HTML to clipboard
- **Copy Script** button — copies returned script to clipboard
- **Download HTML** button — saves grabbed HTML as `.html` file
- **Run Script** button — executes the returned script on the page (after confirmation)

---

## Phases

### Phase 1 — Core

- [x] Grab full page `outerHTML`
- [x] Send HTML to external API via `fetch`
- [x] Display returned script in popup
- [x] Execute script on page via `chrome.scripting.executeScript`

### Phase 2 — Enhancements

- [ ] Configurable API endpoint URL (options page)
- [ ] API key / auth header support
- [ ] Execution history log (last N scripts run)
- [ ] Grab only selected DOM element (context menu)
- [ ] Strip `<script>` and `<style>` tags before sending (reduce payload)
