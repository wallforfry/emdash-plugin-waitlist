export const FIELD_ERRORS = ["email", "consent", "captcha", "unavailable"] as const;
export type FieldError = (typeof FIELD_ERRORS)[number];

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

/** Reads back what `feedbackLocation` wrote; anything else carries no feedback. */
export const readFeedback = (params: URLSearchParams): FeedbackOutcome | null => {
  const state = params.get("waitlist");
  if (state === "ok") return { ok: true };
  if (state !== "error") return null;
  const field = FIELD_ERRORS.find((candidate) => candidate === params.get("field"));
  return field === undefined ? null : { ok: false, field };
};
