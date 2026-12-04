// @ts-check
/**
 * Key flows of the new app (demo data from `php artisan migrate:fresh --seed`):
 * sign in, add a class in step 2, a conflict that explains itself, submit from step 3,
 * and the section page at phone, phone-landscape and laptop sizes.
 */
import { expect, test } from "@playwright/test";
import { addClass, submitFromTimetable } from "./plotter-helpers.js";

const PASSWORD = "Password123!";
const SECTION_A = process.env.E2E_SECTION_A;
const SECTION_B = process.env.E2E_SECTION_B;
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

test("signs in and shows the term being worked on", async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(/Second Term/).first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Schedule Plotter" })).toBeVisible();
});

test("adds a class in step 2: a class hour of the session, the subject and its teacher (Dec 2, 2026)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await addClass(page, { sectionId: SECTION_A, day: "Friday", time: "6:30 AM – 7:10 AM", subject: "Homeroom Guidance" });
  await expect(page.getByText(/^Homeroom Guidance was added on Friday/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Friday" }).getByText("Homeroom Guidance", { exact: true })).toBeVisible();
});

test("refuses a class whose teacher is already teaching then, and says so in the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  // The same Homeroom teacher, at the time Sample A just took.
  // Said while filling in (Dec 4, 2026), and Submit stays off.
  const dialog = await addClass(page, { sectionId: SECTION_B, day: "Friday", time: "6:30 AM – 7:10 AM", subject: "Homeroom Guidance", expectProblem: true });
  await expect(dialog.getByText(/^This cannot be saved: .*is teaching .*Sample A/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Submit" })).toBeDisabled();
});

test("submits for approval from the timetable (step 3), after a question", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page);
  await submitFromTimetable(page, SECTION_A);
  await expect(page.getByText("Pending approval").first()).toBeVisible();
});

for (const [width, height] of [[360, 640], [844, 390], [1366, 768]]) {
  test(`fits a ${width}×${height} screen without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signIn(page);
    // Step 2 of the Schedule Plotter, the busiest page of the section.
    await page.goto(`/plotter/sections/${SECTION_B}/schedule`);
    await expect(page.getByRole("heading", { level: 1, name: /Grade 7 – Sample B/ })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Every visible button and link is at least 44×44 px (touch targets).
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("button, a")]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 1 && box.height > 1 && !element.closest("table") && (box.height < 44 || box.width < 44);
        })
        .map((element) => `${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)} ${(element.textContent ?? "").trim().slice(0, 30)}`),
    );
    expect(small).toEqual([]);

    await page.screenshot({ path: `${SHOTS}/section-${width}x${height}.png`, fullPage: true });
  });
}
