// Print page: renders the job left by the portal dialog and prints it.
(async () => {
  const app = document.getElementById("app");
  const { printJob: job } = await chrome.storage.local.get("printJob");
  await chrome.storage.local.remove("printJob");
  if (!job) {
    app.innerHTML = '<p class="print-msg">Nothing to print. Use “Print” in the ETA Helper dialog.</p>';
    return;
  }

  if (job.mode === "pdf") {
    // Official ETA PDF: load it in a frame and print the frame.
    const blob = await (await fetch(job.pdf)).blob();
    const frame = document.createElement("iframe");
    frame.className = "print-pdf";
    frame.src = URL.createObjectURL(blob);
    frame.onload = () =>
      setTimeout(() => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (e) {
          // The PDF viewer still shows its own print button.
        }
      }, 600);
    app.replaceWith(frame);
    return;
  }

  document.title = job.records.length === 1 ? `${job.records[0].internalId} · Print` : `${job.records.length} documents · Print`;
  app.innerHTML = `<div class="print-wrap">${job.records
    .map((r) => EtaViewer.invoiceHtml(r, { logo: "icons/brand-logo.png" }))
    .join("")}</div>`;
  // Wait for the logo before opening the print dialog.
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))));
  setTimeout(() => window.print(), 300);
})();
