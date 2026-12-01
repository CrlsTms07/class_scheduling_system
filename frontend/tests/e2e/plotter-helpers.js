// @ts-check
/**
 * Adding a class in step 2 of the Schedule Plotter (Dec 2, 2026), shared by the E2E tests: open the
 * day, Add Schedule, tap a class hour of the session, choose the subject (its teacher comes with it).
 */
import { expect } from "@playwright/test";

/**
 * @param {import("@playwright/test").Page} page
 * @param {{ sectionId: string | number | undefined, day: string, time: string, subject: string }} input
 *   time: a class hour of the session, as its button reads, like "11:30 AM – 12:10 PM"
 * @returns {Promise<import("@playwright/test").Locator>} the dialog, when it stays open (a conflict)
 */
export async function addClass(page, { sectionId, day, time, subject }) {
  await page.goto(`/plotter/sections/${sectionId}/schedule`);
  const card = page.getByRole("region", { name: day });
  const add = card.getByRole("button", { name: "Add Schedule" });
  if ((await add.count()) === 0) await card.getByRole("button", { name: new RegExp(day) }).first().click();
  await add.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/^Class hours already entered/).click();
  await dialog.getByRole("button", { name: time }).click();
  await dialog.getByLabel("Subject", { exact: true }).click();
  await page.getByLabel("Search subject").fill(subject);
  await page.getByRole("option", { name: new RegExp(subject) }).first().click();
  await dialog.getByRole("button", { name: "Submit" }).click();
  return dialog;
}

/**
 * Step 3: Submit for approval, answering the question.
 * @param {import("@playwright/test").Page} page
 * @param {string | number | undefined} sectionId
 */
export async function submitFromTimetable(page, sectionId) {
  await page.goto(`/plotter/sections/${sectionId}/timetable`);
  await page.getByRole("button", { name: "Submit for approval" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/^Are you sure\?/)).toBeVisible();
  await dialog.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByText(/was sent to the Admin for approval/)).toBeVisible();
}
