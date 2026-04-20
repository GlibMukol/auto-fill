// service_worker.js — background service worker (MV3)
// Relays messages between popup and tab, with auto-inject fallback.

function getActiveTabId() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs[0]?.id;
      if (!tabId) {
        reject(new Error("No active tab found."));
        return;
      }
      resolve(tabId);
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function injectContentScript(tabId) {
  return new Promise((resolve, reject) => {
    chrome.scripting.executeScript(
      {
        target: { tabId },
        files: ["content/content.js"],
      },
      () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      },
    );
  });
}

async function relayWithFallback(message) {
  const tabId = await getActiveTabId();

  try {
    return await sendToTab(tabId, message);
  } catch (_firstError) {
    // If content script is not ready in this tab, inject it and retry once.
    await injectContentScript(tabId);
    return sendToTab(tabId, message);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (
    message.action !== "GET_HTML" &&
    message.action !== "RUN_SCRIPT" &&
    message.action !== "RUN_FILL_PLAN"
  ) {
    return;
  }

  relayWithFallback(message)
    .then((response) => {
      sendResponse(response ?? { success: true });
    })
    .catch((error) => {
      sendResponse({ error: error.message });
    });

  // Keep message channel open for async response.
  return true;
});
