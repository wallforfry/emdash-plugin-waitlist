import { describe, expect, test } from "vitest";
import { subscribersCsv } from "../../src/core/csv.js";

const HEADER = "email,locale,createdAt,confirmedAt,unsubscribeUrl,sources";

const row = (email: string) => ({
  email,
  locale: "en",
  createdAt: "x",
  confirmedAt: "y",
  unsubscribeUrl: "z",
  sources: "default",
});

describe("subscribersCsv", () => {
  test("header only without rows", () => expect(subscribersCsv([])).toBe(`${HEADER}\r\n`));

  test("one CRLF-terminated line per row", () =>
    expect(
      subscribersCsv([
        {
          email: "a@b.test",
          locale: "fr",
          createdAt: "2026-11-30T10:00:00.000Z",
          confirmedAt: "2026-11-30T10:05:00.000Z",
          unsubscribeUrl: "https://example.test/waitlist/unsubscribe?t=abc&l=fr",
          sources: "default beta",
        },
        row("c@d.test"),
      ]),
    ).toBe(
      `${HEADER}\r\na@b.test,fr,2026-11-30T10:00:00.000Z,2026-11-30T10:05:00.000Z,https://example.test/waitlist/unsubscribe?t=abc&l=fr,default beta\r\nc@d.test,en,x,y,z,default\r\n`,
    ));

  test("doubles quotes and quotes cells with commas", () =>
    expect(subscribersCsv([row('a"b,c@d.test')])).toBe(`${HEADER}\r\n"a""b,c@d.test",en,x,y,z,default\r\n`));

  test("quotes cells with a line break", () =>
    expect(subscribersCsv([row("a\nb")])).toBe(`${HEADER}\r\n"a\nb",en,x,y,z,default\r\n`));

  test.each([["=1+1@d.test"], ["+33@d.test"], ["-x@d.test"], ["@x@d.test"], ["\tx@d.test"]])(
    "neutralises formula cell %j",
    (email) => expect(subscribersCsv([row(email)])).toContain(`'${email}`),
  );

  test("quotes a neutralised cell that also holds a comma", () =>
    expect(subscribersCsv([row("=a,b")])).toContain(`"'=a,b"`));
});
