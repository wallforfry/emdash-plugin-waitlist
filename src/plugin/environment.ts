import { MIN_SECRET_LENGTH } from "./secret.js";

export type Environment = Readonly<
  { ok: true; secret: string; turnstileSecret: string | null } | { ok: false; reason: string }
>;

/** Reads the secrets at request time. A refusal names the variable, never its value. */
export const readEnvironment = (env: Readonly<Record<string, string | undefined>>): Environment => {
  const secret = env["WAITLIST_SECRET"] ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      reason: `WAITLIST_SECRET is ${secret === "" ? "missing" : "too short"} (at least ${MIN_SECRET_LENGTH} characters)`,
    };
  }
  const turnstileSecret = env["TURNSTILE_SECRET_KEY"] ?? "";
  return { ok: true, secret, turnstileSecret: turnstileSecret === "" ? null : turnstileSecret };
};
