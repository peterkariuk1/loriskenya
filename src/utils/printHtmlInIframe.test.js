import assert from "node:assert/strict";
import test from "node:test";
import { printHtmlInIframe } from "./printHtmlInIframe.js";

test("print iframe keeps printable content visible and uses a full-size viewport", async () => {
  const listeners = {};
  const frameListeners = {};
  let printed = false;
  let htmlAtAppend;
  let iframe;
  const frameWindow = {
    addEventListener: (name, callback) => {
      frameListeners[name] = callback;
    },
    removeEventListener: () => {},
    focus: () => {},
    print: () => {
      printed = true;
    },
  };
  const documentRef = {
    title: "Admin",
    body: {
      appendChild: (element) => {
        htmlAtAppend = element.html;
      },
    },
    createElement: () => {
      iframe = {
        style: {},
        contentWindow: frameWindow,
        addEventListener: (name, callback) => {
          listeners[name] = callback;
        },
        setAttribute: () => {},
        remove: () => {},
        set srcdoc(value) {
          this.html = value;
          queueMicrotask(() => listeners.load());
        },
      };
      return iframe;
    },
  };
  const windowRef = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  await printHtmlInIframe(
    { html: "<h1>Amber</h1>", filename: "Products" },
    { documentRef, windowRef, cleanupTimeout: 1000 }
  );

  assert.equal(iframe.html, "<h1>Amber</h1>");
  assert.equal(htmlAtAppend, "<h1>Amber</h1>");
  assert.equal(iframe.style.width, "100vw");
  assert.equal(iframe.style.height, "100vh");
  assert.equal(iframe.style.opacity, undefined);
  assert.equal(printed, true);
  frameListeners.afterprint();
});
