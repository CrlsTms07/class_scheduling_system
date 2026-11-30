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

test("the Schedule Plotter goes from the section (step 1) to its subjects (step 2) and teachers (step 3)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await page.goto("/plotter");
  await expect(page.getByRole("heading", { level: 1, name: "Schedule Plotter" })).toBeVisible();
  const steps = page.getByRole("navigation", { name: "Steps" });
  await expect(steps.getByText("Step 1: Assign Section")).toBeVisible();

  await page.getByRole("button", { name: /: Grade 7 – Sample B$/ }).click();
  await expect(page).toHaveURL(/\/plotter\/sections\/\d+\/subjects$/);
  await expect(steps.getByRole("link", { name: /Step 2: Assign Subject & Time Slots/ })).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("button", { name: /^Save and assign teachers/ })).toBeVisible();

  // Step 3: each placed subject gets its teacher here; the Teacher Loading page is gone.
  await steps.getByRole("link", { name: /Step 3: Assign Teacher/ }).click();
  await expect(page.getByRole("region", { name: "Assign teachers" })).toBeVisible();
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

for (const [path, name, ready] of [["/schedule", "schedule", /Grade 7 – Sample A/], ["/plotter", "plotter", /^G7 – Sample A$/]]) {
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
