import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { designFile } from "./support/designs";
import { collectErrors, importDesign, openEditor } from "./support/measure";

// SPEC-surprise-outages.md: a surprise outage on the load page, start to result. The pick
// is made with a fixed Math.random, set in the page for the one click that starts it, so
// the app needs no test hook: link-shortener/good's Link API 1 goes off at 2:00, in the
// spike, and Link API 2 can't cope alone (the N+1 lesson).

/** Move the playback position as dragging the bar would (Playwright can't fill a range input). */
async function seek(page: Page, step: number | "end"): Promise<void> {
  await page.evaluate((to) => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Playback position"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(input, to === "end" ? input.max : String(to));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, step);
}

test("a surprise outage stays hidden until it's answered, then shows as an outage", async ({ page }) => {
  const errors = collectErrors(page);
  await openEditor(page);
  const fixture = readFileSync(path.join("challenges", "link-shortener", "fixtures", "good.yaml"), "utf8");
  await importDesign(page, designFile("link-shortener-design.yaml", `challenge: link-shortener\n${fixture}`), 7);
  await page.getByRole("button", { name: "Simulate load" }).click();
  await page.waitForURL("**/simulate");

  const panel = page.getByRole("complementary", { name: "Scenario and results" });
  const start = panel.getByRole("button", { name: "Start a surprise outage" });
  await expect(start).toBeVisible({ timeout: 30_000 });
  // Kinds by name: cache, database, instance → 0.7 picks instance; 0.1 picks Link API 1 of
  // the two; 0 picks the first step allowed, 10% of the 20-minute window: 2:00.
  await page.evaluate(() => {
    const original = Math.random;
    const picks = [0.7, 0.1, 0];
    Math.random = () => picks.shift() ?? original();
    try {
      [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Start a surprise outage"))!.click();
    } finally {
      Math.random = original;
    }
  });

  // Hidden: no power buttons, no summary, no Outages list.
  await expect(panel.getByRole("button", { name: "Answer now" })).toBeVisible();
  await expect(panel.getByText("The summary appears once you've said what went down.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Switch off/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "What happened" })).toHaveCount(0);

  // At 3:00 the instance that's off reads as a dead machine on a dashboard, not "Off since".
  await panel.getByRole("button", { name: "Pause" }).click();
  await seek(page, 90);
  const api1 = page.getByRole("group", { name: /^Link API 1:/ });
  await expect(api1).toHaveAttribute("aria-label", /^Link API 1: No traffic · [\d,]+ failed$/);

  // The end of playback opens the questions.
  await seek(page, "end");
  await expect(panel.getByRole("group", { name: "What went down?" })).toBeVisible();
  await panel.getByRole("radio", { name: "Link API 1" }).check();
  await panel.getByRole("radio", { name: /couldn't cope/ }).check();
  await panel.getByRole("button", { name: "Check" }).click();

  await expect(panel.getByText("You said Link API 1. Right.")).toBeVisible();
  await expect(panel.getByText(/^Right: The rest of the pool took its share, but couldn't cope/)).toBeVisible();
  await expect(panel.getByText("Link API 1: off 2:00 (surprise)")).toBeVisible();
  await expect(page.getByRole("region", { name: "What happened" })).toBeVisible();
  await seek(page, 90);
  await expect(api1).toHaveAttribute("aria-label", "Link API 1: Off since 2:00");
  await expect(page.getByRole("button", { name: "Bring back Link API 1" })).toBeVisible();
  expect(errors).toEqual([]);
});
