const PORTAL = "https://invoicing.eta.gov.eg/documents";

document.getElementById("openDashboard").onclick = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });

document.getElementById("openPortal").onclick = () => chrome.tabs.create({ url: PORTAL });

document.getElementById("openHelper").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/(preprod\.)?invoicing\.eta\.gov\.eg\//.test(tab.url || "")) {
    document.getElementById("note").textContent = "Open the ETA documents page first.";
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: "OPEN_HELPER" });
  window.close();
};
