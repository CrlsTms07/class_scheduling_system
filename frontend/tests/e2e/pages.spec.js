// @ts-check
/**
 * Every other page of the new app: dashboards, setup steps, Admin pages, the account pages, the
 * guide, rooms and buildings (demo data from `php artisan migrate:fresh --seed`).
 */
import { expect, test } from "@playwright/test";

const PASSWORD = "Password123!";
const SHOTS = process.env.E2E_SHOTS ?? "test-results/shots";

/**
 * @param {import("@playwright/test").Page} page
 * @param {string} email
 */
async function signIn(page, email) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/**
 * Fills a text field of the open dialog.
 * @param {import("@playwright/test").Page} page
 * @param {string} label
 * @param {string} value
 */
async function fill(page, label, value) {
  await page.getByRole("dialog").getByRole("textbox", { name: new RegExp(`^${label}`) }).first().fill(value);
}

/**
 * Picks an option of a searchable dropdown in the open dialog.
 * @param {import("@playwright/test").Page} page
 * @param {string} label
 * @param {string} option
 */
async function choose(page, label, option) {
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${label}`) }).first().click();
  await page.getByRole("option", { name: new RegExp(option) }).first().click();
}

test.describe.configure({ mode: "serial" });

test("dashboards fit each role", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, "admin@deped.gov.ph");
  await expect(page.getByText("Accounts to activate")).toBeVisible();
  await expect(page.getByRole("region", { name: "Steps to make the schedule" })).toBeVisible();

  await signIn(page, "glc@deped.gov.ph");
  await expect(page.getByRole("region", { name: "Steps to make the schedule" })).toBeVisible();
  await expect(page.getByText("Waiting for approval")).toBeVisible();

  await signIn(page, "teacher@deped.gov.ph");
  await expect(page.getByText("Next class")).toBeVisible();
  await page.getByRole("link", { name: "Open My Schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My Schedule" })).toBeVisible();
  await page.goto("/my-profile");
  await expect(page.getByRole("heading", { level: 1, name: "My Profile" })).toBeVisible();
  // A teacher cannot open the setup pages.
  await page.goto("/sections");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("adds a building with a room, a subject, a section and a teacher, then its class hours in the Schedule Plotter", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, "admin@deped.gov.ph");

  await page.goto("/buildings");
  await page.getByRole("button", { name: "Add building" }).first().click();
  await fill(page, "Building Name", "Annex E2E");
  if (await page.getByRole("dialog").getByRole("button", { name: /^Used by/ }).count()) await choose(page, "Used by", "Junior High");
  await page.getByRole("dialog").getByRole("button", { name: "Add building" }).click();
  await expect(page.getByText("Annex E2E was added.")).toBeVisible();
  await page.getByRole("region", { name: "Annex E2E" }).getByRole("button", { name: "Add room" }).click();
  await fill(page, "Room number", "301");
  await page.getByRole("dialog").getByRole("button", { name: "Add room" }).click();
  await expect(page.getByText("Room 301 was added.")).toBeVisible();

  await page.goto("/subjects");
  await page.getByRole("button", { name: "Add subject" }).first().click();
  // Name only, checked while typing; the Senior High details are the Admin's.
  await fill(page, "Subject Name", "Robotics E2E");
  // Every subject has a code (Nov 25, 2026); no track here (tracks are for sections).
  await fill(page, "Code", "ROBO-E2E");
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Track/ })).toHaveCount(0);
  if (await page.getByRole("dialog").getByRole("button", { name: /^Department/ }).count()) await choose(page, "Department", "Junior High");
  // Name only: no grade and no minutes (beneficiary review, Nov 21, 2026).
  await expect(page.getByRole("dialog").getByRole("spinbutton", { name: /^Minutes per week/ })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Add subject" }).click();
  await expect(page.getByText("Robotics E2E was added.")).toBeVisible();

  await page.goto("/teachers");
  await page.getByRole("button", { name: "Add teacher" }).first().click();
  await fill(page, "First Name", "Rosa");
  await fill(page, "Last Name", "Bautista");
  await choose(page, "Department of", "Junior High");
  await choose(page, "Department(?! of)", "Mathematics");
  await choose(page, "Designation", "Teacher I");
  await page.getByRole("dialog").getByRole("button", { name: "Add teacher" }).click();
  await expect(page.getByText("Rosa Bautista was added.")).toBeVisible();
  await page.getByRole("link", { name: /Bautista/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /Bautista/ })).toBeVisible();
  await expect(page.getByText("Teacher I · Mathematics")).toBeVisible();

  // The adviser is required (Nov 21, 2026).
  await page.goto("/sections");
  await page.getByRole("button", { name: "Add section" }).first().click();
  await fill(page, "Section Name", "Diligence E2E");
  await choose(page, "Grade level", "Grade 8");
  await page.getByRole("dialog").getByRole("button", { name: "Add section" }).click();
  await expect(page.getByText("Adviser is required")).toBeVisible();
  // Grade 8 is in the PM Session (Nov 30, 2026): said at once.
  await expect(page.getByText("Grade 8 sections are in the PM Session.")).toBeVisible();
  await choose(page, "Adviser", "Bautista");
  // No room on the section form (Nov 30, 2026); Grade 8 is a PM Session grade.
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Home room/ })).toHaveCount(0);
  // The PM Session, which has no class hours yet.
  await page.getByRole("dialog", { name: "Add a section" }).getByRole("button", { name: /^Session/ }).click();
  await page.getByRole("option", { name: "PM Session", exact: true }).click();
  await page.getByRole("dialog", { name: "Add a section" }).getByRole("button", { name: "Add section" }).click();
  await expect(page.getByText("Diligence E2E was added.")).toBeVisible();

  // Class hours are set in step 2 of the Schedule Plotter (Nov 29, 2026: the Class Hours page was
  // removed): a preset makes the periods and one BREAK, with a preview (Nov 26, 2026).
  await page.goto("/plotter");
  await page.getByRole("button", { name: "Add schedule: Grade 8 – Diligence E2E" }).click();
  const hours = page.getByRole("region", { name: "Class hours" });
  await expect(hours).toContainText("Junior High · PM Session has no periods yet");
  await hours.getByRole("button", { name: "Use a preset" }).click();
  await expect(page.getByRole("dialog").getByRole("spinbutton", { name: /^Minutes between periods/ })).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("spinbutton", { name: /^Lunch minutes/ })).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("list", { name: "Preview of the day" })).toBeVisible();
  await expect(page.getByRole("dialog").getByText(/^\d+ minutes of classes, inside the PM Session/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Make the rows" }).click();
  await expect(page.getByText(/^Monday – Friday now has \d+ periods and a BREAK/)).toBeVisible();
});

test("a new sign-up is activated by the Admin", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.context().clearCookies();
  await page.goto("/signup");
  await page.getByLabel("First Name").fill("Liza");
  await page.getByLabel("Last Name").fill("Ramos");
  await page.getByLabel("Email", { exact: true }).fill("liza.ramos@deped.gov.ph");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Please read and accept the Terms and Conditions.")).toBeVisible();
  await page.getByLabel(/accept the Terms and Conditions/).check();
  await page.getByLabel(/Data Privacy Notice/).check();
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Account created" })).toBeVisible();

  await signIn(page, "admin@deped.gov.ph");
  await page.goto("/users");
  await expect(page.getByRole("region", { name: "Sign-ups waiting" })).toContainText("Liza Ramos");
  await page.getByRole("region", { name: "Sign-ups waiting" }).getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Activate selected as Teacher" }).click();
  await expect(page.getByRole("region", { name: "Sign-ups waiting" })).toHaveCount(0);
});

test("signing out says so, also from the phone menu", async ({ page }) => {
  for (const [width, height, fromMenu] of [[1366, 768, false], [390, 844, true]]) {
    await page.setViewportSize({ width: Number(width), height: Number(height) });
    await signIn(page, "admin@deped.gov.ph");
    if (fromMenu) await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out" }).last().click();
    await page.getByRole("button", { name: "Yes, sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("status").filter({ hasText: "Signed out." })).toBeVisible();
  }
});

test("the school years, report settings, guide, rooms and buildings open", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, "admin@deped.gov.ph");
  await page.goto("/school-years");
  await page.getByRole("button", { name: "Start a new school year" }).first().click();
  await expect(page.getByRole("dialog").getByText("1. Dates")).toBeVisible();
  // A school year of one month is refused while the dates are chosen (Nov 25, 2026).
  // Dates are typed as mm/dd/yyyy (Nov 26, 2026); the slashes come by themselves.
  await page.getByRole("dialog").getByRole("textbox", { name: "First day" }).pressSequentially("06132027");
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "First day" })).toHaveValue("06/13/2027");
  await page.getByRole("dialog").getByRole("textbox", { name: "Last day" }).fill("07/13/2027");
  await expect(page.getByRole("dialog").getByText(/^Too short: this school year has 22 school days/)).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Next" })).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Calendar settings" }).first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: /Calendar settings/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await page.goto("/report-settings");
  // The school's details and logo are built in; only the contact details are edited.
  await expect(page.getByText("Built into the system")).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: /^Phone/ }).fill("(046) 894-1463");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("The school's contact details were saved.")).toBeVisible();
  await page.getByRole("tab", { name: "Signatories" }).click();
  await expect(page.getByRole("group", { name: "Junior High Class Program: Conforme" })).toBeVisible();

  // The floor plan from Rooms & Buildings; a room's week from the Schedule (Nov 29, 2026).
  await page.goto("/buildings");
  await page.getByRole("region", { name: "Sample Building" }).getByRole("link", { name: "View floor plan" }).click();
  await expect(page.getByText(/floor/i).first()).toBeVisible();
  await page.goto("/schedule");
  await page.getByRole("tab", { name: "Rooms & Buildings" }).click();
  await page.getByRole("link", { name: /Room 101/ }).first().click();
  await expect(page.getByRole("region", { name: "Monday" })).toBeVisible();
});

const PAGES = [
  ["admin@deped.gov.ph", ["/dashboard", "/buildings", "/plotter", "/subjects", "/sections", "/teachers", "/users", "/school-years", "/report-settings"]],
  ["teacher@deped.gov.ph", ["/dashboard", "/my-schedule", "/my-profile"]],
];

for (const [width, height] of [[360, 640], [844, 390], [1366, 768]]) {
  test(`every page fits ${width}×${height}`, async ({ page }) => {
    // Thirteen pages and two sign-ins: more time than one flow needs.
    test.setTimeout(300_000);
    await page.setViewportSize({ width, height });
    for (const [email, paths] of PAGES) {
      await signIn(page, String(email));
      for (const path of /** @type {string[]} */ (paths)) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator(".skeleton")).toHaveCount(0);
        const problems = await page.evaluate(() => {
          const out = [];
          if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
          for (const element of document.querySelectorAll("button, a")) {
            const box = element.getBoundingClientRect();
            if (box.width <= 1 || box.height <= 1 || element.closest("table")) continue;
            if (box.height < 44 || box.width < 44) out.push(`small ${Math.round(box.width)}x${Math.round(box.height)} ${(element.textContent ?? "").trim().slice(0, 30)}`);
            if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflow === "visible") out.push(`spills: ${(element.textContent ?? "").trim().slice(0, 30)}`);
          }
          return out;
        });
        expect(problems, path).toEqual([]);
        await page.screenshot({ path: `${SHOTS}/page${path.replace(/\W+/g, "-")}-${width}x${height}.png`, fullPage: true });
      }
    }
  });
}
