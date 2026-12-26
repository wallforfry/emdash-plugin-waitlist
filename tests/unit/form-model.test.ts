import { describe, expect, test } from "vitest";
import { formModel } from "../../src/astro/form-model.js";
import { settingsOf } from "./settings-fixture.js";

const settings = settingsOf();

describe("formModel anchor", () => {
  const url = new URL("https://acme.test/pricing");

  test("without an anchor, the form keeps the 0.1 one", () => {
    const model = formModel({ settings, url });
    expect(model.anchor).toBe("waitlist");
    expect(model.returnTo).toBe("/pricing#waitlist");
  });

  test("an anchor names the instance and its return path", () => {
    const model = formModel({ settings, url, anchor: "waitlist-abc" });
    expect(model.anchor).toBe("waitlist-abc");
    expect(model.returnTo).toBe("/pricing#waitlist-abc");
  });

  test("the anchor is sanitised before it reaches the id and the return path", () => {
    const model = formModel({ settings, url, anchor: "waitlist-\"><x" });
    expect(model.anchor).toBe("waitlist-x");
    expect(model.returnTo).toBe("/pricing#waitlist-x");
  });

  test("an explicit returnTo without a fragment lands on the instance", () =>
    expect(formModel({ settings, url, anchor: "waitlist-abc", returnTo: "/thanks?a=1" }).returnTo).toBe(
      "/thanks?a=1#waitlist-abc",
    ));

  test("an explicit returnTo with a fragment is kept as is", () =>
    expect(formModel({ settings, url, anchor: "waitlist-abc", returnTo: "/thanks#top" }).returnTo).toBe(
      "/thanks#top",
    ));

  test("without an anchor, an explicit returnTo is kept as in 0.1", () =>
    expect(formModel({ settings, url, returnTo: "/thanks" }).returnTo).toBe("/thanks"));

  test("two forms on one page: the feedback shows on the submitted one only", () => {
    const back = new URL("https://acme.test/pricing?waitlist=ok&wl_form=waitlist-abc");
    expect(formModel({ settings, url: back, anchor: "waitlist-abc" }).feedback).toMatchObject({ ok: true });
    expect(formModel({ settings, url: back, anchor: "waitlist-def" }).feedback).toBeNull();
    expect(formModel({ settings, url: back }).feedback).toBeNull();
  });

  test("feedback for the default form leaves the block forms alone", () => {
    const back = new URL("https://acme.test/pricing?waitlist=error&field=email");
    expect(formModel({ settings, url: back }).feedback).toMatchObject({ ok: false, field: "email" });
    expect(formModel({ settings, url: back, anchor: "waitlist-abc" }).feedback).toBeNull();
  });
});

describe("formModel source and consent", () => {
  const url = new URL("https://acme.test/beta");

  test("without a source, the form posts the default one and the site's consent text", () => {
    const model = formModel({ settings, url });
    expect(model.source).toBe("default");
    expect(model.labels.consent).toContain(settings.siteName);
  });

  test("a form names its source and words its own consent, with the site name filled in", () => {
    const model = formModel({ settings, url, source: "Beta", consent: "Write to me about the {siteName} beta." });
    expect(model.source).toBe("beta");
    expect(model.labels.consent).toBe(`Write to me about the ${settings.siteName} beta.`);
  });
});
