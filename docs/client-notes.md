# Client notes — ERCIHS Class Scheduling System

Source: client interview recordings (Rhessie, Jeiel). Timestamps are from the recordings.
Last updated: Nov 6, 2026.

## Requested features and how the system handles them

| # | Client request | Decision / design | Priority |
|---|----------------|-------------------|----------|
| 1 | Term-based structure (First, Second, Third term), each with an end date; easy to go back to 2 terms if DepEd reverts (Rhessie 03:03, 16:48–17:04; Jeiel 04:10–04:16) | `school_years.term_count` (2 or 3) and `school_terms` with name, start and end dates. No hard-coded "3". | Must |
| 2 | Copy schedule from one term to the next; same time slots, only subjects are edited (Jeiel 07:21–07:41) | "Copy to next term" creates draft open slots (same day, time, room). Continuing subjects are auto-filled. | Should |
| 3 | View a section's schedule across terms (Term 1, 2, 3) and grade levels (Rhessie 17:48–18:06) | Term selector and grade level filter on every schedule view. | Must |
| 4 | Adviser per section (Rhessie 18:24–18:40) | `sections.adviser_id`; one advisory per teacher per school year. | Must |
| 5 | Approver's name appears automatically on generated schedules, or can be encoded (Rhessie 18:54–19:02) | Auto from the Admin who approved; editable through `report_signatories` (Prepared / Approved / Noted by). | Must |
| 6 | Three generated schedules: class program, teacher program, room schedule; see which sections use each room or building (Rhessie 07:22, 24:39–28:08) | 3 reports in PDF/XLSX, plus a room and building usage summary. | Must |
| 7 | Conflict flagging and reports, e.g. a section's schedule (Rhessie 15:53; Jeiel 07:03, 13:29) | Hard conflicts are blocked. Soft issues are flagged in the plotter and listed in the Conflict and Validation Report. | Must |
| 8 | Teacher profile with educational qualification; maybe include non-teaching personnel (to verify) (Rhessie 08:00, 11:11–11:35) | `teacher_qualifications`; `personnel_type` = teaching / non_teaching. | Must (qualification), verify (non-teaching) |
| 9 | AM/PM shift for teachers and sections; Homeroom Guidance limited to 1 hour; break times can be set (Rhessie 19:24–20:04) | `shift` on teachers and sections; Homeroom `minutes_per_week = 60` with a flag if exceeded; `time_slots` with `is_break`. | Must |
| 10 | Sectioning: Admin encodes sections first (they change yearly), then they can be selected, including the track (Academic, TechPro, …) (Rhessie 16:12–16:29) | Admin-only section management per school year; `tracks` table. | Must |
| 11 | Strengthened SHS: fewer electives in Grade 12; subjects per term, not per semester (Rhessie 02:22–03:03) | `subjects.term_no`, `track_id`, `subject_type` (core/elective). | Must |
| 12 | Roles: one scheduler for SHS; JHS per grade level according to Rhessie 20:39 (matches client update: one GLC for JHS, one Master Teacher for SHS) | `user_grade_levels` scope supports both one GLC for all JHS and one GLC per grade. **Confirm which.** | Must |
| 13 | System must keep up every school year and stay flexible, e.g. ready if DepEd goes back to 2 terms; maybe a button for this | "Start New School Year" wizard with term presets (3 Terms / 2 Semesters / 4 Quarters / Custom); subjects per school year; copy setup from the previous year | Must |
| 14 | Fully responsive: phone portrait and landscape | Mobile-first layouts; card lists on phones; plotter uses day tabs + bottom sheet in portrait, grid in landscape | Must |
| 15 | Names on the schedule form (signatories) must be inputtable; sample JHS Class Program shows Prepared by (Head Teacher III), Conforme (Class Adviser), Recommending Approval (School Principal II), Approved by (PSDS Cluster IV) | `report_signatories` per term, document type and level; Conforme auto-filled from the section adviser; header/footer from `school_profile` and `report_settings` | Must |
| 16 | Schedule format should be enhanced and look better in the system | Enhanced interactive on-screen view; printed PDF/XLSX keeps the official structure but cleaner (auto totals, signature grid, document control footer). Mon–Thu and Friday bell schedules handled by `day_patterns` | Must |

## Team decisions on the schedule-creation flow (Nov 9, 2026)

Based on a reference prototype the team reviewed (removed from the repo on Nov 17, 2026).

- **Four steps** on the Chairperson / Master Teacher dashboard: Subjects & Sections → Teachers →
  Load Distribution → Plot, each with its progress, plus **Import previous data**.
- **Import previous data** copies only the teacher loading of the user's grade levels, from any
  earlier term (also last school year, matched by grade and the names of the section and subject).
  Subjects, activities, bell schedules and sections already belong to the school year; the Admin's
  Start New School Year wizard copies them. Plotted schedules are never imported.
- **Activities** (Flag Ceremony, Catch-up Friday...) are kept apart from subjects: no teacher, room or
  minutes. They can be applied to one section, a grade level or all sections. A class they replace
  goes to **Unplaced** (its teacher loading stays). Recess and lunch stay as breaks of the bell schedule.
- **Teacher program:** shows the activities of the teacher's advisory class and those that every
  section has at the same time. Activities do not count as teaching minutes.
- **Load Distribution:** hours a week from the teacher loading, against a limit per teacher
  (`teachers.max_hours_per_week`, default 30). The subject limit (`max_subjects`) stays as well.
- **Changing the teacher in the plotter** changes the teacher loading of that subject in the section,
  so all its periods follow. A conflict lists up to 5 free teachers.
- **SHS shift:** placing by hand keeps it a flag.
- **Bell schedule presets** of 8, 10, 14 or 16 rows fill an empty bell schedule. Bell schedules stay per
  school year, level and shift.
- **Color coding** on the schedule can be turned off; the choice is kept on the account.
- ~~**Auto-fill**~~: removed on Nov 17, 2026 (see below).

## Team decisions on roles, menus and exports (Nov 10, 2026)

- **Menu:** Main (Dashboard, Schedule, Teacher Loading), Manage (Teachers, Sections, Subjects, Rooms &
  Buildings, and Users & Roles for the Admin), Approvals (Admin), Reports, My Records (GLC/MT with a
  personnel record) and Settings (Admin: School Years, Time Slots, Report Settings).
- **The Admin can plot** any section, and manages subjects too.
- **GLC and Master Teacher manage sections** of their own grade levels (answers open question 9).
- **Teachers get a dashboard:** next class, today's classes, teaching time a week and advisory.
- **Exports:** CSV is added beside PDF and XLSX.
- **Import from a file:** a schedule template (CSV or XLSX) that is filled in, uploaded, previewed and
  imported as drafts.
- **Guest search:** by section or adviser name only. No student names (minors).
- **Landing page:** ERCIHS logo, school details from Report Settings → School profile (Admin edits them).
- **Junior High and Senior High stay apart:** a Chairperson does not see Senior High details, and the
  Master Teacher does not see Junior High details. A room or teacher shared with the other department
  shows only "Junior High section" or "Senior High section". The Admin sees everything.
- **Name:** "ERCIHS Scheduling System" in the browser tab, header, login and landing page. Signing out
  returns to the landing page.
- **Shared teacher directory:** every teacher is listed for the Chairperson and the Master Teacher, since some
  teach in both departments. A teacher who teaches only in the other department is view only; the Admin
  edits that record.
- **New schedule:** the Schedule page has "New schedule" (choose the section, then build on the timetable,
  copy another term or import a file) and "Add section".
- **Import from the school's own class program workbook** (the "G11/G12 _CP" sheets, sections side by side,
  four lines per class): uploaded as it is in Import from a file, read into one row per class, and checked
  in the same review. Teachers match by first initial and last name ("J. DELA CRUZ"), subjects ignore case
  and dots, rooms match "C 401" or "401". Times without AM or PM from 1:00 to 5:59 are read as PM.
- **Set up from the file, then use it or not:** when a file names sections, subjects, teachers or rooms the
  system does not have, the review lists them. "Set these up from the file" creates them (sections of the
  user's grade levels only; a Monday – Friday bell schedule from the file's periods only when the department
  has none; subjects with the minutes a week in the file; teachers with their name only, to be completed in
  Teachers; "C 401" goes to "Building C"). Nothing is saved until "Use this schedule"; "Don't use it" leaves
  everything as it was. Used classes are drafts, edited in the plotter, then submitted.
- **The Chairperson and Master Teacher make the schedules, so every step is theirs:** they also set up the
  bell schedules (Time Slots) of their own department, Junior High or Senior High. The Admin follows the same
  four steps on the dashboard and can still plot, approve, reject and reopen.
- **Plotter:** until a section has a bell schedule and teacher loading, a "Before you can plot" checklist shows
  what is missing, with a button to each place.
- **Rooms & Buildings:** each room and building has Edit and Delete.
- **Lists:** Sections and Teachers have View, Edit and Delete on each row. A Master Teacher's filters offer
  Senior High grades only, and a Chairperson's Junior High grades only.

## Team decisions on the layout and building schedules by hand (Nov 11, 2026)

- **Layout:** the Schedule, classroom, section, Section Directory, Teachers Directory and teacher pages follow the
  team's layout: breadcrumbs, gray tabs for buildings and terms (the terms come from the school year), day by day
  cards with "+" to add, and Edit and Delete in side sheets. The plotter's timetable, drag and drop,
  flags and Submit stay, one tab away ("Daily schedule" or "Timetable" on the section page).
- **Typed times:** when building a schedule by hand, a class or a break is given its Start and End time. A time
  that matches a period uses it. A new time becomes a period (or break) of the department's bell schedule, so the
  conflict rules and the Class Program work the same way. With no bell schedule yet, the first typed
  time starts one (Monday – Friday). A time that overlaps another period or a break is refused and says which.
  Breaks belong to the bell schedule, so the other sections on it get them too.
- **Rooms:** "+ Add Section" on a room card makes that room the section's home or usual room. Each building has a
  view of all its rooms and the sections that use them, which prints as that building's room usage.
- **Teachers shared by both departments:** a Junior High teacher can be given a Senior High class (and the other
  way around); from then on both the Chairperson and the Master Teacher can edit that teacher and schedule them.
- **Sign-up:** the Terms and Conditions (including the Data Privacy Act) must be accepted; the time is kept.
- **Fresh start for the import:** `php artisan app:clear-school-data` empties sections, teachers, subjects, rooms,
  bell schedules, loading, schedules and the audit log, and keeps accounts, school years, settings and the short
  form lists. Laravel's unused queue tables (jobs, job_batches, failed_jobs) were removed.

## Team decisions on importing (Nov 12, 2026)

- **Any Excel file name:** Import reads every sheet of an .xlsx or .xls workbook and finds the schedules by their
  TIME column and day headings: the SHS class program, the JHS class program per section ("Monday – Thursday" and
  "Friday" blocks), and the Teachers Program (the section in each cell, under "NAME OF TEACHER" and "SUBJECT").
  The grade comes from the sheet, a "GRADE 9" heading or the file name. Short subject names (AP, VE, ESP, HGP,
  TLE) match the full names. The CSV and XLSX template buttons were removed from the import sheet.
- **PDF:** not read yet (a PDF keeps no table columns, so times, subjects and teachers mix up). The import says to
  save the schedule as an Excel workbook. To be looked at after the evaluation.

## Team decisions on accounts, forms and rooms (Nov 12, 2026)

- **One teaching load for everyone:** every teacher's maximum is 5 subjects (`SCHOOL_MAX_SUBJECTS`, default 5).
  The teacher form shows it instead of asking for it.
- **Subject Type:** only the Master Teacher (SHS) sees it. GLCs (JHS) do not.
- **Emails through the school's Gmail:** Gmail SMTP on a computer or paid hosting, the Gmail API on Render's free
  plan (it blocks SMTP). The reset email shows the school's name and logo, one button and how long the link lasts.
- **Admin reset password:** when the email does not arrive, the Admin gives a temporary password from the Users
  page. The person must choose a new one at the next sign-in.
- **Backup:** `php artisan app:backup` saves the whole database as one file.
- **Class Program PDF:** follows the official JHS form: "Republic of the Philippines" and "Department of
  Education" in Old English style, region and division, one Teacher column, totals with "Inclusive of HGP",
  reference notes, 2×2 signatures, and footer logos (each logo is set to the top or the footer in Report Settings).
- **Adviser Summary:** a new report (Reports → Advisers, and "Adviser summary" on the Sections page). One table per
  grade, two grades side by side: #, Section, Room Assignment, Adviser, Co-Adviser. PDF, XLSX and CSV.
- **Room in charge:** each room can name who looks after it. The building view shows the rooms floor by floor
  (the floor comes from the room number: 101 is the 1st floor), with a list view as well.

## Team decisions on guidance and accounts (Nov 13, 2026)

- **Subject minutes from an import:** a new subject takes the minutes most sections have in the file (for example
  220), not the largest. One section with an extra row no longer makes every teacher look overloaded.
- **Overload help:** each overload in Load Distribution says how to fix it (give a subject to another teacher, or
  raise the limit) with a link to the teacher's form.
- **Sign-ups:** the Admin still verifies accounts, since any DepEd employee has a @deped.gov.ph email. To keep it
  fast: "Activate selected as Teacher" for many at once, a banner on the Admin dashboard, and a sign-up whose name
  matches exactly one teaching personnel record becomes an active Teacher right away (read-only). Turn this off
  with `SCHOOL_AUTO_ACTIVATE_TEACHERS=false`. Chairpersons, Master Teachers and Admins are always set by the Admin.
- **Setup steps on the dashboard:** Rooms & Buildings → Bell schedule → Subjects & Sections → Teachers → Load
  Distribution → Plot, each with a check mark and a link.
- **After an import:** next steps (set home rooms, check subjects and teachers, check loads) and the rows left out
  as a CSV file to fix.
- **Flags say how to fix them**, for example "Science needs 40 more minutes a week".
- **"How to make a schedule"** guide for the Admin, Chairperson and Master Teacher, from the dashboard: every step
  from the school year to the printed forms, who does it and where. It can be printed.
- **Later (after the evaluation):** a shorter menu with a "Setup" group, so the layout does not change during testing.
- **Time Slots delete:** a period with classes can be deleted after a warning that names how many classes go with it
  (drafts only; their subjects can be placed again). Blocked while a section in it is pending or approved.
- **Continue with Google** on Sign in and Sign up, for @deped.gov.ph Google accounts only (Laravel Socialite). It
  proves the person owns the DepEd email. Email and password still work. Hidden until the Google client is set up.
- **Limits for a school Wi-Fi** (everyone shares one internet address): public schedule pages 300 a minute per
  address; sign-up, forgot and reset password 30 a minute per address and 5 per email; change password 10 a minute per
  account; sign-in stays 5 a minute per email and address, and 20 every 15 minutes per account.
- **Junior High and Senior High kept apart:** buildings (and their rooms) and activities belong to Junior High,
  Senior High or both (Shared / School-wide). A Chairperson sees and changes Junior High ones, a Master Teacher Senior
  High ones; both see and use the shared ones, which only the Admin changes. A section is offered only rooms of its
  department and shared ones. Room conflicts are still checked across the school, naming the other department only.
  Teachers stay shared. Existing buildings and activities were sorted by who uses them.
- **Database:** Neon for now; the steps to move to Supabase are ready in `docs/deployment.md` (Nov 15, 2026), with a
  daily keep-alive ping (`.github/workflows/keep-alive.yml`) so a free Supabase project is never paused. Earlier note: Supabase was considered: it would need no code change, but its free plan pauses a
  project after 7 days without use, and Render needs its Session pooler (IPv4).

## Team decisions on sign-in, privacy and layout (Nov 16, 2026)

- **Sign-in code:** after the password, a 6-digit code is sent to the DepEd email (valid 10 minutes, 5 tries, a new
  code once a minute). "Remember this device for 30 days" skips it on that browser. "Continue with Google" needs no
  code. It turns on by itself once real emails are sent (`SCHOOL_LOGIN_CODE=auto`), so no one is locked out before
  Gmail is set up; `true` or `false` forces it.
- **Data Privacy Notice (RA 10173):** its own notice and checkbox at sign-up and at the first sign-in, apart from the
  Terms and Conditions (`users.privacy_accepted_at`). Existing accounts are asked once.
- **Notifications** drop down from the bell at the top, on phones and computers.
- **Sign out** is at the bottom of the menu (sidebar and phone drawer), no longer in the header.
- **Start New School Year:** the dates start empty, each date is shown as dd/mm/yyyy with its weekday, and Next waits
  until both are set. The date fields use the device's calendar.
- **Teacher record on Users** (was "Personnel record"): links an account to its teacher record so My Schedule and My
  Profile work. Hidden for an Admin who has none; explains when no record is free.
- **Deploys** come from `main`: branch, pull request, merge, then Manual Deploy.

## Team decisions (Nov 17, 2026)

- **Auto-fill is removed**, with its code, API routes and the `auto_fill_runs` table (migration
  `2026_11_17_100000_drop_auto_fill`). Classes it placed before stay as drafts. Schedules are made by hand,
  by import from a file, or by copying another term.
- **One place to start a schedule:** "Import from a file" and "Copy another term's schedule" are only in
  **New schedule**, not on the Schedule page toolbar. The Copy choice uses the school year's word (Term,
  Semester or Quarter).
- **Times are 12-hour everywhere**, on screen and in inputs (7:00 AM, 1:30 PM), never 13:30. Any time from
  12:00 AM to 11:59 PM can be entered.
- **Placing a class offers only fitting periods:** free periods (teacher, room and section all free) whose
  length is not more than the subject's minutes per week still unplaced.
- **Front-end stack change approved by the team:** HTML + Tailwind CSS + vanilla JavaScript (Vite), with the
  same Laravel API and PostgreSQL. The React front end stays live until the new one passes the parity checklist.
- **Design audit approved** (all Must fix items): 14 px text on phones, a shorter menu that follows the setup
  steps (Main, Setup 1–6, Admin), the schedule first on phones, one view switch (Day cards or Weekly grid), icons
  with text, one main button color, one "Add / Edit class" dialog, searchable dropdowns, toasts and 12-hour time
  pickers. They are built into the new front end (`frontend-v2/`), module by module.
- **Free periods** (`GET /terms/{term}/sections/{section}/free-periods`, read only): the free days of each period
  for the section, a teacher and a room, with the reason for each busy day. The class dialog offers only these.
- **Dashboard bell schedule step:** counts only departments that have sections, like the Admin's setup checklist
  (it said "Not set up yet" for Senior High with no SHS sections).
- **Clean-up:** unused files removed (Neon CLI config at the root, unused components, the Nov 6 analysis, the
  reference prototype and the Laravel example tests).

## Team decision (Nov 18, 2026)

- **Exports are PDF and CSV; imports are XLSX and PDF.** Every report, the Class Program and My Schedule
  download as PDF (the official form) or CSV (the data). The XLSX download routes and the Excel formula
  totals were removed. The import template is the only XLSX, since it is filled in and uploaded back.
  Imports take an Excel workbook (.xlsx) or a PDF; .xls and CSV files are no longer accepted.
- **PDF import is not read yet:** a PDF is accepted by the file chooser, but the system asks for the Excel
  workbook instead, because reading tables out of a PDF needs a new library (see the suggestion in the
  progress report of Nov 18).
- **One web app:** the React app was removed and `frontend-v2/` was renamed `frontend/`. The React code
  stays in the Git history (commit `51a4cca`).
- **Clean-up:** columns no code used were dropped (`users.phone_number`, `grade_levels.period_minutes`,
  `departments.faculty_room_id`; migration `2026_11_18_100000_drop_unused_columns`), and so was the import
  template download, which no screen offered. "Tracks" on the Subjects page and "Edit lists" on the Teachers
  page add and delete tracks, departments, designations and tasks (a name still in use stays).
- **Look of the public and sign-in pages:**
  - Home page: the school's name, core values and seal, three short cards, and "Contact us" from the
    school profile, with a red footer. The small label on top reads "Department of Education" and the
    division from the school profile (now part of the public school details).
  - Sign in: the form on the left, the system's name and a picture on the right. "Sign in to your
    account", the "Forgot your password?" link beside the Password label, and an eye button to show or
    hide the password (also on Sign up and Reset password). "View as Guest" and "No account yet? Sign up".
  - The account page is named **Sign up** (not "Create account"); its button says "Sign up".
  - Guest view: a red welcome with the search, then "Browse all sections", which lists every section by
    grade, with buttons for the department and grade level.
- **Header:** a round picture with the user's initials (Carlos Tomas: "CT"), the name, and the role as a
  red badge: Admin, GLC, MT or Teacher.
- **Notifications:** at the top center of the screen, saying "Success", "Failed" or "Notice", and shown
  above an open dialog too.

## Team decisions (Nov 19, 2026)

- **Time blocks only:** a class is placed by choosing one of the periods of the bell schedule. "Type another
  time" was removed with its endpoint (`POST .../periods`, `PeriodService`). New times are added on the Time
  Slots page. Every period shows as a block: **Available**, **Selected**, or **Full / Too long** (disabled,
  with the reason, e.g. "Teacher Sample 1 is teaching Grade 7 – Sample B"). The blocks are checked again every
  30 seconds and when the window comes back, and right after a save that someone else beat.
- **Problems show while working, not only on Save:** every form checks each field as it is filled in (required
  fields and each field's own rule). On Time Slots, a period or break that overlaps another row says so while
  the time is being chosen.
- **Time block templates:** the Time Slots preset has "Minutes between periods" (a passing time) next to the
  minutes per period, so 1-hour or 1.5-hour blocks with a gap can be made without code.
- **Lists:** names of tracks, departments, designations and tasks must read like a name (at least one vowel
  unless a short form in capitals like SSG, no symbols, no key held down) and must not repeat in other letters;
  checked while typing and again in the API (`App\Rules\ReadableName`). Done does not close while a typed name
  was not added.
- **Empty results say why:** a filtered list with nothing in it names the search and the filters that are on,
  with "Clear search and filters". The focus outline is teal, so it is never mistaken for an error.
- **Subject name** is a searchable list of the names already used, and a new name can be typed ("Use").
- **Role badge with the department:** "GLC · JHS" or "MT · SHS" under the user's name. A Chairperson still sees
  every teacher, since teachers move between Junior and Senior High.

## Team decisions (Nov 21, 2026), after the beneficiary's review (docs/paper/Update_Info for changes.pdf)

The beneficiary said the process was hard to follow, there were too many features, and data integrity matters
most. These replace the earlier Nov 21 notes (master-data import and Setup Guide, both removed the same day).

- **No Excel import at all:** "Why import if the system is for making schedules?" The schedule import and the
  master-data import were removed. Records are typed on their pages. Exports stay PDF and CSV.
- **One process, one order** on the Setup menu and the Dashboard (teacher, then subject, then section, as the
  beneficiary explained): 1 Teachers, 2 Subjects, 3 Sections, 4 Rooms & Buildings, 5 Teacher Loading, then Make the
  schedule. The Admin also sees the school year and accounts before, and Report Settings before printing. The Setup
  Guide page, the Dashboard's separate "School setup" checklist and the "How to make a schedule" page were removed.
- **Teachers:** the department is required (quick-add from the plotter stays name-only and is marked "No department
  yet"); `employee_id` is kept; "Most hours a week" and "Name on printed forms" are gone (printed names are first
  name + middle initial + last name); a teacher carries at most 5 subjects a term, and a 6th is refused with
  "Full load" (copies of teacher loading leave such subjects without a teacher and say so).
- **Time slots are not a separate setup:** the start and end are chosen in the class form while plotting. A typed
  time becomes a period of the section's bell schedule (a day with none gets one); the end must be after the start
  and it must not overlap a period or a break. Time Slots is now the optional "Class Hours" page.
- **Subjects are names only:** no grade level and no typed minutes per week (code, type, and the Senior High term and
  track stay). "Add a subject" in Teacher Loading joins subject, section and teacher in one form. Minutes are
  counted from the schedule; the only rule left is Homeroom Guidance at most 60 minutes a week. Subjects made before
  keep their grade and stay listed for it. Nothing was deleted from the database.
- **Still to confirm with the beneficiary:** mid-shift (e.g. 10:00–3:00) as a shift of its own; the school ID,
  tagline and address on the school profile form; a minimum length for a term (about 2 months).

## Team decisions (Nov 21, 2026, afternoon), from the team's review of every screen

- **Problems show while working:** every form says what is wrong under the field as soon as it is filled in, and
  Next or Save waits until it is fixed (school year dates and terms, subject, building, room and section names, the
  school's contact details, signatories).
- **Start New School Year:** the name is made from the first day (2026 → 2026-2027, never typed); a school year is
  one year at most and must not overlap another; each term lies inside it, one after another, at least 2 months.
  The "Copy" step was removed: subjects, class hours and signatories of the latest year are copied (section names
  are not). Three steps: Dates, Terms, Review.
- **Teachers:** teaching personnel only. **Limitation: non-teaching personnel are not part of the system**; its only
  focus is class scheduling, done by teaching personnel and approved by a higher position. No employee ID (the
  record's own id is enough) and no education. Department and designation are required and are added, renamed and
  deleted right in their dropdowns (DepEd designations Teacher I to Head Teacher VI are built in).
- **Subjects & Class Hours** are one setup step with two tabs. A subject is a name (checked for repeats while
  typing), edited or deleted from its row. The Senior High details (term, track, type) and the Tracks list are the
  Admin's only; a Chairperson or Master Teacher just lists names. Minutes stay counted from the schedule.
- **Activities** are chosen, or typed to add, in the class form while plotting (no separate list on Subjects).
- **School profile:** the school's name, school ID (301179), region, division, address and logo are built into the
  system; the Admin only keeps the phone, email and Facebook page up to date. No logo or photo upload.
- **Signatories:** the same 2×2 block on every form: Prepared by, Conforme (the section's adviser, filled in by the
  system), Recommending Approval, Approved by; the Admin types each name and position (required).
- **Buildings:** "Used by" (Junior High, Senior High or Both) replaces "Department", required, with a note on why.
- **No Excel import:** teachers stay from year to year, and the new school year copies subjects, class hours and
  signatories, so only sections are encoded each year.
- **Still to provide:** the DepEd logo (for the top of the forms), if the school wants it beside the ERCIHS logo.

## Team decisions (Nov 21, 2026, evening)

- **Sections:** the adviser and the room are required, and a Senior High section's track and strand too; only
  the co-adviser and the class size are optional. A missing room can be added from the room dropdown
  ("+ Add room", with its building).
- **One order, each step needing only the ones before it:** 1 Teachers, 2 Subjects & Class Hours, 3 Rooms &
  Buildings, 4 Sections, 5 Teacher Loading, then Make the schedule. Rooms moved before Sections, since a section
  needs its room; the beneficiary's "teacher, then subject, then section" stays. Same order on the Setup menu,
  the Dashboard steps and each page's "Step N".
- **Period times are fixed on Class Hours only** (not in the plotter): a bell schedule is shared by every
  section of that shift, its checks show before Save, and a period that already has classes keeps its time.
- **A clearer plotter, from the MATATAG time allotment:**
  - Each Junior High subject shows its weekly target as a guide, built in (`config/curriculum.php`), not typed and
    not a flag: "3 of 5 days · 135 of 225 mins · 2 more days". It is complete on all its days, so a 40-minute
    Friday period still counts. The 8 learning areas take 5 days (225 mins), NMP 4 days (120 mins) and Homeroom
    Guidance 1 day at 60 mins (45 in the MATATAG table; 60 until open question 5 is answered). Senior High has no
    targets yet.
  - The first subject not complete is marked **Next**, with a "Place next" button. When it is complete, the
    plotter goes on to the following one, and an empty period opens with it chosen. Typing a time is a small
    "Other time…" link.
  - A strip shows each day's minutes placed out of its bell schedule, grouped as Monday – Thursday and Friday.
  - A teacher teaching more than 6 hours on a day is flagged in amber (RA 4670, `school.teacher_day_minutes`).
    The free teachers offered on a conflict show their real hours a week, and those this class would take past 6
    hours come last, marked.
  - Later, after the evaluation: Senior High programming options (Option 1/2/3 with asynchronous time), class
    size limits, and different term structures for Junior and Senior High. These wait for the DepEd order itself
    (the source we were given cites "DO 17, s. 2026", which still has to be checked).

## Team decisions (Nov 22, 2026)

- **Junior High shift hours:** the morning shift ends by 12:30 PM; the afternoon shift runs from 12:20 PM to
  6:30 PM (`config('school.shift_hours')`, `App\Support\ShiftHours`). Class Hours rows, presets and times typed
  while plotting must stay inside them, checked while typing and by the API. Senior High has no such limit.
- **Presets:** a recess or lunch with minutes must come after an existing period, said on its own field.
- **Logos:** the DepEd seal in the Report Settings card and at the top of every PDF; the school logo in the PDF
  footer, as on the official form.
- **Deleting a subject or section with teacher loading:** allowed with a confirmation that the loading goes too,
  as long as nothing is on a schedule.

## Team decisions (Nov 22, 2026), from the Master Teacher's Senior High class program

- **Senior High block schedule:** 6:00–8:00 and 8:00–10:00 face-to-face (F2F), Recess 10:00–10:20, 10:20–12:20
  F2F, Lunch 12:20–1:20, and a 90-minute asynchronous session 1:20–2:50 (`config/school.php`, `shs_blocks`).
  "Use the Senior High blocks" fills an empty Senior High bell schedule on Class Hours; `ShsScheduleSeeder`
  adds the blocks and the Grade 11 subjects (General Science, General Mathematics, Life and Career Skills,
  Pag-aaral ng Kasaysayan, Social Science in Theory and Practice, Effective Communication, Mabisang
  Komunikasyon, Homeroom Guidance) without changing or deleting anything.
- **Weekly minutes of a Senior High subject:** 2 F2F blocks of 120 minutes on 2 days plus 90 asynchronous
  minutes (330 a week); Effective Communication and Mabisang Komunikasyon 1 block of 120 plus 45 asynchronous.
  Kept in `config/curriculum.php` (subjects stay names only, Nov 21). A subject with other minutes gets an
  amber flag saying what is missing. This replaces "Senior High has no targets" (Nov 21).
- **Homeroom Guidance:** at most 40 minutes a week in Junior High and 60 in Senior High (was 60 for both).
  Placed in a longer period, it takes only its minutes from the start (HGP in the 6:00 – 8:00 block is
  6:00 – 7:00), like the school's class program, where Monday then totals 390 minutes; the bell schedule does
  not change and the rest of the block stays free (`ScheduleService::endIn`).
- **Preset bell schedule:** "Recess comes" and "Lunch comes" are choices ("After period 3 (ends 9:15 AM)")
  instead of typed numbers. Rows count the breaks too (16 rows with a recess and a lunch = 14 periods), and a
  break comes after period 1 to 13, never after the last period.
- **An advisory counts as 1 load:** loads = subject-sections + 1 for advising a section that school year;
  at most 5 (so an adviser takes 4 subjects). A subject past the limit is refused ("Full load"); Teacher
  Loading shows "X / 5 loads", "+1 load: adviser", the F2F hours and an Overload badge. Advisers only, not
  coordinators. Taken from the section's adviser, so there is no separate "is adviser" field to keep in step.
- **Teachers page:** every teacher is listed for the Admin, Chairpersons and the Master Teacher, each with a
  "Junior High" or "Senior High" badge (their department's level) and "Also teaches …" when they have classes
  in the other level. A Chairperson edits only Junior High teachers and the Master Teacher only Senior High
  ones (the others show "View only", and the API refuses the change); the Admin edits all. A Junior High
  teacher can still be given a Senior High class in Teacher Loading (marked "From Junior High"); the class
  counts in their load, but their record stays with Junior High.
- **School profile (Report Settings):** shown as the printed heading: DepEd seal, "Republic of the
  Philippines", "Department of Education" (the same gothic font as the forms), region, division, school
  name and address.
- **Not done, on purpose:** no `block_type` enum or `teachers.is_adviser` / `max_loads` columns (the existing
  `is_break` / `is_async`, `sections.adviser_id` and `max_subjects` already say it); exclusion constraints
  already prevent double-booking; the front-end has no Blade templates.

## Team decisions (Nov 25, 2026), from the team's screen review (part 1: labels and forms)

- **Wording:** "Add a bell schedule" is now "Add a schedule" (no "bell" on screen); "SY" is written "S.Y.";
  field labels use a capital N (First Name, Middle Name, Last Name, Subject Name, Section Name...).
- **Mid-Shift:** the part-time shift is shown as "Mid-Shift (Senior High)" everywhere (the value stays `PART_TIME`).
- **Subjects:** the code is required; the track is no longer on the subject form. "Tracks (Senior High)" moved
  to the Sections page, since tracks are chosen on sections.
- **Departments:** only the Admin adds or deletes departments (Users & Roles → Edit departments, by level).
  The Teachers form only chooses from that list. The Admin can give a teacher their department in the
  account dialog (saved on the linked teacher record). "Give a temporary password" was removed from the dialog.
- **Step order:** 1 Teachers, 2 Subjects & Class Hours (Class Hours lights step 2 too), 3 Sections,
  4 Rooms & Buildings, 5 Teacher Loading, for the Admin, Chairperson and Master Teacher. A room can be
  added from the section form, so Sections can come first.
- **Schedule page:** no "Add section" any more; sections are made in the setup only.

## Team decisions (Nov 25, 2026), part 2: calendar, sessions and submitting

- **Terms:** each term is 68 to 70 school days (Monday to Friday), an error while the dates are chosen and
  in the API. The wizard fills the terms in one after another. A school year is one year at most and must
  hold its terms (3 terms need at least 204 school days), so a school year of a few weeks or months is
  refused at once. Note: 4 quarters of 68 to 70 school days (272 or more) do not fit in one year, so the
  "4 Quarters" preset always shows an error now (open question 15).
- **Sessions instead of Whole day:** Junior High has an AM Session (6:00 AM – 12:20 PM since Nov 26, 2026) and a PM Session
  (12:20 PM – 6:30 PM); Senior High an AM Session (6:00 AM – 3:00 PM), a PM Session (12:00 PM – 7:30 PM)
  and the Mid-Day Session (no time limit). `config/school.php` `shift_hours`. Sections and schedules have no
  Whole day any more (migration `2026_11_25_100000_sessions_instead_of_whole_day`: Whole-day records became
  AM, or PM when the AM session already had those days); teachers who teach in both sessions are "AM & PM Sessions" (the word "Whole day" is gone everywhere; stored as WHOLE_DAY).
- **Class Hours:** tabs in two lines (Junior High: AM, PM; Senior High: AM, PM, Mid-Day), a list layout,
  Edit beside the name, and only "Use a preset": the days are chosen (they become the name) and the rows
  are made from the first period's start and the last period's end. Using a preset again replaces the
  rows, unless classes are already placed on them. Add row, Copy and "Use the Senior High blocks" were
  removed (the Senior High AM preset starts with the blocks: 120-minute periods, recess, lunch and a
  90-minute asynchronous session).
- **Labels:** "Mid-Day Session" for the Senior High part-time session (was Mid-Shift), and "AM & PM Sessions" for a
  teacher who teaches in both (was Whole day). The stored values (`PART_TIME`, `WHOLE_DAY`) did not change.
- **Submitting:** a schedule with any flag, red or amber, cannot be submitted (no more acknowledging); the
  flags show on the plotter while classes are placed, and the submit dialog lists how to fix each. The
  "Pending with flags" tile was removed from Approvals.

## Team decisions (Nov 25, 2026), part 3: Senior High day and HGP

- **Class Hours:** the Admin first picks Junior High or Senior High (their layouts differ); the Chairperson and
  the Master Teacher see only their own level, in the same layout.
- **Senior High AM and PM preset, like the official class program:** face-to-face blocks from the first start
  to the last end (AM: by **12:20 PM**, `config('school.shs_face_to_face_until')`), a BREAK after the chosen
  block, then a BREAK (60 minutes by default, can be changed) and the **asynchronous session** (90 minutes by
  default) right after, all required, with a live preview and the total (6:00 AM – 2:50 PM = 450 minutes).
  No "minutes between periods". A face-to-face period past 12:20 PM in the AM session is refused in the
  preset, a row edit and a typed time while plotting.
- **Junior High:** only "Recess" became **BREAK**; nothing else changed there.
- **HGP:** stays a subject in Teacher Loading (a section without HGP simply does not get it), at most 40
  minutes (Junior High) or 60 (Senior High). In a longer block it takes its first or last part, chosen in the
  class form: the **second hour** by default in Senior High (7:00 – 8:00 of the 6:00 – 8:00 block, like the
  class program), the first in Junior High. A class now belongs to the period it starts in, so the grid, the
  PDFs and moving a class all follow (`ScheduleService::placeIn`). The Senior High Class Program and the Grade
  Timetable now also print a Homeroom class that takes only part of a block (it was left out before).

## Team decisions (Nov 26, 2026): Class Hours layout, AM session and Senior High HGP

- **Junior High preset:** periods of one length and one required BREAK (no passing time, no lunch row), with
  grouped settings, quick choices and a live preview of the day.
- **Junior High AM Session:** 6:00 AM – 12:20 PM (was 12:30 PM). Nothing starts before 6:00 AM or ends after
  12:20 PM. Senior High AM face-to-face blocks already end by 12:20 PM; the BREAK and the asynchronous session
  stay after them.
- **HGP time (Senior High):** each Senior High schedule on Class Hours has a usual HGP time: a day, a
  face-to-face block and its part (like Monday, 7:00 – 8:00 AM, the second hour of the 6:00 – 8:00 block). The
  plotter starts Homeroom Guidance there; each section may still use another time. The rest of that block stays
  empty on that day.
- **HGP is required in all of Senior High** (every track, Academic and TechPro alike): a Senior High section
  whose schedule has no HGP gets a red flag, so it cannot be submitted until HGP is in Teacher Loading and on
  the schedule.

## Team decisions (Nov 27, 2026): students, section page and the teacher's week

- **Teacher detail:** the teacher's week as one card per day (Monday to Friday), each with its classes in time
  order: time and length, section with its grade, subject and room; a search across the days. No import.
- **Section page** (`/sections/{id}`): No. of students (the count of the students encoded; the typed class size
  was removed), adviser, co-adviser, date registered (sections made earlier show "Not recorded") and View Schedule.
  Below it, the Students: search, Sex filter, Add student and View (details, Edit and Remove).
- **Students:** basic details only, since most are minors (RA 10173): LRN (12 digits, one section a school year),
  name, birthdate (the age is worked out), sex and one contact person (name, relationship, mobile number). The
  Admin, and the Chairperson or Master Teacher of the grade, manage them. A section with students cannot be
  deleted. The Data Privacy Notice now says what is kept about students and who sees it.
- **My Sections (teachers):** the section a teacher advises or co-advises and the sections they teach in the term;
  each opens its students, view only. Guests never see students.

## Team decisions (Nov 29, 2026): Schedule Plotter in three steps

- **Schedule Plotter** (Main menu, `/plotter`): step 1 Assign Section (every section with "Add schedule" or
  "Continue"), step 2 Assign Subject & Time Slots (subjects are placed without teachers; the class hours, BREAK and
  HGP time are set here with a preset), step 3 Assign Teacher (each placed subject gets its teacher; a clash is
  refused). Each Save cannot be pressed while there is something to fix. Classes are saved as drafts as they are
  placed, so nothing is lost; step 3's Save keeps the schedule a draft, and it is submitted from the Schedule.
- **Schedule** (Main menu): only to look at. Sections by Junior High (Grades 7–10) and Senior High (11–12), and
  Rooms & Buildings: Junior High by room and Senior High by building, with the sections that use each one.
- **Setup menu:** no numbering; Teacher Loading and Class Hours were removed. The Teachers list shows each
  teacher's loads (subjects plus an advisory). Subjects is a list with Junior High / Senior High buttons and a
  search; every setup page has a search.
- **No teacher yet:** a section's subject may have no teacher until step 3 (`section_subjects.teacher_id` is
  nullable); its classes are flagged red (`no_teacher`) and cannot be submitted until it has one.

## Team decisions (Nov 30, 2026)

- **Students are not part of the system:** the Students list, the section page and My Sections were removed with
  the `students` table and its data; the Data Privacy Notice says again that no student records are collected.
- **Sections:** no home room on the form (each class takes its room in the plotter); Grades 7 and 9 are in the AM
  Session and Grades 8 and 10 in the PM Session (`config/school.php` `grade_sessions`), said while choosing.
- **HGP times:** a fixed day and time per grade (`homeroom_times`), set with a day and a start and end time in step 2
  of the Schedule Plotter (Add, Edit, Delete; no blocks). Defaults: Grades 7 and 9 Friday 11:40 AM – 12:20 PM, Grade
  11 Monday 7:00 – 8:00 AM.
- **Subjects:** the filter is "Filter" (no "Any time"; Clear filter shows all), the form says Department and the
  term word, has no Type, and has a Mode of learning (face to face, asynchronous, both). The terms listed are the
  school year's own: a school year made with one term shows only that one (add terms in Calendar settings).
- **Rooms & Buildings:** All / Junior High / Senior High buttons. Search boxes keep their focus while typing.

## Team decisions (Dec 1, 2026)

- **Schedule Plotter:** step 3 cannot be opened while step 2 has something to fix (its link is off, and opening it
  goes back to step 2 saying what to fix).
- **HGP:** not added on the Subjects page (refused there and in "Add subjects"); when step 2 opens, HGP is placed by
  itself at the grade's fixed HGP time (`POST /terms/{term}/sections/{section}/homeroom`), its teacher chosen in step 3.
- **School year and terms:** the terms split the school year evenly, the first starting on its first day and the
  last ending on its last day; they have 180 to 220 class days in all (RA 7797), counted inside the terms, so a
  Christmas break between terms is not counted. A term has no length of its own (68 to 70 removed). "One year at
  most" no longer names an end date.
- **Senior High block flags** say what to do: how many blocks to place or remove, where to tap, and the asynchronous
  session.

## Team decisions (Dec 2, 2026): the Schedule Plotter redone

- **Step 1, Assign Section:** a tab per building and a card per classroom with its sections; "+ Section" opens the
  room, where the sections made on the Sections page are ticked ("Add Section (N)"). That room is the room of every
  class of the section.
- **Step 2, the week by day:** a card per day (Monday to Friday) listing its classes (time, subject, room, teacher)
  and BREAKs. "Add Schedule" (a dialog in the middle) types one class on one day: Session (start, end, subject,
  teacher), Break Time (label, start, end; BREAK on the timetable) and, in Senior High, Asynchronous (start, end,
  subject, teacher; no room). The class hours other sections of the session use that day can be tapped to fill the
  times (the periods are shared by the session). Conflicts are said in the dialog; no timetable and no preset here.
  Going on asks "Is the schedule complete?", and is only possible with no errors.
- **Step 3, Timetable:** the week made from step 2, then Submit for approval after "Are you sure?".
- **HGP:** a subject again (added on the Subjects page, placed in step 2); the HGP times per grade were removed.
- **Schedule:** to look at the schedules by section (unchanged from Nov 29).
- **Later the same day:** Add Schedule checks the time while it is chosen (end after start, inside the session, a time the
  section already uses on a chosen day, cutting into a class hour or BREAK) and Submit stays off until it is fixed.
  Junior High (Chairperson and Admin) can add to **Monday – Thursday** at once or to the day only; Friday is added on
  its own, with its own class hours (a new Junior High bell schedule is made as "Monday – Thursday" and "Friday"). The
  Subjects page Priority box reads "placed first, like PE and Homeroom Guidance (HGP)", and priority subjects come first
  in the Add Schedule subject list.
  The class hours already entered are kept in one closed drop-down ("Class hours already entered"), to use or not;
  "Reset class hours" clears the chosen start and end times.
  An older Junior High "Monday – Friday" bell schedule is split by the migration `2026_12_02_110000_split_junior_high_friday`:
  Friday keeps only its BREAKs and the class hours its classes use, so a Friday time is only refused when Friday itself
  already has it.
- **Dec 2, 2026, evening:** class times are free. A time is refused only when the section already has a class or
  a BREAK at that time that day; other sections of the session may keep overlapping class hours (migration
  `2026_12_02_120000_class_hours_may_overlap` drops the overlap rule on `time_slots`; clashes stay blocked on
  `schedule_entries`). A free class hour that overlaps another one is left out of the timetable and the Class Program.
  The same full name cannot be added twice on the Teachers page. Drop-down searches show names that start with the
  typed letters first, and only the name when it is typed in full. Search boxes redraw after typing stops.
- **Senior High weekly blocks follow the official class program (Dec 2, 2026):** Effective Communication and Mabisang
  Komunikasyon share one asynchronous class (one class of either counts for both, `async_group` in
  `config/curriculum.php`); Social Science in Theory and Practice has 4 face-to-face blocks and no asynchronous class.
  The flags now say how to fix in step 2 (Add Schedule, Session or Asynchronous; Delete beside the class).
- **Day strip (Dec 2, 2026):** Junior High and Senior High show the minutes and hours of classes placed each day (like
  "390 mins · 6.5 hours"), with no "of 510 mins": class times are free, so a day has no one total; the flags and the MATATAG
  targets say when a subject is complete.
- **Later on Dec 2, 2026:**
  - Drop-down lists open upward when the form would cut them off (the Term list of Add a subject shows every term
    of the school year: Whole year, then each term the Admin set).
  - The Senior High Class Program cuts its rows where a class starts or ends (6:00 – 7:00, 7:00 – 8:00, 8:00 – 10:00);
    a longer class spans its rows, so HGP at 7:00 – 8:00 sits inside the 6:00 – 8:00 block. Each bell schedule is cut
    by its own days only.
  - The Schedule Plotter shows "Set up first" (1 Teachers, 2 Subjects, 3 Sections, 4 Rooms & Buildings) until each has
    records.
  - Step 2 has Edit beside each class and BREAK (the same form, filled in; a BREAK is shared by the session).
  - Error messages say exactly what is wrong (which time, which field, and "Did you mean 12:20 PM?").
  - The guest Class Program download names the teacher and the room (building – room) of each class, and the
    adviser names are no longer in italics. Signatures stay off the guest copy; the guest page itself still names
    only the adviser and co-adviser (replaces part of the Nov 7, 2026 decision).
- **Printed Class Programs, as on the school's forms (Dec 2, 2026):**
  - Senior High: each row its own TIME and NO. OF MINUTES with a line between (6:00 - 7:00 and 7:00 - 8:00), so HGP
    lines up with its own time while a 6:00 - 8:00 class spans both rows; no "Asynchronous" under the teachers (the ASYNCHRONOUS SESSION banner says it);
    "Total minutes/ hours per day" as "450 minutes / 7.5 hours" (classes only, breaks not counted), with the
    NO. OF MINUTES column added up; a last row with the face-to-face hours, the asynchronous hours and the DepEd orders.
  - Junior High: the totals box with the bell schedules one per line in the top right cell and the DepEd orders under
    them; the 2 × 2 signatures with each label right before its name, space between the two sides, positions not in italics.
  - The page number ("1 of 1") sits inside the Page box of the footer.
  - Rooms & Buildings: the Room Name help reads "Like Computer Laboratory, Science Laboratory, Culinary Room."
- **Search boxes (Dec 2, 2026):** typing a lot and holding Backspace go on without stopping while the results redraw
  (`replace()` in `lib/dom.js` gives the focus and caret back to the box, even when the new layout already took it).

## Open questions for the client

1. **JHS scheduler (item 12):** One GLC for all of Grades 7–10, or one GLC per grade
   level? (Rhessie 20:39 suggests per grade level; the latest update says one GLC.)
2. **Non-teaching personnel (item 8):** Why are they in the system? Teaching-related
   tasks only, or also a listing? Do they need login accounts?
3. **Item 3:** Does "iba't ibang grade level" mean viewing a section's history over the
   years (e.g. 7-Rizal last year → 8-Rizal this year), or just filtering by grade level?
4. **Signatories (item 5):** Who signs the official forms? Prepared by (GLC / Master
   Teacher)? Approved by (Principal or system Admin)? Noted by?
5. **Homeroom Guidance (item 9):** Is the limit 1 hour **per week** or **per day**?
6. **Periods and breaks:** SHS period length? Exact recess and lunch times per shift?
   Is JHS also split into AM/PM shifts?
7. **Tracks (items 10–11):** Complete list of tracks (and strands, if any) offered at
   ERCIHS? Which electives belong to each track per term?
8. **Teacher shift:** Can a teacher teach in both AM and PM shifts (whole day)?
9. ~~**Sections:** Only the Admin creates sections, or can the GLC / Master Teacher too?~~ Team decision,
   Nov 10, 2026: the GLC and Master Teacher manage the sections of their own grade levels.
10. **Copy term (item 2):** Should the copy also keep the same teachers for subjects that
    continue?
11. **Guest view:** ~~Is it okay for teacher schedules to be public?~~ Team decision, Nov 7, 2026:
    only the adviser and co-adviser are named publicly, so teachers of subjects stay private. Confirm
    with the client. Still open: should schedules appear automatically after approval, or be released
    by the Admin all at once?
12. **Signatories:** Is "Prepared by" always the Head Teacher (not the GLC)? Are the
    signatories the same for SHS, and for the teacher program and room schedule?
13. **Bell schedule:** Are the Mon–Thu and Friday times the same for every JHS grade
    level? What is the SHS bell schedule per shift?
14. **Official forms:** Please provide blank copies (Excel or photo) of the class
    program, teacher program and room schedule formats.
15. **4 Quarters:** With terms of 68 to 70 school days, 4 quarters do not fit in one school year. Should
    quarters use another length, or is the 4 Quarters option no longer needed?

## Team decisions (Dec 3, 2026): the beneficiary's list

Already working, no change: calendar dates can be edited after a term starts; the next school year can be set up
before it begins; no limit on teachers (added once, kept every term and year); loads are per term (a new term
starts at 0); Junior High teachers can be chosen in Senior High; mode of learning; moving to another section
before one is finished; a conflict is the same teacher at the same time on the same day; the same teacher name,
a section name in its grade level, and a room number in its building are each entered once.

- **Subjects:** the code is now an optional **Description** (like "Core 11" or "Effective Communication 11");
  every subject has a **Grade Level**, and a name is entered once per grade level of a school year, whatever its
  term or track (migration `2026_12_03_100000_subjects_description_and_grade`, which lists duplicates and stops
  instead of deleting). "Offered this school year" became **Offered for**: every term, one term, or not offered.
  Priority names Homeroom Guidance, and PE can still be marked when it is offered again.
- **Senior High HGP:** once a week, on any day and time, exactly 60 minutes; a second HGP or another length is
  refused, saying where the first one is. A subject named "HGP" counts as Homeroom.
- **Grade 12 asynchronous session:** in the morning, from 6:00 AM up to 12:00 noon, never past noon
  (`config/school.php` `async_hours`), even for a PM section.
- **Loads are classes:** each subject of a section is 1 (3 UCSP sections + 2 Philosophy = 5); an advisory no longer
  counts (migration `2026_12_03_110000_loads_are_classes`). At most 5; past it, Overload.
- **Strand:** not asked from S.Y. 2027-2028 on (`strands_until` 2026); older records keep theirs.
- **Rooms:** at most 2 sections a room: one AM and one PM section in Junior High, one Grade 11 and one Grade 12
  section in Senior High (`room_sections`). A section in a room no longer shows in other rooms, and moving it
  means taking it out first. **In charge** is chosen from the teachers (two in Senior High and shared buildings,
  one in Junior High); with none chosen, the advisers of the room's sections are its in-charge; a lab can name its
  lab manager (migration `2026_12_03_120000_room_in_charge_teachers`).
- **Setup in order:** Subjects waits for Teachers, Sections for Teachers and Subjects, Rooms & Buildings for
  Sections; the page says which step to do first, and the Schedule Plotter shows "Set up first".
- **Teachers entered once, by whole name (Dec 3, 2026, later):** the same whole name is refused, also when one is
  written with an initial ("J. Baculod" and "Jeiel Baculod") or only one of them has a middle name; a shared first
  name or last name alone is fine. The same check runs on the Teachers page and on "Add new teacher" in the plotter.
- **Sections:** Junior High sections (Grades 7 to 10) show no Track or Strand box; they appear for Senior High only.

## Team decisions (Dec 4, 2026): laboratories

- **Laboratories and special rooms** (Computer Laboratory, Science Laboratory, Culinary Room): a "Laboratory or special
  room" box on the room form (migration `2026_12_04_100000_rooms_laboratories`). A lab is no section's classroom, so
  it is not used in step 1 and the 2-sections-a-room rule does not apply; any section uses it for a class, chosen in
  step 2 (Add Schedule, **Room**: the classroom by default, or a lab). Two classes in the lab at the same time are
  still a room conflict.
- On a room page, sections already in another room stay listed, greyed out: "Already in Room X. Take it out of that
  room first."
- The live check of a Grade 12 asynchronous class uses its 6:00 AM – 12:00 noon hours, not its session's.
- **Grade 12 HGP** is never in the morning: it starts at 12:00 PM or later (`config/school.php` `homeroom_from`);
  Grade 11 HGP may be at any time.
- **Typing while a page loads:** a page no longer takes the focus away from a box the user is already typing in
  when its data arrives (`main.js`), so no keys are lost on a slow connection.
- **Step 2 conflicts (Dec 4, 2026):** the Senior High block count ("2 of 2 face-to-face blocks, no asynchronous
  session") was removed. The conflict now is **the same subject twice on one day** of a section (red, blocks the
  timetable). The bottom of step 2 says how many problems are left with a **View** button: a list of each problem,
  straight to the point, with how to fix it. Next: Timetable stays off until none is left.
- **Later on Dec 4, 2026:** a subject may be twice on one day only as one face-to-face and one asynchronous class; two
  face-to-face classes of it on a day are the conflict. Every priority subject offered to a section (its grade's, or
  one added to it) must be on its schedule: a red flag until it is placed (Senior High HGP keeps its own flag).
- **Said while it is filled in (Dec 4, 2026):** Add Schedule and Edit check, before Submit: the same subject face to
  face on that day already, the teacher outside their session's hours (now the fixed hours in `config/school.php`, not
  the class hours typed so far), and the same teacher or room in another section at that time
  (`GET /terms/{term}/sections/{section}/check-time`, nothing saved). Submit stays off while one is shown.
