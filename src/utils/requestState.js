export function classifyRequestState({ loading = false, error = null, isEmpty = false } = {}) {
  if (error) return "error";
  if (loading) return "loading";
  if (isEmpty) return "empty";
  return "ready";
}

export function getRequestErrorMessage(error, resource = "data") {
  const code = String(error?.code || "").split("/").pop();
  if (code === "permission-denied") return `Access was denied while loading ${resource}.`;
  if (code === "failed-precondition") return `A Firestore index or query requirement prevented loading ${resource}.`;
  return `Could not load ${resource}. Please retry.`;
}

export function getRequestErrorCode(error) {
  return String(error?.code || "unknown-error").split("/").pop();
}

export function getRequestErrorDetails(error) {
  return error?.message || String(error || "No additional error details were provided.");
}
