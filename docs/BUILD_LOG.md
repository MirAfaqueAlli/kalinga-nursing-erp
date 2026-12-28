# Nursing College ERP — Build Log

> One short entry for each finished piece of work, newest at the end. Entries up to 25 December 2026 are in [BUILD_LOG_2026-12-05_to_25.md](BUILD_LOG_2026-12-05_to_25.md); a mention of "BUILD_LOG" in the code can mean either file.

## 2026-12-26 — Fees: Day Close, cash in hand, seen in the bank

- Approved by the user, with both suggestions. `/fees/day-close`: figures on top, cash in hand of each person, every day of every person (status, person, dates, Excel). `/fees/day-close/<user>/<day>`: the cash sum, all money, cheques, receipts, the count, earlier counts, a print with letterhead. `/fees/day-close/bank`: cash put in the bank with slip numbers. `/fees/day-close/check`: a tick on each UPI, bank, card or cheque payment seen in the bank.
- **A payment belongs to the day it was typed**, not to the date on its receipt (`bookDay` in `lib/day-close.ts`), so nothing can enter a day already counted. Collect Fees "Today" and the cancel rule of Receipts use the same day.
- **Running cash book**: from the last count on, plus cash taken, less given back, less put in the bank. A day closed late is counted with all the cash there is now; what came later is taken off.
- **Rules**: the oldest open day first; an empty day can't be closed; a difference needs a reason; own day only. New right `fees.dayclose.reopen` (Principal, Super Admin): open the last closed day again with a reason, never one's own; close or enter a deposit for somebody away. The first count, its difference and reason stay in `cash_day_count`.
- **The race is gone**: `isDayClosedTx` locks the person and reads the close past the snapshot; payments and refunds both use it.
- Deposits: never more than was in hand on that day or is there now, one slip number once per person; taken back with a reason until a count includes them.
- Bell: "Your cash to count" from the next morning on; the Principal hears of a difference; the person hears when somebody else closed or opened their day.
- Migration 79: `cash_day_count`, `cash_deposit`, `payment_bank_check`, the right above. Safe to run twice. Before it the pages open and fees can be taken; saving says that 79 is missing.
- Code: `lib/day-close.ts`, `lib/day-close-rules.ts` (tested), `lib/day-close-tabs.ts`, `components/fees/{cash-steps,cash-day-paper}.tsx`. Removed: `day-close-form.tsx`. `verify-day-close` rewritten.
- Checks: 1142 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a private copy with 78 and 79. On the copy: payments against closing in 22 rounds (none slipped in), two deposits at once, all refusals, cancelled receipts before and after closing, admin, Principal, Accountant, Exam Cell, teacher, student, phone, print to PDF, Excel, before and after 79. Not tested: a real printer.
- Not covered: cash handed from one person to another (only to the bank); a receipt cancelled after its day was closed does not change the cash in hand.

## 2026-12-26 — Fees: Reports, money received and fees of the year

The user agreed ("yes build it like this, with the cash part"). Two tabs, both with Excel (audited) and an A4 print with letterhead and the signatures of the Accountant and the Principal. Seen with `fees.report.view` or `fees.billing.view`.

- **Money received** (`/fees/reports`), this month by default; one click for today, this month, last month, this academic year; own dates, course and year. Received, given back, returned or cancelled (left out when nothing), remains. Tables: by cash/UPI/cheque, by fee with the caution deposits apart, by course and year, day by day (by month above 62 days; a month opens its days, a day its receipts). Left out: money moved between two years, and receipts cancelled on the day they were made. "Remains" is the same sum as on the Overview.
- **Cash with the staff**, from Day Close: taken, given back, put in the bank, short or extra in the period, and what each person holds today. Not shown with a course or year chosen. Day Close goes by the day a payment was typed, the other tables by the day it was paid.
- **Fees of the year** (`/fees/reports/year`): one academic year, each batch with students, total, paid, left, overdue; a batch opens its students.
- Dates that are no dates, turned round or still to come no longer crash the page.
- Migration 80: `payment_head`, which fees a payment paid for, saved with the payment (`lib/payment-heads.ts`, called in `recordFeePayment`, `payTx` and `voidReceipt`). A charge with its own last date gets what was paid for it; the rest is shared over what is still unpaid. Money given back comes first off fees paid above their price (so a returned deposit comes off Caution Deposit), deposits last otherwise. A cancelled receipt undoes its own split exactly. Older payments are filled once from their bill as it is now. Before 80 everything works, the split is worked out from the bill of today and a line on the page says so.
- Code: `lib/fee-report-rules.ts` (the split), `lib/money-report-rules.ts`, `lib/fee-reports.ts`, `components/fees/report-paper.tsx`. Removed: `getAccountantReportsData`, `fee-reports-client.tsx`, `fee-reports-extra.tsx` (the late students list is in Dues).
- Checks: 1159 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a fresh private copy with 80. On the copy, before and after 80: an old month after a new charge (unchanged), a deposit given back, a returned cheque, a cancelled receipt, money moved to another year, 14 random payments with refunds and charges (every split adds up, none below zero, all tables equal the Overview); admin, Principal and Accountant open it, Exam Cell, teacher and student get 403; phone, print, Excel.
- Not covered: a caution deposit that is used up to pay the rest of the bill stays counted under Caution Deposit. A real printer was not tried.

## 2026-12-26 — Fees: Fee Setup, one page with three tabs

The user agreed ("now u can continue with the fee setup page"). Replaces `/fees/structures`, `/fees/heads`, `/fees/plans`, `/fees/rules`. No database change needed.

- **Fees** (`/fees/setup`): one academic year, every course and year of study with the total of a day and a hostel student, "Not set" where there is none, and how many students have the bill (and how many are on older amounts). A year opens one form with all fee types (`/fees/setup/fee`), live totals and the instalments with dates. A fee must leave something to pay for day and hostel students. `/fees/setup/copy` sets all fees of the next year in one go, from the ones of the year before.
- **A change is a new fee**: the old `fee_structure` row is switched off, never edited. With bills given already the form asks: only new students, or everybody (shows old and new total, students, and how many paid more already). Who stays on the old fee keeps all its amounts, also when the hostel tick changes. "Everybody" rebuilds each bill, dates kept. A form opened before somebody else's change is refused.
- **Fee types** (`/fees/setup/types`): who pays it (fixed once on a bill), given back or not. In use (a fee, or named in Settings for exams, library, discipline, training) can't be switched off; a new name is carried into those settings.
- **Payment rules** (`/fees/setup/rules`): the ways to pay, the one new students get (setting `fees.default_plan`, before: always four instalments), the last dates with an example, one late fine rule.
- **Last dates** never pass the end of the academic year (`computeInstallmentDueDates`): the months between instalments get fewer, then an even spread. Counted from the start of the year, a student who comes later gets the same number of days. Dates on bills given before stay as they are.
- **Late fine**: only a rule somebody entered counts (`late_fee_rule.created_by` not null, `getLateFineRule`); the one from the setup script is never charged. Days before the rule was entered are not fined. Added once every morning before the reminders (`runMorningFines` in `lib/daily-jobs.ts`).
- The Principal gets a bell message for a fee set, changed, copied or taken away, who pays a type changed, and the late fine rule.
- A fee without amounts counts as not set everywhere (`isFeeSet` in `lib/fee-set.ts`: Overview, Give Fees, admission, academic years, setup checklist), and is never given.
- Removed: fees by category, fine rules per fee type, the calculator, the "run late fees now" button, `fees/actions.ts`, four old client files, `duplicateFeeStructureToYear`, `feeFor`.
- Code: `lib/fee-set.ts`, `lib/fee-setup-rules.ts`, `lib/fee-setup.ts`, `fees/setup/actions.ts`, `components/fees/setup/`.
- Checks: 1173 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a fresh private copy (c10 and late-fees changed for the new functions). On the copy: every fault of the analysis, two people saving at once, 62 bills changed at once, every bill equal to its instalments, copying twice; admin and Accountant edit, Principal only looks, Exam Cell and teacher get 403; phone.
- Not covered: "All set" on Academic Years still means one year of study per course has a fee.

## 2026-12-26 — Feedback: Overview and Forms

The user agreed to the plan with its three choices (only Teachers, Subjects and College; results after closing; teachers see only stars). Needs migration 81; works before it, but then the counts of a closed form still follow later changes of teachers and students.

- **Overview** (`/feedback`): forms open now with how many answered, what closes soon, the latest results. **Forms** (`/feedback/forms`): the list with filters, "New form" in a window: ready questions, an older form's questions, or none; all students or one batch (the choice of a year of study is gone).
- **One form** (`/feedback/forms/[id]`): Questions (add, change, move, remove, preview; drafts only), `/answered` (students per batch, Remind once a day by bell, names only on a form that keeps names), `/results` (a row per teacher or subject, one opened below with `?of=`, print, Excel).
- Draft → published → closed (by hand or after the last day). A draft can be deleted (`status` "deleted", the row stays). A published form can be taken back while nobody has answered. After the last day the closing date can still be moved; a form closed by hand stays closed. Publishing is refused when nobody could answer, and says how many students have no login. Two forms of a year can't have the same name.
- **Nobody can be recognised**: a teacher or subject with fewer than 3 answers (setting) shows only its count, and is left out of every average and of the Excel file. Results don't exist before the form closes. Answers of a form without names get a random number and the opening day instead of a running number and the time, so the database can't match them with who answered. On a form with names, the name stands beside a written answer, for the Principal, Vice-Principal and admin.
- **Who was asked** (`feedback_asked`, migration 81): kept on publishing, every morning while open (`keepOpenForms` in `lib/daily-jobs.ts`) and on closing by hand. Students of a year stay asked after they are promoted or pass out.
- A teacher's page (`/feedback/about-me`) shows stars only, for forms about them and the subjects they teach. The students' pages have the new look; the answer form keeps what was filled when something is missing.
- Removed: hostel and ward forms, `components/feedback/feedback-ui.tsx`, `/feedback/[id]`. `ReportPaper` has an optional `signs`.
- Code: `lib/feedback-rules.ts`, `lib/feedback.ts`, `feedback/actions.ts`, `components/feedback/`.
- Checks: 1178 tests, tsc, eslint, build. On a private copy with 60 students, before and after 81: every fault of the analysis, publishing and answering at the same time, promotion and a changed teacher after closing, print and Excel; admin and Principal manage, teacher and Accountant get 403 on forms, student on a phone.
- Not covered: the HOD role still has the feedback view rights (nobody has that role).

## 2026-12-26 — Grievances: Overview, All Grievances, one case

- **Database:** `82_grievance_cases.sql` (adds only, safe to run twice): `grievance_case` (dates, who it is about, who typed a letter in and who it came from) and `grievance_file` (photos); rows for old grievances; right `grievance.case.enter` (Principal, Vice-Principal, Office Staff, super roles). Before 82 `grievancesReady()` is false and the pages show one line.
- **Rules:** `src/lib/grievance-rules.ts` (tests beside it). `caseAccess` decides none / read / handle / manage / own; `visibleTo` in `src/lib/grievances.ts` is the same rule in SQL, so **change both together**. A person a case is about gets nothing; about the Principal: only super roles and the handler they pick.
- **Hidden name:** shown as "Name hidden" everywhere, no email, no name in audit or outbox, photos are written again without the phone's data, days without times.
- **Flow:** open → in progress → resolved or rejected; the writer can accept or open again; resolved ones close after 7 days in the daily jobs. Case row is locked while saving, a double click saves once.
- **Setting:** `grievances.answer_days`, empty = no limit, nothing is late. Optional numbers are saved as "" (`optional` in `settings-registry.ts`).
- **Shared:** `shrinkPhoto` moved to `src/lib/shrink-photo.ts`, used by the attendance sheet scan as well. `grievance-ui.tsx` stays only for Discipline and Training.
- **Checked** on a private copy (as Principal, Vice-Principal, admin, teacher, office, student; computer and phone width; print, Excel): about 70 checks. 1192 unit tests, type check and lint pass. Not run on live.

## 2026-12-26 — New application: State and District as drop-downs
- User's request. On the Addresses step State now comes before District and both are drop-downs. District stays closed ("Choose the state first") until a state is chosen; changing the state empties the district. Values from an older draft that aren't in the list stay selectable.
- `src/lib/india-districts.ts`: 36 states and union territories, 792 districts, from igod.gov.in on 26/12/2026 (790 there, plus Mahe and Yanam), compared with Wikipedia. Usual English spelling kept (Cuttack, not Kataka). 13 renamed districts show the old name in brackets; the new name is saved. New districts are added there by hand.
- No migration: state and district are still saved as text.
- Checks: tsc, eslint, npm test 1196/1196, build; the real form component in a headless browser (choose, change state, second address, old draft, phone width). Not checked: saving an application, whose code didn't change.
- The same day, on the user's yes, also in Add address on an application and in Add / Edit address on a student's record: `components/students/state-district-fields.tsx` (`StateDistrictFields`). React resets a form after its action, so the fields put the saved values back themselves; otherwise the next save would empty them. A value that isn't in the list ("Ctc") stays until somebody picks another.
- Checked with real saves on a private copy: edit twice in a row, change the state, add on a student and on an application. eslint clean, npm test 1187/1187, and tsc had no errors in these files right after the change. After the Discipline rewrite was back in one piece: npm test 1204/1204, tsc and eslint without errors, and the full build passes (run in a clone, because another chat's test server was using this folder's `.next`).

## 2026-12-26 — Discipline: one case from the report to the decision

- **Database:** `83_discipline_cases.sql` (safe to run twice): `discipline_case`, `discipline_update`, `discipline_file`; old actions and open referrals become cases; right `discipline.case.report` (Principal, Vice-Principal, HOD, Faculty, Clinical Instructor, Office Staff, Exam Cell, Librarian). It takes the right to punish from the Vice-Principal and HOD roles and removes `discipline.action.issue.department`. Before 83 `disciplineReady()` is false and the pages show one line.
- **Flow:** reported → asked → answered → decided → closed (read by the student, or "Letter given"); or no punishment, cancelled, taken back by the reporter while new. A warning can be given at once; a fine, suspension, exam ban or expulsion only after the student explained or let the day go by (`needsExplanation`, `wasHeard`). The office can type in the answer of a student without a login.
- **Who sees what** (`caseView`): the desk everything; the reporter the own report and what came of it, not the student's answer; the student only the text written for them, never the report or who wrote it. Nobody handles a case about themselves.
- **`disciplinary_action` stays the punishment** (issued / acknowledged / withdrawn), because certificates read it. `discipline_case.action_id` points to it. Change both through `lib/discipline.ts` only.
- **What a punishment does** comes from the extras of the dropdown list (fine, suspension, exam_ban, removal), read by `lib/discipline-effects.ts`. Suspended: attendance starts the student as absent, the teacher can change it. Exam ban: `followExamBan` holds the hall tickets of exams in those days and frees them on cancelling; a begun exam keeps its ticket; no override while banned; an override given before is gone after a ban. Expelled: a to-do for whoever may edit students, nothing by itself.
- **Cancelling** (`takeFineOffTx` in `lib/billing.ts`): the fine and its late fine come off; money paid on it goes to the open instalments, what is too much is asked for in Refunds and somebody else approves.
- Reports, All Cases with filters, print, Excel, one letter with the letterhead (asking or decision, three signatures). An email to the parent only when ticked. "Report" is on the student page and, with the figures filled in, on a student's low attendance.
- **Shared:** `lib/photo-files.ts` (also Grievances), `components/grievances/fields.tsx`. A green notice inside `r.screen` was squeezed (Grievances list too): fixed in `receipt.module.css`.
- Removed: `lib/discipline-referral*.ts`, `/discipline/new`, `/discipline/referrals`, `DISCIPLINE_DEPARTMENT`.
- Checks: 1204 unit tests, type check, lint, production build. On a private copy, before and after 83 (run twice): about 60 checks of the rules and the money, and the pages as Principal, admin, teacher, office and student, computer and phone width, letter, register, Excel. Not run on live.
- Open: how suspension days count in the attendance percentage (question D1 for the college).

## 2026-12-26 — The Principal's login

First of the role-by-role pass. Every page was opened as the Principal; the user agreed to the four corrections and to hiding what the Principal doesn't need.

- **Database:** `84_principal_rights.sql` (safe to run twice) takes six rights from the Principal role: `core.user.view`, `core.role.view`, `core.master.view`, `core.setting.view`, `core.template.view`, `core.outbox.view`. `ROLE_PERMISSIONS` has the same. Until it is run the Principal still sees those pages, view only.
- **Logins:** making one while adding staff, or on a staff record, needs `core.user.add` (admin only), checked in the action too. Others add the person without a login.
- **Staff attendance:** nobody marks their own row (`isOwnMark`, `staff-attendance-rules.ts`), refused in the action as well; the admin login may mark anyone. "To mark today" leaves the own row out.
- **Dashboard and bell:** new to-do "Results ready to publish" (`countResultsToPublish`, every paper locked) for who publishes; "Students with overdue fees" only for who collects or reminds; recent activity without sign-ins, for everybody; shortcuts marked `desk` are not offered to who signs off as Principal, those marked `lead` only to them.
- **Menu:** Collect Fees only for who collects. My Classes and About My Teaching only for who teaches, My Invigilation also with an exam duty (`getSelfLinks`: `teaches`, `duties`); the pages themselves still open.
- My Leave tells the Principal that the admin decides.
- Checks: 1206 unit tests, tsc, eslint, build; on a private copy as Principal, teacher and admin: menus, the six pages refused, own attendance and a login forced into the form refused, staff added without a login, others marked. Not checked: publishing results and approvals with real data.

## 2026-12-27 — The teacher's login (Faculty and Clinical Instructor)

Second of the role-by-role pass. Every page was opened as a teacher with and without a batch; the user agreed to the corrections ("yes build it like this, with your two suggestions": both see the guardian's phone, the coordinator keeps Promotions without the fee amounts).

- **Database:** `85_teacher_students.sql` (safe to run twice): new right `student.profile.taught` for Faculty and Clinical Instructor, instead of `student.profile.view`, `student.docbook.view`, `student.batch.view`, `core.institution.view`, `clinical.health.view` and `clinical.health.record`. Until it is run, teachers see every student as before. Recording vaccinations stays with the Principal, Vice-Principal, Office Staff and admin.
- **Rule:** `lib/student-access-rules.ts` (tests beside it) and `lib/student-access.ts`. `levelInBatch`: "full" for the batch somebody coordinates, "card" for a batch they teach (subject or weekly class), nothing for the rest. `isTeacherView` = has the new right and not `student.profile.view`; a login with a second role that sees every student is not a teacher's view. **A new page or file about students must ask `getStudentAccess` / `getStudentLevel`**, not only the right.
- **Student Directory, one student, download, docbooks:** follow the level. The card (`components/students/student-card.tsx`): photo, name, roll no., batch, phone, guardian and phone, Attendance, Hours. Another batch's student is refused like one who doesn't exist. Download and docbooks only for the own batch.
- **Files:** `findFileLinks` takes the reader. Photos with the card, papers and health only with the full record. The paper of a student's leave opens only for who has the request in their queue; before, every teacher could open all of them.
- **Exams** (`mayOpenExam`): list, exam, hall tickets, invigilation, prints, the dashboard and the calendar's links only for own batches.
- **Dashboard:** "My classes today" with Mark attendance, and the to-do "Your classes without attendance" (also in the bell). No figures of the whole college.
- **Menu:** Admissions and Core & Access are gone for teachers. Leave Queue, Promotions, Docbooks and Sections (`/admissions/batches`, own batch only) with a batch to coordinate (`getSelfLinks`: `coordinates`). Academics shows what a batch misses only for the own batch.
- **Promotions:** without a right to see fees the list says "Ask the Accountant"; amounts don't leave the server (`withoutFees`).
- **My Leave and My Profile** in the new look, for all staff. A refused request keeps what was typed. Leave balances and attendance are no longer repeated on My Profile.
- Small: "Open" instead of "Edit" in the Curriculum for who can't change it; file boxes in sky windows.
- Checks: 1217 unit tests, tsc, eslint, build. On a private copy with sample exams, leave, papers and classes: about 230 checks of who opens what as teacher, coordinator, instructor, Principal, office, Accountant, Exam Cell, admin and student; real saves on My Leave, My Profile and Sections; phone width. Not checked: applying a promotion as a coordinator, a real substitute's day on the new dashboard.
- Open: Clinical Training is unchanged apart from the vaccination list, it waits for its rebuild.

## 2026-12-27 — The office's login (Office Staff)

Third of the role-by-role pass. Every page was opened as Office Staff; the user agreed to the corrections with the three suggestions (status and hostel changes stay with the office, with a reason and a message; the office keeps timetable, substitutes and holidays, but the Principal and the admin choose the teachers; notices stay as they are).

- **Database:** `86_office_rights.sql` (safe to run twice): Office Staff gets `staff.profile.view` (names and contacts) and leaves Core, `exams.result.view`, `academics.offering.add/edit`, lesson plans, study materials, hours and training. New table `certificate_printed`. Until it is run the office keeps its old rights and the certificate line is missing.
- **Status** (`changeStudentStatus`): its own button and window with a reason, no longer in Edit details. Audit `student.status`; the Principal gets a bell message.
- **Hostel** (`changeHostel`): with a reason. The Principal and who sets fees (`fees.structure.edit`, the Accountant) hear about it with the bill before and after (`lib/student-changes.ts`). The office sees no amounts.
- **Timetable:** a teacher new to a subject is put on it only by who may choose teachers (`choosesTeachers`: `academics.offering.edit`, or a coordinator for the own batch). The office is offered only the subject's own teachers; a class that keeps its teacher can be moved; a copied class without a teacher of its subject stays without one. So the Principal chooses the teachers before the office makes a timetable.
- **Dashboard** (`isOfficeDesk`): no class, exam or duty figures. New to-dos, also in the bell: "Days of staff attendance to mark" (this month, `listDaysToMark`) and "Certificates to print" (issued, until the office opens the PDF).
- **Menu:** Feedback only for students, who teaches and who runs forms. "Structure" on the dashboard only for who may open it.
- My Profile and its messages say who checks a degree: the Principal, not "the office".
- Checks: 1220 unit tests, tsc, eslint, build; on a private copy with 86 run twice: 101 checks of who opens what for ten logins, and real saves: status there and back, hostel there and back with the bill, details, certificate list, classes with chosen, missing and forced teachers, the week editor; phone width. Not checked: copying a timetable as the office, a real printer.
- Open: Clinical Training waits for its rebuild; the Librarian still has Core & Access and Admissions in the menu (next roles).

## 2026-12-27 — The Accountant's login

Fourth of the role-by-role pass. Every page was opened as the Accountant; the user agreed to the corrections with the two suggestions (fines and charges may still be taken off, but the Principal is told; a short card of each student).

- **Database:** `87_accountant_rights.sql` (safe to run twice): new right `student.profile.contact` for the Accountant, instead of `student.profile.view`, `student.application.view`, `student.batch.view`, `core.institution.view` and `training.program.view`. Until it is run the Accountant still sees whole records.
- **Student access:** level "contact" in `lib/student-access-rules.ts`: every student's photo, name, roll no., batch, hostel, phone, email, parents, all guardians, address, and a Fees button (`StudentCard`, `withFamily`). No papers, health, religion, category, docbook or download; files are refused too, only the photo opens.
- **Something comes off a bill** (`tellTakenOff` in `lib/student-changes.ts`): the late fine at the counter (`recordFeePayment` now returns `waivedFineAmount`) and an extra charge. The Principal, or the admin when no Principal has a login, gets amount, student, reason and who did it. This holds for everybody who may do it, also the Exam Cell at the counter if it gets that right.
- **Dashboard and bell** for who gives the fees: "Years of study without a fee" and "Students with no bill" (`countFeesToSet`), the same figures as on the Fees page.
- **Menu:** Exams & Results only with exam work or an exam duty, for all staff (`duties` in `getSelfLinks`).
- **Fixed:** "Open the profile" on a student's Dues page led to a page that doesn't exist, for everybody.
- Checks: 1222 unit tests, tsc, eslint, build; on a private copy with 87 run twice: 124 checks of who opens what, and real saves: a payment with the fine removed, one without, a charge added and removed, the messages; phone width. Not checked: a real printer.
- Open: the Librarian and the Exam Cell still see whole student records and Core (next roles).

## 2026-12-27 — The Exam Cell's login

Fifth of the role-by-role pass. Every page was opened as the Exam Cell; the user agreed to the corrections with the three suggestions (the Principal publishes results; re-evaluation and held tickets stay with the Exam Cell, the Principal is told; no cash for the Exam Cell).

- **Database:** `88_exam_cell_rights.sql` (safe to run twice, after 87): the Exam Cell loses `exams.result.publish`, `exams.mark.enter` (it enters marks through `exams.mark.manage`), `student.profile.view`, `student.batch.view`, Core, hours, lesson plans and the clinical log books, and gets `student.profile.contact` and `staff.profile.view`. Until it is run it can still publish.
- **Results:** publish, withdraw and hold need `exams.result.publish` (Principal, admin). Reminders, marksheets and a supplementary exam also go with `exams.exam.manage`. The exam office reads "The Principal can publish the results now", and hears when they are out or taken back (`tellExamOffice`).
- **The Principal is told** about marks changed after re-evaluation (old and new) and about held hall tickets given anyway (who, why held, the reason; `tellTicketsGiven`).
- **Cash** (`mayHandleCash`, `listPayModesFor` in `lib/counter.ts`): taken and given back only by who gives the bills (`fees.billing.assign`: Accountant, admin). It works from the code, without the migration. Refused on the server too.
- **Student card:** with `exams.exam.manage` it also has registration no., date of birth and category.
- **Dashboard** (`isExamDesk`): "Exams not published yet" and "Papers without marks" (`countExamWork`); no attendance figures.
- **For everybody:** My Papers only for who teaches; the Batches table in Academics (what is missing) only for who can put it right.
- Checks: 1224 unit tests, tsc, eslint, build; on a private copy with 88 run twice: 136 checks of who opens what, and real saves: results published and taken back by the Principal, marks changed after re-evaluation, a held ticket given, a UPI payment, cash forced at the counter and for a refund (both refused); phone width. Not checked: making marksheets and a supplementary exam as the Exam Cell.

## 2026-12-27 — The student's login

Sixth of the role-by-role pass. Every page was opened as a student, on a phone; the user agreed to the corrections with the two suggestions (leave until the day before; changes are sent and the office accepts them).

- **Database:** `89_student_login.sql` (safe to run twice, after 88): new table `student_contact_request`; Student loses `core.institution.view`. Until it is run, My Profile has no Change buttons and everything else works.
- **New phone, email or address** (`students/contact-actions.ts`, `lib/contact-changes.ts`, rules in `lib/contact-change-rules.ts`): one waiting request for each thing, can be taken back. Accepting changes the record, and the login email with `syncLoginEmail`; an email another login uses is refused.
- **To Check** (`/students/to-check`, right `student.profile.edit`): those requests and every document not checked yet. "Not good" needs a reason; the document is switched off with "Not accepted: …" in its remarks, and the student is asked for it again. The student hears both answers in the bell. To-dos for the office and the admin on the dashboard and in the bell (`countToCheck`).
- **Leave:** `ownStudentLeaveCancelError`, checked on the server. `askStudentLeave` keeps the window open with what was typed.
- **Dashboard** for students in its own file (`dashboard/student-dashboard.tsx`, data from `loadStudentHome`): attendance, next exam or last result, fees with date, what waits, today's classes, shortcuts. On a phone 1168 px instead of 4788.
- **My Attendance** and `/attendance/my/subject`: the parts of the staff page (`loadMyAttendance`, `myClassRows`), with what was taught, without who changed a mark and without classes nobody marked. With too few classes it says so.
- **My Profile:** short facts, how to reach me, my documents (To upload, Being checked, Checked). Previous studies and health are in the docbook. `/students/my-profile/check` is only the welcome page after the first password.
- **Menu:** `clinical` and `training` in `getSelfLinks`.
- **My Hours** says nothing about classes not marked yet.
- Checks: 1234 unit tests, tsc, eslint, build; on a private copy before and after 89 (run twice): who opens what for 13 logins, other students' pages refused, and real saves as student, office and coordinator; phone width.
- Open: My Library and the clinical log book keep the old look until those sections are rebuilt.

## 2026-12-27 — Database updates by one command

The user asked for updates that run by themselves on a server instead of one file at a time.

- **`npm run db:migrate`** (`database/migrate.mjs`, rules and tests in `migrate-rules.mjs` / `migrate-rules.test.ts`; plain Node, no build needed): runs the missing numbered files in order and keeps them in the new table `schema_migration`. `--status` only looks. `prestart` runs it before `npm start`: if an update fails, the ERP doesn't start.
- **Login:** `MIGRATE_DATABASE_URL` (a login that may change tables, `create_users.example.sql`), else the MySQL root password is asked for. When nothing is missing the ERP's own login is enough.
- **Backup first** with mysqldump into `BACKUP_DIR` (default `~/erp-backups`, outside every git folder), checked for its last line and the number of tables. Without mysqldump nothing runs. A second try within an hour keeps the first copy. Old copies are not deleted.
- **A database from before this command:** once `--baseline=89`. It is refused when tables or columns of those files are missing; files that only change rights can't be checked.
- Two servers starting together: the second waits. A file edited after it ran gives a warning.
- The files run in the database named in the address; their `USE nursing_erp` is left out.
- **`90_catch_up.sql`:** `department.head_user_id`, `previous_education.board_name`, `admission_application.submitted_via`, `applicant_login_code` and an index were on live without a file, so 13 pages crashed on a new install. Changes nothing on live.
- **Seed:** no password in the code any more; the first login needs `SEED_ADMIN_PASSWORD` of 10 characters. It also couldn't sign in to a new MySQL (caching_sha2), fixed.
- Removed `run_all.sql`; `migrate.sh` only calls the new command.
- Checks: 1240 unit tests, tsc, eslint. On throwaway databases: new install (same 3229 columns, indexes and links as live, 156 pages without a crash), a copy of live, half-updated, broken update, two at once, wrong and right root password, backup restored with all 175 tables identical. Not run on live, not tried on Linux or in Docker. In Docker the image needs the MySQL client, and a database on another host needs TLS or `?allowPublicKeyRetrieval=true`.

## 2026-12-27 — Next.js 16.3.2 to 16.5.3

16.3.2 had known security holes, one of them critical. Only `next` and `eslint-config-next` were raised (exact versions); React and everything else stay. No code or setting had to change.

- `npm audit --omit=dev`: 0. What is left is in `drizzle-kit` (esbuild), a tool for development only.
- **Tried on a private copy first:** 3604 page views (17 test logins, 212 addresses) gave the same as 16.3.2, except the counts explained by the copy itself; no crash. Real saves in a browser: sign in and out, new password, photo, document, attendance, an exam with marks, a fee payment with its receipt and PDF, Excel. 15 pages at phone width. Speed the same, memory a little less.
- **In this folder:** 1240 unit tests, tsc, eslint, build. The ERP itself was not started here, because that writes to the live database.
- Right after the update tsc showed 3 errors from old generated files in `.next`; they were gone after `npm run build`.
- `next dev` now adds a block about upgrade reminders to `AGENTS.md`; leave it. When a new security hole is known, a build started by an AI tool stops once with that reminder and works on the second try. Builds by a person or a server are not stopped, and `next start` doesn't check.
- The guides moved inside `node_modules/next/dist/docs/`: now `app/guides`, `app/api-reference`, `app/getting-started`.

## 2026-12-27 — Login block, failed emails, college logo

Three corrections before the ERP goes on a server. No migration.

- **Login block** (`lib/auth/rate-limit.ts`): counted per login, never per address, because a whole college shares the address of its Wi-Fi (20 wrong passwords blocked everybody). Per 15 minutes: 5 wrong tries for one login from one address, 20 from all addresses together. Username and email count as one login. A try counts when it starts, so many at the same moment don't slip through; the right password takes them back. A name nobody has takes as long to answer as a real one. "Forgot password": 3 per person, 60 per address (was 15).
- The counts are in the memory of the ERP: a restart empties them, and two servers would count separately.
- **For the server setup:** the address comes from `x-forwarded-for`, so nginx must write it itself (`proxy_set_header X-Forwarded-For $remote_addr`), and should limit how many requests one address may send to `/login`.
- **Failed emails** (`lib/messaging/retry-rules.ts`, `sendAgain` in `outbox.ts`, run every 10 minutes by `daily-jobs.ts`): tried again 10 minutes, 1, 4, 12 and 30 hours after they were written, then left to a person. The same for emails never sent because the ERP was stopped. Not tried again: a refused address, a password link after 45 minutes, a password email when a newer one exists, anything older than 2 days. When the mail server is off or the daily limit is reached, only one try is used each time. It replaces `sendLeftOverReminders`; no scheduler with `outbox:send` is needed any more.
- The bell and dashboard count only emails the ERP stopped trying. The Outbox says "The ERP tries again by itself" at the others. An unreachable mail server now answers after 15 seconds instead of 2 minutes.
- **College logo** (`lib/logo-files.ts`, `app/uploads/[name]/route.ts`): saved in `UPLOAD_DIR/logo` instead of `public/uploads`, so all files are in one folder, and shown without a restart. Logos in `public/uploads` still work; the backup needs that folder too until the logo is uploaded again.
- Checks: 1268 unit tests, tsc, eslint, build; on a private copy with a pretend mail server (off, daily limit, refused address, three at once), 60 wrong names from one address, and the logo before and after a restart and on a receipt.

## 2026-12-27 — Clean-up of the project

No page changes. Everything removed stays in the git history (last in commit `7fa9f55`).

- **Removed:** `c.md`, `ROADMAP.md`, `docs/SHARED_TABLES.md` (old prompts, plan and table list; `src/db/schema.ts` has the tables), two HTML design samples, `docs/removed` (code of discounts and scholarships), the sample pictures of Next.js, three components and two packages nobody used (`react-hook-form`, `@hookform/resolvers`).
- **Removed the 20 `src/scripts/verify-*.ts`:** 14 of them wrote test data into the database of `.env.local`, which is the live one here, and 13 deleted rows too. Test saves belong on a private copy, see `WALKTHROUGH.md`.
- **Checks on GitHub** (`.github/workflows/checks.yml`): lint, unit tests and build on every push.
- **README** rewritten. This log was split; the long part is closed.
- The photo of the sign-in page is `public/campus.jpg`, a JPEG instead of a PNG of 2.3 MB.
- The home page asked the database during the build, so building failed where none is reachable. `loadLandingData` now waits for a visitor (`connection()`); the build needs no database.
- Checks: 1268 unit tests, tsc, eslint; on a fresh copy of only the project files, the steps of the README with a new MySQL (90 database files, first admin login, start) and the build without a database.

## 2026-12-28 — Academic Years: the steps of a new year

The user's idea ("in the same page, add the steps that are needed after creating it"), built as told. No migration.

- **Card of a year** (`/core/academic-years`): numbered steps with "3 of 8 done": fees, leave rules (copied with one click), holidays, batch for new admissions, move students up, subjects and teachers, timetable, make it the current year. Each says what is missing by course and year, and one button opens the right page on that year. Shown for the current year and those to come, not for a year that is over; the first year has no "move students up".
- **Ticks come from the facts** (`lib/year-steps-rules.ts`, tested; `lib/year-steps.ts`), so a step opens again when something goes missing. Once all are done the list closes into "2027-28 is ready".
- **Stricter than before:** fees for every year of study with a batch or students, and the 1st year of courses that admit; leave rules for the designations of working staff and every year studied; teachers and timetable by the same rules as the Academics overview, also counting subjects the Curriculum still has to hand over.
- **"Not needed"** for leave rules, holidays, new batch, teachers and timetable, not for fees and moving students up (Claude's choice). Kept in the setting `academic_year.not_needed.<year>`, hidden on the Settings page. A new batch put aside also takes away the 1st-year fee of that course.
- "Make current" only warns, with the open steps; it moved into the last step (past years keep it at the top).
- Checks: 1277 unit tests, tsc, eslint, build. On a private copy as admin: year added, leave rules copied, every button, every step completed one after the other (records put in directly, not typed on each page), year made current, a fee taken away again, a forged "not needed" for fees refused; Principal sees and changes it, teacher gets 403; phone width.

## 2026-12-28 — Paper size on the print pages

The user's idea (the college's docbook is bigger than A4), built as told. No migration.

- **Choice beside Print:** A4, Legal, A3 or an own size in mm or inches (each side 90 to 1200 mm). Remembered per kind of document on that computer (`localStorage`, `erp.paper.<kind>`), not per login. Wide documents turn A4, Legal and A3 across; an own size is used exactly as typed.
- **GNM docbook** (`components/docbook/sheets.tsx`): text, tables and photo grow until the fullest docbook just fits, then the rows get taller; one page per student, seen on the screen first. A4 stays as it was. A whole batch gets one size.
- **Everything else** keeps its text size, so more fits on a page. Marksheets, hall tickets and exam papers show the width on the screen; reports, letters, registers and timetables change only in the browser's print window.
- **No choice, on purpose:** attendance paper sheets (the scan needs A4), receipts and refund slips (A5 or roll), certificates.
- **For a new print page:** `<PrintButton doc="…">` with a kind from `lib/paper-rules.ts` (tested). The page keeps its own `@page` rule with A4 and margins; `PaperChoice` only overrides the size. `PrintPaper` and the Curriculum's own print button are gone.
- Checks: 1286 unit tests, tsc, eslint, build. On a private copy: a GNM batch of three printed to PDF on seven sizes (right size, three pages, nothing outside the margins); 11 other kinds on four sizes; choosing, wrong sizes, cancel, reload; phone width. Not opened: a marksheet, a discipline letter, the grievance, feedback and day close papers, a lesson topic (no such records; same button). Not tried: a real printer, Safari, Firefox.
- Open: the user measures the college's docbook page; then add it as "College docbook", first choice for the docbook.

## 2026-12-28 — The public home page is hidden

The user's decision. `/` (`src/app/page.tsx`) goes to the dashboard when logged in, else to the login; a first password still has to be changed first. The home page is kept in `components/landing/landing-page.tsx`, reachable from no address.

## 2026-12-28 — Library step 1: Books

The user said "go for it" to the plan. **Needs migration 91** (`database/91_library_books.sql`); before it the Books pages say so and the other library pages work as before.

- **Pages** (`/library/books`, instead of Catalog and Reading Lists): Books (search, class, subject, "Without copies"), Classes, Accession Register; add a book, one book, change, Upload from Excel. Seeing needs `library.catalog.view` (Principal, Vice-Principal), changing `library.catalog.manage`.
- **The college's numbers** (`lib/library-book-rules.ts`, tested): number in class / class / running number. 59/I/59 with 47 copies ends at 105/I/105, both numbers go up. The next number is suggested once the library has such numbers. Other ways (307/LLB/16, C.103) are accepted as they are. Searching 1419 finds 91/46/1419.
- **Classes** are the old book categories with a number; many are typed at once, one in a line. The college's list of classes is not prefilled.
- **Upload from Excel:** the register's columns, one row can be many copies. First a check, then saving; rows with a mistake are listed and left out, and the same file can be uploaded again without doubling anything. Limits: 5000 rows, 500 copies in a row, 2 MB. The Excel of the register has the same columns, so it can be uploaded too.
- **Copies** have date, source, bill, cost, withdrawal number and date, remarks. Withdrawn copies stay in the register.
- **Subjects** are chosen on the book, or for all books of a class or a search at once. They are kept in `course_reading_list`; required / recommended is not asked or shown any more. Students see them in My Library as "Books for your subjects".
- **Register** prints across the page with the letterhead and paper choice; at most 2000 rows at once on the screen and paper, Excel has all.
- Checks: 1301 unit tests, tsc, eslint, build. On a private copy: before 91, then 91 twice; classes, a book with 47 copies, wrong and double numbers, withdrawal, switch off and on, a small file with five mistakes and one of 4,000 rows, each twice; the Excel of the register uploaded again; subjects for 4,000 books; print to PDF; a copy lent and taken back; Principal reads only, teacher and student get 403; phone width. Not tried: the college's real register, a real printer.
- Next steps: see the entry of step 2.

## 2026-12-28 — Library step 2: Issue & Return

Built as told, with undo and the borrower page. **Migration 92** (`database/92_library_rules.sql`) only changes settings, and only those that are still the old examples: students 3 books, staff 5, no number of days, late fine 0, lost book charge 0; memberships no longer end. The page also works before it, with the old rules.

- **One search** (`/library/circulation`): name, admission no., roll no., employee code or accession number (1419 also finds 91/46/1419). One clear hit opens at once. Somebody without a login is shown but can't borrow.
- **A person** (`?user=`): photo, course, books now; type or scan a number, see the title, give it (Enter twice). Date is today or earlier. Return (date, damaged with an amount), Renew (only when days are set), Lost (the copy's cost is suggested, the librarian confirms or changes it), reservations, earlier books. Staff pay nothing, as set in `library.fine_member_types`.
- **A copy** (`?copy=`): who has it, and Return; then the start page again for the next book.
- **Today** lists what was typed in today, with **Undo**: a wrong gift stays in the table as `cancelled` (in no list or count), a wrong return or loss puts the book back with the person. Not on another day, not when the copy was given out since, not once an amount is on the fees.
- **Rules** window and "Block or limit" need `library.member.manage`. The Members page and the yearly end of a membership are gone.
- **Borrower page** (`/library/circulation/card`): the columns of the paper register with room for the four signatures, empty rows below, letterhead, paper choice.
- **Corrected:** a due date also moves off the college's holidays; somebody blocked or gone can't renew; an overdue book is judged on the day the new one was given; a lost or damaged book no longer writes over the register's remarks. A Librarian may see the photos of students and staff.
- Queries in `lib/library-desk.ts`, writes in `lib/library.ts`, rules in `lib/library-rules.ts` (tested).
- Checks: 1297 unit tests, tsc, eslint, build. On a private copy: the pages before 91 and 92, both twice; every search; limit, own limit, blocked, left the college, same book twice, reference, lost, future and too early dates; late with a fine, damaged, lost with an amount on the fees; every undo and its refusals, the next day; renewing; a reserved book kept, given, undone, cancelled; a holiday as due date; print to PDF; Librarian, Principal, teacher, student; phone width. Not tried: a real scanner, a real printer.
- Next steps: Overview, Overdue & Fines, My Library, reminders; then Stock Check.

## 2026-12-28 — The database update asks for the password visibly

`npm run db:migrate` wiped its own question for the MySQL root password off the screen, so it looked finished while it waited, and stopping it said nothing. Now the question stays, and stopping says "Stopped, nothing was changed." Tried on a private copy of the live data: stopped, wrong password, right password (90, 91 and 92 ran after a backup), and run again.

## 2026-12-28 — One number for a student: the Roll No.

- Decided by the user: two numbers would clash, so the Roll No. is the student's one number everywhere and the Registration No. is out: record, admission, import, list download, paper attendance sheet, year sheet, register, hours, hall ticket, marksheet, certificates, docbook details and batch docbooks, with their Excel files.
- **Nothing was deleted, no migration**: `student.council_enrollment_no` stays in the database with what was typed, but nothing reads or writes it. An import file that still has the column is accepted and the column is named as not used.
- **Earlier years**: the roll no. is unique in a batch, so a promotion moves it to the new enrollment and leaves the old one empty. `rollNoShown` (`lib/roll-no.ts`) takes it from there, for lists, papers and receipts of an earlier year. Only for showing: numbering, promotions and import use `enrollment.rollNo`.
- Paper sheets printed before keep their numbers on paper; opened again they show the roll no.
- Certificates: `oneNumber` (`lib/certificate-rules.ts`, tested) puts the Roll No. where saved wording has the Registration No., on the certificate and on Templates. Issued certificates stay word for word.
- GNM docbook: "Regd. No." is a line of the college's form, so it stays, empty, to be written by hand. "Roll No." in its yearly table is still the board's exam roll no.
- The Admission No.: see the entry "The Admission No. only for admission work".
- Checks: 1298 tests, tsc, eslint, build. On a private copy with a promoted student: 48 pages, three saves (record, docbook, batch docbooks: the stored old number stays), new and old sheets, three Excel files, certificate, hall ticket, marksheet, year sheet as PDF. Not tried: a full import after the field was taken out; a real printer.

## 2026-12-28 — Library step 3: Overview, Overdue & Fines, My Library, reminders

The user agreed ("yes build it like this, with your two suggestions"). No database change.

- **Overview** (`/library`): books, copies on the shelf, books out, late; a To do list (left the college with a book, late books, out for long, amounts not on the fees yet, books without copies), reserved books to hand out, books due in the next 2 days. Opened by somebody of the desk, it first passes reserved books that were not collected in time to the next in the queue. Without library rights it opens My Library.
- **Overdue & Fines** (`/library/overdue`), two tabs. **Books out**: every book people have, the one given first on top; search, batch or staff, late / out for long / people who left; print (A4 portrait). People who left stand apart in red. **Amounts**: late, lost and damaged, each "Not on the fees yet", "On the fees", "Paid" or "Taken off" with the reason.
- **Paid**: an amount with an instalment of its own is paid with it. Most go into an instalment that is open, so they count as paid only when the whole bill is.
- **Rules** window: the late fine (0 until the college gives a rule), days without a fine, most for one book, and after how many months a book without a due date is "out for long" (`library.long_out_months`, 4). These left the Settings page (`LISTED_SETTINGS`).
- **My Library** (`/library/my`), phone first: ready to collect, with me now (Renew), reserved, find a book, books for my subjects, amounts, earlier books.
- **Bell**: student and staff: book due within 2 days, book late, reserved book ready. Who works at the desk: late books, people who left with a book, reserved books waiting. No emails.
- Notices on top of a page (`SkyBanner`) are never printed now, on any page.
- Code: `lib/library-out.ts`, `outFlags` / `outFor` / `isDueSoon` in `lib/library-rules.ts` (tested), `library/overdue/actions.ts`, `components/library/out-forms.tsx`.
- Checks: 1309 tests, tsc, eslint, build. On a private copy: empty library, admin, Principal, Librarian, teacher, three students, 1280 and 390 wide, put on the fees, refused for a student who left, taken off, paid, rules saved and refused, renew, reserve, give up, print to PDF; students and teacher get 403 on Overdue & Fines.
- Not covered: once an amount is on the fees nobody can take it off (asked the user). A real printer and phone were not tried.

## 2026-12-28 — Paper sheet with two pages: nothing guessed, nothing lost

The user asked whether scanning works when the sheet has two pages, then agreed to both fixes. No database change.

- **A page is missing**: a class not saved before can't be saved while a page is not photographed, unless each of its students is marked by hand (before, they went in as Present after "Yes, save"). "Show these students" lists them. Students on approved leave or hospital duty are not waited for. A class saved before keeps its marks and only asks.
- **The next photo keeps the teacher's work**: marks by hand, remarks and the topic stay when another page is added (before, the form started again: the scan ids were in its `key`). If the new page says something else than the hand mark, the hand mark stays and the row shows "The sheet says Absent" to check.
- Code: `sheetQuestion` in `lib/attendance-sheet-rules.ts` (tested), `byHand` in `take-attendance-client.tsx`.
- Checks: 1309 tests, tsc, eslint, build. On a private copy with 60 students and made-up photos: page after page, both at once, page 2 by hand, a saved class photographed again, 390 wide; the saved marks were compared with the crosses. Not tried: a real printed sheet with a phone.

## 2026-12-28 — The Admission No. only for admission work

The user: the Admission No. may stay, but only for admission and what belongs to it; the Roll No. is the main number.

- **Where the Admission No. stays**: Admissions, the import, the student's record (a line "Admission no."), the student list download, the biodata of the B.Sc docbook, the Transfer Certificate. Everywhere else the Roll No.: receipts, refund slips, hall ticket, marksheet, the other certificates, training and internship certificates, lists, My Profile, clinical pages, all Excel files, fee reminders and the low attendance warning.
- Searching still finds a student by either number. Somebody without a roll no. is shown with the admission no. (`studentNo` in `lib/roll-no.ts`, for queries on `student`).
- **Boxes where a student is typed** (report to the Principal, paper letter) list "Name (roll no., batch)", because two batches may have the same roll no. A number that fits two students is refused (`lib/student-pick-rules.ts`, tested). `admissionNoOf` is gone.
- **Old Hours sheet** finds students by roll no.; a sheet downloaded before still works by its admission no.
- Migration 93: the same change in the saved wording of certificates, fee reminders and the low attendance warning; only the ERP's own lines, safe to run twice. Until it is run those texts keep the Admission No.
- Checks: 1309 tests, tsc, eslint, build. On a private copy with 93: 58 pages as admin, student, teacher, Exam Cell and Accountant, eight Excel files, three certificates; saved for real: a student reported from the list and from the record, an unknown name refused, a paper letter by roll no., an applicant admitted. Not tried: a real printer.
- **Library** (done after its rebuild): Issue & Return, the borrower's card, Books Out and its print show the Roll No. The desk still finds a student by the admission no. too; Books Out searches by name, roll no., title or accession no. Checks: 1316 tests, tsc, eslint, build; on a private copy with three books lent, all Library pages as librarian and `/library/my` as a student.

## 2026-12-28 — Library: the Principal takes an amount off the fees

The user agreed ("yes build it"). Overdue & Fines, Amounts: "Take off the fees" with a reason, for the Principal and the admin.

- New right `library.fine.unbill` (migration 94, only a right; safe to run twice). On start the ERP gives it to the admin by itself; **the Principal gets it only with 94**. The Librarian doesn't have it.
- `takeOffFees` in `lib/library-out.ts` locks the amount, then the bill, and uses `takeFineOffTx` of Discipline. That one now also takes charges that went into another instalment: `overPaise` is how much more is paid too much than before.
- Money already paid counts for the other fees; what is then too much is asked in Refunds, for somebody else to approve. Hall tickets are checked again. The Principal hears when the admin does it.
- After that a return of the same day can be undone again.
- "Paid": an amount with its own instalment goes by that instalment only, not by the whole bill.
- Checks: 1309 tests, tsc, eslint, build. On a private copy: unpaid, part paid and fully paid bills, an amount with its own instalment, two at once with a payment at the same time (instalments, lines and payments add up after each), a discipline fine with the same number stays; before and after 94; Principal, admin (phone), Librarian without the button, student 403.

## 2026-12-28 — Library step 4: Stock Check

The user said "yes build it like this, with your two suggestions": missing again, and several people together. **Needs migration 95** (`database/95_stock_check.sql`); before it the page says so and the other Library pages work.

- **The list** (`/library/stock`): the check going on, "Start a check" (whole library or some classes), the finished checks. Only one check is open at a time.
- **An open check** (`/library/stock/[id]`): each class with how much is found; type a number (the last part is enough) or open a class and tick. In a class: On the shelf, With people, Marked lost or withdrawn. Ticks are saved by themselves half a second later, sent again when the connection was gone, and other people's ticks come in every 30 seconds. "This class is done" closes a class.
- **To look at**: on the shelf but with somebody (Take it back at the desk), on the shelf but lost or withdrawn (Put back), numbers in no register. Each has a button; "It is not here" takes a wrong tick away.
- **Finish** (`/library/stock/[id]/finish`): only the classes that are done count. Per missing book "Lost", else it stays in the library. A book kept for a reservation can't be marked lost here. If something changed meanwhile, the page asks to look again. Nothing is marked lost by itself.
- **The result** is one row per copy (`stock_check_item`) and never changes. It prints on the letterhead with room for the Librarian and the Principal to sign; the Principal gets a bell message with the link.
- **Not found last time**: shown while ticking, on Finish and in the result, with how many checks in a row.
- A book added after the start only counts when it is ticked. A stopped check has no result and its page is gone.
- Rights: `library.catalog.manage` works in it, `library.report.view` (Principal) only looks.
- Code: `lib/stock-check-rules.ts` (tested), `lib/stock-check.ts`, `library/stock/actions.ts`, `components/library/stock-forms.tsx`. The old `library-ops-rules.ts` and `library/ops-actions.ts` are gone.
- Checks: 1316 tests, tsc, eslint, build. On a private copy: before and after 95 (run twice), Librarian, Principal, admin, teacher and student (no access), 1280 and 390 wide, no connection, three checks, print on one A4 page.
- The Library section is finished; the user still has to look at it.
