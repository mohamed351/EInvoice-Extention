chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "OPEN_DASHBOARD") {
    chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
  } else if (msg.type === "OPEN_PRINT") {
    chrome.tabs.create({ url: chrome.runtime.getURL("print.html") });
  } else if (msg.type === "OPEN_TABS") {
    (msg.urls || []).forEach((url) => chrome.tabs.create({ url, active: false }));
  } else if (msg.type === "LOAD_PDFJS") {
    // Into the content scripts' world of the asking tab (see src/pdfmerge.js).
    chrome.scripting
      .executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] },
        files: ["scripts/pdfjs/pdf.worker.min.js", "scripts/pdfjs/pdf.min.js"],
      })
      .then(
        () => sendResponse({ ok: true }),
        (e) => sendResponse({ ok: false, error: e.message })
      );
    return true; // responds asynchronously
  } else return;
  sendResponse({ ok: true });
});
