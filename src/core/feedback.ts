export const FIELD_ERRORS = ["email", "consent", "captcha", "unavailable"] as const;
export type FieldError = (typeof FIELD_ERRORS)[number];

export type FeedbackOutcome = Readonly<{ ok: true } | { ok: false; field: FieldError }>;

/** The anchor of a form placed in code with no `anchor` prop, as in 0.1. */
export const DEFAULT_FORM_ANCHOR = "waitlist";
const MAX_FORM_ANCHOR_LENGTH = 64;

/** Names the form instance the feedback belongs to; absent for the default anchor, as in 0.1. */
const FORM_PARAM = "wl_form";
const FEEDBACK_PARAMS = ["waitlist", "field", FORM_PARAM];

/** Reduces a requested anchor to an id and a query value that need no escaping. */
export const formAnchor = (raw: string | undefined): string => {
  const cleaned = (raw ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, MAX_FORM_ANCHOR_LENGTH);
  return cleaned === "" ? DEFAULT_FORM_ANCHOR : cleaned;
};

/** Appends the outcome and the form it answers to the query, and keeps any fragment after it. */
export const feedbackLocation = (returnTo: string, outcome: FeedbackOutcome, anchor: string): string => {
  const hashAt = returnTo.indexOf("#");
  const beforeHash = hashAt === -1 ? returnTo : returnTo.slice(0, hashAt);
  const fragment = hashAt === -1 ? "" : returnTo.slice(hashAt);
  const queryAt = beforeHash.indexOf("?");
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const params = new URLSearchParams(queryAt === -1 ? "" : beforeHash.slice(queryAt + 1));
  FEEDBACK_PARAMS.forEach((name) => params.delete(name));
  params.set("waitlist", outcome.ok ? "ok" : "error");
  if (!outcome.ok) params.set("field", outcome.field);
  if (anchor !== DEFAULT_FORM_ANCHOR) params.set(FORM_PARAM, anchor);
  return `${path}?${params.toString()}${fragment}`;
};

/** Reads back what `feedbackLocation` wrote for the form at `anchor`; anything else carries no feedback. */
export const readFeedback = (params: URLSearchParams, anchor: string): FeedbackOutcome | null => {
  if ((params.get(FORM_PARAM) ?? DEFAULT_FORM_ANCHOR) !== anchor) return null;
  const state = params.get("waitlist");
  if (state === "ok") return { ok: true };
  if (state !== "error") return null;
  const field = FIELD_ERRORS.find((candidate) => candidate === params.get("field"));
  return field === undefined ? null : { ok: false, field };
};
