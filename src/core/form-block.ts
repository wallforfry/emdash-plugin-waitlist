import { DEFAULT_FORM_ANCHOR } from "./feedback.js";

/** The Portable Text block that places the form, and the `action_id` of each of its fields. */
export const FORM_BLOCK_TYPE = "waitlistForm";
export const FORM_BLOCK_FIELDS = { locale: "locale", returnTo: "returnTo" } as const;

export type FormBlockProps = Readonly<{ locale?: string; returnTo?: string; anchor?: string }>;

const filled = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

/**
 * The editor saves the block as `{ _type, _key, ...fieldValues }`, each value under its `action_id`. An empty
 * field leaves the form's default, and the `_key` gives each block its own anchor.
 */
export const formBlockProps = (node: Readonly<Record<string, unknown>>): FormBlockProps => {
  const locale = filled(node[FORM_BLOCK_FIELDS.locale]);
  const returnTo = filled(node[FORM_BLOCK_FIELDS.returnTo]);
  const key = filled(node["_key"]);
  return {
    ...(locale === undefined ? {} : { locale }),
    ...(returnTo === undefined ? {} : { returnTo }),
    ...(key === undefined ? {} : { anchor: `${DEFAULT_FORM_ANCHOR}-${key}` }),
  };
};
