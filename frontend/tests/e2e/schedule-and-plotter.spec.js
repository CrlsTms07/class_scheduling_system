// @ts-check
/**
 * The Schedule (to look at) and the Schedule Plotter in three steps (team decision, Nov 29, 2026),
 * and the teachers' loads (demo data from `php artisan migrate:fresh --seed`).
 */
import { expect, test } from "@playwright/test";

const PASSWORD = "Password123!";
const SHOTS = process.env.E2E_SHOTS ?? "test-results/shots";

/** @param {import("@playwright/test").Page} page */
async function signIn(page, email = "glc@deped.gov.ph") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test.describe.configure({ mode: "serial" });

test("the Schedule only shows: sections by department and rooms by building (Nov 29, 2026)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await page.goto("/schedule");
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Junior High" }).getByRole("link", { name: /Grade 7 – Sample A/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "New schedule" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Rooms & Buildings" }).click();
  await expect(page.getByRole("region", { name: "Junior High rooms" })).toBeVisible();

  // A section's week opens to look at, with the way to edit it in the Schedule Plotter.
  await page.getByRole("tab", { name: "Sections" }).click();
  await page.getByRole("link", { name: /Grade 7 – Sample A/ }).first().click();
  await expect(page).toHaveURL(/\/schedule\/sections\/\d+$/);
  await expect(page.getByRole("button", { name: /^Place next/ })).toHaveCount(0);
});

test("finds a section by its adviser", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await page.goto("/schedule");
  await page.getByLabel("Search the schedules").fill("Teacher Sample 2");
  await expect(page.getByRole("link", { name: /Grade 7 – Sample B/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Grade 7 – Sample A/ })).toHaveCount(0);
});

test("the Schedule Plotter: classrooms (step 1), the week by day (step 2) with Add Schedule (Dec 2, 2026)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await page.goto("/plotter");
  await expect(page.getByRole("heading", { level: 1, name: "Schedule Plotter" })).toBeVisible();
  const steps = page.getByRole("navigation", { name: "Steps" });
  await expect(steps.getByText("Step 1: Assign Section")).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Building" })).toBeVisible();

  // "+ Section" opens the room, with the sections to tick.
  await page.getByRole("link", { name: /^Add sections to room/ }).first().click();
  await expect(page.getByRole("heading", { name: "Grade Level and Section List" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add Section/ })).toBeVisible();

  // A section chip opens step 2: one card per day, and Add Schedule with Session and Break Time.
  await page.goto("/plotter");
  await page.getByRole("tablist", { name: "Building" }).getByRole("tab", { name: "Sample Building" }).click();
  await page.getByRole("link", { name: /G7 – Sample B/ }).first().click();
  await expect(page).toHaveURL(/\/plotter\/sections\/\d+\/schedule$/);
  await expect(page.getByRole("heading", { name: /Section's Daily Schedule/ })).toBeVisible();
  await page.getByRole("region", { name: "Monday" }).getByRole("button", { name: "Add Schedule" }).click();
  await expect(page.getByRole("dialog").getByRole("tab")).toHaveText(["Session", "Break Time"]);
  // Junior High: Monday to Thursday at once, or the day only; Friday has its own class hours.
  await expect(page.getByRole("dialog").getByRole("button", { name: "Monday – Thursday" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Monday only" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  await page.goto("/teacher-loading");
  await expect(page.getByRole("heading", { level: 1, name: "Teacher Loading" })).toHaveCount(0);
});

test("shows each teacher's loads on the Teachers page", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await page.goto("/teachers");
  await expect(page.getByRole("columnheader", { name: "Loads" })).toBeVisible();
  await expect(page.getByText(/^\d+ of 5$/).first()).toBeVisible();
});

for (const [path, name, ready] of [["/schedule", "schedule", /Grade 7 – Sample A/], ["/plotter", "plotter", /^Put each section in its classroom/]]) {
  for (const [width, height] of [[360, 640], [844, 390], [1366, 768]]) {
    test(`${name} fits ${width}×${height} with large enough targets`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await signIn(page);
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // Check the real content, not the loading placeholders.
      await expect(page.getByText(ready).first()).toBeVisible();
      await expect(page.locator(".skeleton")).toHaveCount(0);

      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("button, a")]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 1 && box.height > 1 && !element.closest("table") && (box.height < 44 || box.width < 44);
          })
          .map((element) => `${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)} ${(element.textContent ?? "").trim().slice(0, 30)}`),
      );
      expect(small).toEqual([]);

      // No text spills out of its button or tab (like a long tab label on a phone).
      const spilled = await page.evaluate(() =>
        [...document.querySelectorAll("button, a, [role=tab]")]
          .filter((element) => element.getBoundingClientRect().width > 1 && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflow === "visible")
          .map((element) => (element.textContent ?? "").trim().slice(0, 40)),
      );
      expect(spilled).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/${name}-${width}x${height}.png`, fullPage: true });
    });
  }
}

test("search boxes keep typing and deleting while their results redraw (Dec 2, 2026)", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  for (const path of ["/subjects", "/teachers", "/sections", "/buildings", "/schedule", "/plotter"]) {
    await page.goto(path);
    const box = page.getByRole("searchbox").first();
    await box.click();
    await page.keyboard.type("Mathematics Science", { delay: 40 });
    await page.waitForTimeout(400);
    // Each Backspace comes after a redraw (250 ms after the last key): every one must still delete.
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press("Backspace");
      await page.waitForTimeout(320);
    }
    await expect(page.getByRole("searchbox").first(), path).toHaveValue("Mathematics");
  }
});
