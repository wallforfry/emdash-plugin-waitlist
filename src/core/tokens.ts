import { randomBytes } from "node:crypto";
import { deriveKey, hmac, safeEqual, sha256Hex } from "./crypto.js";

const CONFIRM_TOKEN_BYTES = 32;
const SEPARATOR = ".";

const ID_INFO = "emdash-plugin-waitlist/id/v1";
const UNSUBSCRIBE_INFO = "emdash-plugin-waitlist/unsubscribe/v1";
const EXPORT_INFO = "emdash-plugin-waitlist/export/v1";

export const subscriberId = (secret: string, normalizedEmail: string): string =>
  hmac(deriveKey(secret, ID_INFO), normalizedEmail).toString("base64url");

export const hashConfirmToken = (token: string): string => sha256Hex(token);

/** Only the hash is stored, so the database cannot rebuild a confirmation link. */
export const newConfirmToken = (): Readonly<{ token: string; hash: string }> => {
  const token = randomBytes(CONFIRM_TOKEN_BYTES).toString("base64url");
  return { token, hash: hashConfirmToken(token) };
};

/** Stateless: the subscriber id followed by its HMAC. Changing the secret invalidates every link. */
export const unsubscribeToken = (secret: string, id: string): string =>
  `${id}${SEPARATOR}${hmac(deriveKey(secret, UNSUBSCRIBE_INFO), id).toString("base64url")}`;

/** The id carried by a token whose signature is valid under this secret, otherwise null. */
export const verifyUnsubscribeToken = (secret: string, token: string): string | null => {
  const cut = token.indexOf(SEPARATOR);
  if (cut <= 0) return null;
  const id = token.slice(0, cut);
  const received = Buffer.from(token.slice(cut + 1), "base64url");
  const expected = hmac(deriveKey(secret, UNSUBSCRIBE_INFO), id);
  return safeEqual(received, expected) ? id : null;
};

export const signExport = (secret: string, expiresAt: number): string =>
  hmac(deriveKey(secret, EXPORT_INFO), String(expiresAt)).toString("base64url");

export const verifyExport = (
  secret: string,
  expiresAt: number,
  signature: string,
  now: number,
): boolean =>
  now <= expiresAt &&
  safeEqual(
    Buffer.from(signature, "base64url"),
    hmac(deriveKey(secret, EXPORT_INFO), String(expiresAt)),
  );
