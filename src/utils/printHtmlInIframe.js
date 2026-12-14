const DEFAULT_CLEANUP_TIMEOUT = 5 * 60 * 1000;
const LOAD_TIMEOUT = 15000;

export function printHtmlInIframe(
  { html, filename },
  { documentRef = globalThis.document, windowRef = globalThis.window, cleanupTimeout = DEFAULT_CLEANUP_TIMEOUT } = {}
) {
  return new Promise((resolve, reject) => {
    if (!documentRef?.body || typeof html !== "string" || !html.trim()) {
      reject(new Error("Printable content is not available."));
      return;
    }

    const previousTitle = documentRef.title;
    const iframe = documentRef.createElement("iframe");
    iframe.title = "Printable product list";
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.left = "-10000px";
    iframe.style.bottom = "0";
    iframe.style.width = "1px";
    iframe.style.height = "1px";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";

    let settled = false;
    let loadTimer;
    let cleanupTimer;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      windowRef?.removeEventListener("afterprint", cleanup);
      iframe.contentWindow?.removeEventListener("afterprint", cleanup);
      clearTimeout(loadTimer);
      clearTimeout(cleanupTimer);
      documentRef.title = previousTitle;
      iframe.remove();
    };

    const fail = (error) => {
      cleanup();
      reject(error instanceof Error ? error : new Error("The print view could not be opened."));
    };

    iframe.addEventListener("error", () => fail(new Error("The print view could not be loaded.")), { once: true });
    iframe.addEventListener("load", () => {
      if (settled) return;
      try {
        const frameWindow = iframe.contentWindow;
        if (!frameWindow) throw new Error("The print view is unavailable.");
        frameWindow.addEventListener("afterprint", cleanup);
        windowRef?.addEventListener("afterprint", cleanup, { once: true });
        documentRef.title = filename;
        cleanupTimer = setTimeout(cleanup, cleanupTimeout);
        frameWindow.focus();
        frameWindow.print();
        resolve();
      } catch (error) {
        fail(error);
      }
    }, { once: true });

    loadTimer = setTimeout(() => {
      if (!settled) fail(new Error("The print view did not finish loading."));
    }, LOAD_TIMEOUT);
    documentRef.body.appendChild(iframe);
    iframe.srcdoc = html;
  });
}
