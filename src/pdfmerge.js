// Merges PDFs into one file. ETA's PDFs are encrypted (permissions password,
// no open password). pdf-lib cannot decrypt, and copying encrypted pages with
// `ignoreEncryption` produces blank pages, so encrypted files are rendered
// with PDF.js and added as page images; other files are copied as they are.
const EtaPdf = (() => {
  const SCALE = 2; // render at 144 dpi
  let pdfjsReady = null;

  // PDF.js is large, so the background injects it into this tab on first use.
  // Its worker script defines globalThis.pdfjsWorker, which makes PDF.js run
  // on this thread instead of starting a Worker the page would refuse.
  function loadPdfJs() {
    if (globalThis.pdfjsLib && globalThis.pdfjsWorker) return Promise.resolve();
    if (!pdfjsReady) {
      pdfjsReady = chrome.runtime.sendMessage({ type: "LOAD_PDFJS" }).then((res) => {
        if (!res || !res.ok || !globalThis.pdfjsLib) throw new Error("PDF.js could not be loaded" + (res && res.error ? ": " + res.error : ""));
      });
      pdfjsReady.catch(() => (pdfjsReady = null));
    }
    return pdfjsReady;
  }

  async function addRendered(merged, bytes) {
    await loadPdfJs();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes).slice(), isEvalSupported: false }).promise;
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: SCALE });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
        const image = await merged.embedJpg(await blob.arrayBuffer());
        merged.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, width: size.width, height: size.height });
        page.cleanup();
      }
    } finally {
      await doc.destroy();
    }
  }

  // buffers: [ArrayBuffer | Uint8Array]. Returns the merged PDF bytes.
  // opts: { progress(done, total), onError(index, error) }
  async function merge(buffers, opts = {}) {
    const merged = await PDFLib.PDFDocument.create();
    for (let i = 0; i < buffers.length; i++) {
      try {
        let src = null;
        try {
          src = await PDFLib.PDFDocument.load(buffers[i]);
        } catch (e) {
          if (!/encrypt/i.test(e.message)) throw e;
        }
        if (src && !src.isEncrypted) (await merged.copyPages(src, src.getPageIndices())).forEach((p) => merged.addPage(p));
        else await addRendered(merged, buffers[i]);
      } catch (e) {
        if (opts.onError) opts.onError(i, e);
        else throw e;
      }
      if (opts.progress) opts.progress(i + 1, buffers.length);
    }
    if (!merged.getPageCount()) throw new Error("No pages could be merged.");
    return merged.save();
  }

  return { merge };
})();
