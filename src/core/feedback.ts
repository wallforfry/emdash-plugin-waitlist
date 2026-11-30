export type FieldError = "email" | "consent" | "captcha" | "unavailable";

export type FeedbackOutcome = Readonly<{ ok: true } | { ok: false; field: FieldError }>;

const FEEDBACK_PARAMS = ["waitlist", "field"];

/** Appends the outcome to the query and keeps any fragment after it. */
export const feedbackLocation = (returnTo: string, outcome: FeedbackOutcome): string => {
  const hashAt = returnTo.indexOf("#");
  const beforeHash = hashAt === -1 ? returnTo : returnTo.slice(0, hashAt);
  const fragment = hashAt === -1 ? "" : returnTo.slice(hashAt);
  const queryAt = beforeHash.indexOf("?");
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const params = new URLSearchParams(queryAt === -1 ? "" : beforeHash.slice(queryAt + 1));
  FEEDBACK_PARAMS.forEach((name) => params.delete(name));
  params.set("waitlist", outcome.ok ? "ok" : "error");
  if (!outcome.ok) params.set("field", outcome.field);
  return `${path}?${params.toString()}${fragment}`;
};
