import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

const KEY_BYTES = 32;

export const deriveKey = (secret: string, info: string): Buffer =>
  Buffer.from(hkdfSync("sha256", secret, new Uint8Array(0), info, KEY_BYTES));

export const hmac = (key: Buffer, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest();

export const sha256Hex = (data: string): string => createHash("sha256").update(data).digest("hex");

export const safeEqual = (a: Buffer, b: Buffer): boolean =>
  a.length === b.length && timingSafeEqual(a, b);
