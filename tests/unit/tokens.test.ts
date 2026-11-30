import { describe, expect, test } from "vitest";
import { deriveKey } from "../../src/core/crypto.js";
import {
  hashConfirmToken,
  newConfirmToken,
  signExport,
  subscriberId,
  unsubscribeToken,
  verifyExport,
  verifyUnsubscribeToken,
} from "../../src/core/tokens.js";

const SECRET = "a".repeat(32);
const OTHER = "b".repeat(32);

describe("deriveKey", () => {
  test("is 32 bytes and deterministic", () => {
    expect(deriveKey(SECRET, "x")).toHaveLength(32);
    expect(deriveKey(SECRET, "x").equals(deriveKey(SECRET, "x"))).toBe(true);
  });
  test("differs per info and per secret", () => {
    expect(deriveKey(SECRET, "x").equals(deriveKey(SECRET, "y"))).toBe(false);
    expect(deriveKey(SECRET, "x").equals(deriveKey(OTHER, "x"))).toBe(false);
  });
});

describe("subscriberId", () => {
  test("is deterministic base64url", () => {
    expect(subscriberId(SECRET, "a@b.co")).toBe(subscriberId(SECRET, "a@b.co"));
    expect(subscriberId(SECRET, "a@b.co")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  test("differs between secrets and emails", () => {
    expect(subscriberId(SECRET, "a@b.co")).not.toBe(subscriberId(OTHER, "a@b.co"));
    expect(subscriberId(SECRET, "a@b.co")).not.toBe(subscriberId(SECRET, "c@b.co"));
  });
});

describe("newConfirmToken", () => {
  test("is 256 bits in base64url", () => {
    expect(newConfirmToken().token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  test("two tokens differ", () => {
    expect(newConfirmToken().token).not.toBe(newConfirmToken().token);
  });
  test("hash matches hashConfirmToken", () => {
    const { token, hash } = newConfirmToken();
    expect(hashConfirmToken(token)).toBe(hash);
  });
});

describe("hashConfirmToken", () => {
  test("is SHA-256 in hexadecimal", () => {
    expect(hashConfirmToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  test("does not contain the token", () => {
    expect(hashConfirmToken("plain-token")).not.toContain("plain");
  });
});

describe("unsubscribe token", () => {
  const token = unsubscribeToken(SECRET, "01A");
  test("is the id then a 256-bit signature", () => {
    expect(token).toMatch(/^01A\.[A-Za-z0-9_-]{43}$/);
  });
  test("is stable for one id", () => {
    expect(unsubscribeToken(SECRET, "01A")).toBe(token);
  });
  test("verifies and returns the id", () => {
    expect(verifyUnsubscribeToken(SECRET, token)).toBe("01A");
  });
  test("another secret is refused", () => {
    expect(verifyUnsubscribeToken(OTHER, token)).toBeNull();
  });
  test("the signature of another id is refused", () => {
    expect(verifyUnsubscribeToken(SECRET, `01B.${token.split(".")[1] ?? ""}`)).toBeNull();
  });
  test("a tampered HMAC is refused", () => {
    const last = token.endsWith("A") ? "B" : "A";
    expect(verifyUnsubscribeToken(SECRET, `${token.slice(0, -1)}${last}`)).toBeNull();
  });
  test.each([[""], ["01A"], [".abc"], ["01A."], ["01A.short"], ["unknown"]])(
    "malformed token %j is refused",
    (raw) => {
      expect(verifyUnsubscribeToken(SECRET, raw)).toBeNull();
    },
  );
});

describe("export signature", () => {
  const expiresAt = 1_700_000_000_000;
  const signature = signExport(SECRET, expiresAt);
  test("is valid up to expiry inclusive", () => {
    expect(verifyExport(SECRET, expiresAt, signature, expiresAt - 1)).toBe(true);
    expect(verifyExport(SECRET, expiresAt, signature, expiresAt)).toBe(true);
  });
  test("is invalid one millisecond after expiry", () => {
    expect(verifyExport(SECRET, expiresAt, signature, expiresAt + 1)).toBe(false);
  });
  test("a tampered signature is refused", () => {
    const last = signature.endsWith("A") ? "B" : "A";
    expect(verifyExport(SECRET, expiresAt, `${signature.slice(0, -1)}${last}`, expiresAt - 1)).toBe(false);
    expect(verifyExport(SECRET, expiresAt, "", expiresAt - 1)).toBe(false);
  });
  test("another secret or another expiry is refused", () => {
    expect(verifyExport(OTHER, expiresAt, signature, expiresAt - 1)).toBe(false);
    expect(verifyExport(SECRET, expiresAt + 1000, signature, expiresAt - 1)).toBe(false);
  });
});
