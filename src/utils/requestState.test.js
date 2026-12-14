import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RequestState from "../components/RequestState.js";
import { classifyRequestState, getRequestErrorCode, getRequestErrorMessage } from "./requestState.js";

test("classifies empty results only after loading and error checks", () => {
  assert.equal(classifyRequestState({ loading: true, isEmpty: true }), "loading");
  assert.equal(classifyRequestState({ error: { code: "permission-denied" }, isEmpty: true }), "error");
  assert.equal(classifyRequestState({ isEmpty: true }), "empty");
  assert.equal(classifyRequestState({}), "ready");
});

test("distinguishes permission and index errors from empty results", () => {
  assert.equal(getRequestErrorCode({ code: "firestore/permission-denied" }), "permission-denied");
  assert.equal(getRequestErrorMessage({ code: "permission-denied" }, "customers"), "Access was denied while loading customers.");
  assert.match(getRequestErrorMessage({ code: "failed-precondition" }, "orders"), /index or query requirement/);
});

test("renders loading, empty, retry, and collapsed error details states", () => {
  const loading = renderToStaticMarkup(createElement(RequestState, { loading: true }));
  const empty = renderToStaticMarkup(createElement(RequestState, { isEmpty: true, emptyMessage: "No customers yet." }));
  const error = renderToStaticMarkup(createElement(RequestState, {
    error: { code: "permission-denied", message: "Query lacked shopId." },
    resource: "customers",
    onRetry: () => {},
  }));

  assert.match(loading, /role="status"/);
  assert.match(empty, /No customers yet\./);
  assert.match(error, /role="alert"/);
  assert.match(error, /Retry/);
  assert.match(error, /<details>/);
  assert.match(error, /permission-denied/);
  assert.match(error, /Query lacked shopId\./);
});
