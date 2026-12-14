import { createElement as h } from "react";
import {
  classifyRequestState,
  getRequestErrorCode,
  getRequestErrorDetails,
  getRequestErrorMessage,
} from "../utils/requestState.js";

export default function RequestState({
  loading = false,
  error = null,
  isEmpty = false,
  resource = "data",
  loadingMessage = "Loading...",
  emptyMessage = "Nothing to show yet.",
  onRetry,
  children,
}) {
  const state = classifyRequestState({ loading, error, isEmpty });
  if (state === "ready") return children || null;
  if (state === "loading") {
    return h("div", { className: "request-state", role: "status" }, loadingMessage);
  }
  if (state === "empty") {
    return h("div", { className: "request-state request-state-empty", role: "status" }, emptyMessage);
  }

  return h(
    "div",
    { className: "request-state request-state-error", role: "alert" },
    h("p", null, getRequestErrorMessage(error, resource)),
    onRetry ? h("button", { type: "button", onClick: onRetry }, "Retry") : null,
    h(
      "details",
      null,
      h("summary", null, "Details"),
      h("p", null, h("strong", null, getRequestErrorCode(error))),
      h("p", null, getRequestErrorDetails(error))
    )
  );
}
