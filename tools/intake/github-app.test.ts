// The intake's GitHub App setup (github-app.ts, D157): the manifest it registers (no permissions, no events, the
// Worker's callback its one return), the page that posts it whole, and its wrangler pinned with the deploy workflow's.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../run/cli.ts";
import { appManifest, formPage, html, WRANGLER } from "./github-app.ts";

describe("the intake's GitHub App (D157)", () => {
  it("asks for no permissions and no events, its webhook off, the Worker's callback its one return", () => {
    const m = appManifest("https://m3a-intake.example.workers.dev/", 5199);
    expect(m).toMatchObject({ name: "m3a intake", public: true, default_permissions: {}, default_events: [], hook_attributes: { active: false } });
    expect(m).toMatchObject({ request_oauth_on_install: false, setup_on_update: false });
    expect(m.callback_urls).toEqual(["https://m3a-intake.example.workers.dev/auth/github/callback"]);
    expect(m.redirect_url).toBe("http://127.0.0.1:5199/done");
  });

  it("posts the manifest whole, escaped, with the run's state", () => {
    const m = appManifest("https://w.example", 5200, `a "quoted" <name> & more`), page = formPage(m, "abc123");
    expect(page).toContain(`action="https://github.com/settings/apps/new?state=abc123"`);
    const value = /name="manifest" value="([^"]*)"/.exec(page)![1]!;
    expect(value).not.toMatch(/[<>"]/);
    const back = value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    expect(JSON.parse(back)).toEqual(m);
    expect(html(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });

  it("runs the wrangler the deploy workflow pins", () => {
    const pins = readFileSync(join(ROOT, ".github/workflows/intake-deploy.yml"), "utf8").match(/wrangler@[\d.]+/g);
    expect(new Set(pins)).toEqual(new Set([WRANGLER]));
  });
});
