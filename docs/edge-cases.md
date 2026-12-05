# Edge cases

The edge cases each Labour Code rule handles, and how. Every PR that adds or changes a rule adds its section here (see `AGENTS.md`).

**Status:**
- **Tested:** a unit test covers the case.
- **To verify:** an assumption that is labelled "to verify" in the app and needs the accountant or the text.
- **Open:** a choice the product owner still has to make.

Article numbers refer to the 2026 Labour Code (Loi n° 013-2026/ALP).

---

## PRO-261 · Notice and departure (art. 75–90)

Code: `src/lib/notice.ts`, `src/components/pages/admin/notice-section.tsx`, `departure-dialog.tsx`. Tests: `src/lib/notice.test.ts`, `src/stores/app-store.test.ts`.

### When notice applies

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Fixed-term contract (CDD), apprentice, intern | No notice section; the art. 69/71 rules apply instead | art. 75 is about CDI | Tested |
| Mutual agreement, retirement, end of contract, other | No notice: nobody "takes the initiative" | art. 75 | Tested |
| Last day on or before the trial end | No notice | art. 52 | Tested |
| Serious misconduct | No notice, but the written, reasoned letter is still checked (art. 84 can still apply) | art. 79, 83 | Tested |
| Letter handed over before the hire date, or after the last day | Form error; can't be recorded | — | Dialog validation |

### Notice length and end date

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Category not set on the file | 1 month, shown as "assumed, to verify" | art. 76 | Tested · To verify |
| Category changed after the notice was recorded | The notice keeps the category stored with it | — | Tested |
| Notice recorded with no category, category set later | Not stored; the notice follows the category once it's set (corrects an assumed estimate) | art. 76 | **Open**: keep, or store "no category" so the notice never changes |
| Departures recorded before `notice.category` existed | Fall back to the employee's current category; no migration | — | By design |
| First day of notice | The handover day counts as day 1; 8 days ends handover + 7 | art. 75 | Tested · To verify |
| Notice in months ending in a shorter month | Ends on that month's last day (Jan 31 + 1 month = Feb 28/29; Nov 30 + 3 months = Feb 28) | — | Tested |

### Pay owed

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Last day before the notice end | Pay for notice not observed, owed by whoever ended the contract | art. 78 | Tested |
| Whole month not observed, in a 28-, 30- or 31-day month | Exactly 1 month's pay (pro-rated over the notice's real days, not ÷ 30) | art. 78 | Tested |
| 8-day notice not observed | Average pay ÷ 30 per day | art. 78 | Tested · To verify |
| Dismissed worker leaves early for a new job | Worker owes nothing; we assume the employer owes nothing for the rest either | art. 77 | Tested · To verify |
| Partial weeks of notice | Only full weeks earn the 2 days off to look for a job | art. 77 | Tested · To verify |
| Fewer than 6 months of payslips | Average since hire; the part month of hire is left out | art. 85, 88 | Tested |
| No payslip at all | Current salary + allowances, without transport, flagged as a fallback | art. 85 | Tested · To verify |
| Departure month itself | Left out of the 6-month average | art. 85 | Tested |

### Ending around annual leave (art. 90)

| Case | What the app does | Status |
|---|---|---|
| Letter less than 15 days before approved annual leave | +1 month's pay (+8 days for hourly or daily pay), owed by whoever ended the contract | Tested |
| Letter handed over during the leave | Same surcharge | Tested |
| Leave that starts after the last day or the notice end | No surcharge: the worker never goes on it | Tested |
| Pending or declined leave, or other leave types | Ignored | Tested |
| Weekly-paid workers | Treated as monthly (no category marks them) | To verify |

### Letters and irregular endings (art. 83–84)

| Case | What the app does | Status |
|---|---|---|
| Dismissal not in writing, or without a reason | 3 months' average pay owed to the worker | Tested |
| Resignation not in writing | 1 month owed to the employer | Tested |
| Written resignation without a reason | Warning only; the Code sets no sum | By design |
| No reason entered | Letters print a dotted line to fill in by hand | Fixed after review |
| Last day before the notice end | Dismissal letter says the rest is waived and paid (art. 78); resignation acknowledgement says it is owed (art. 78) | Fixed after review |
| Early departure for a new job | Not in the dismissal letter (it happens after handover); shown on the employee file | By design |

### Other

| Case | What the app does | Status |
|---|---|---|
| Last day in the future | Equipment stays assigned; the "returned" box is disabled until that day | Tested |
| Severance (art. 81) | Named, no amount: rates come from the collective agreement; not due for serious misconduct | Tested |
| Damages (art. 87) | Caps shown for dismissals only, for information | Tested |
| Limitation on Feb 29 | Last day + 5 years becomes Feb 28 | Tested |

### Known gap, outside this issue
- The v16 migration (PRO-260) marks any recorded departure as declared to the CNSS, even one still in the future.

---

## PRO-262 · Policies

Code: `src/lib/policies.ts` (versions, legal minimums, diff, impact, draft rules), `src/stores/app-store.ts` (draft actions, v17 migration), wiring in `labour-code.ts`, `leave.ts`, `sick-pay.ts`, `payroll.ts`, `team.ts`. UI: `src/lib/policy-view.ts` (status chips, history, approval rows, field helpers), `src/components/pages/admin/policies/`, routes under `src/app/admin/policies/`. Tests: `src/lib/policies.test.ts`, `src/lib/policy-view.test.ts`, `src/stores/app-store.test.ts`.

### Which rules apply

| Case | What the app does | Basis | Status |
|---|---|---|---|
| No version published (or a day before the first) | The statutory rules (Labour Code minimums and `PAYROLL_RULES`), shown as "statutory rules", version 0 | — | Tested |
| Two published versions from the same day | The higher version number applies | — | Tested |
| Draft, pending or discarded version | Never applies | — | Tested |
| Payroll month | Computed with the rules in force on its last day (a version from the 15th applies to that whole month) | — | Tested |
| Validated or paid month | Keeps its frozen payslips and the version recorded at validation (`rulesVersion`); a later version never rewrites it | — | Tested |
| Month validated before versioning | No `rulesVersion`: shown as "rules before versioning", read with the rules in force at its end | — | Tested |
| Last IUTS band saved to the browser | Stored as `null` (Infinity becomes `null` in JSON) and read as no upper bound | — | Tested |
| Days a month for unpaid days (30) | Shown, not editable; notice, leave allowance and unpaid leave keep the statutory figure | — | Tested |

### Leave years

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Days a year and carry-over cap | The version in force on 1 January of the leave year | — | Tested · **Open** |
| Seniority steps and sick-pay bands | The version in force on the day evaluated (today; for sick pay, the first day of the absence) | art. 113, 181 | Tested · **Open** |
| Draft changing days a year from another day than 1 January | Warns that the yearly figures change from the next 1 January; seniority and sick pay from the day itself | — | Tested |
| Company seniority step and legal step both reached | The larger bonus applies, not the sum (21 years with +1 after 10: +2) | art. 181 | Tested |
| Sick absence that starts before a raised band applies | Paid with the bands in force on its first day | art. 113 | Tested |
| Employee carry-over above a lowered cap | The figure on file is kept; a new figure must be within the cap | — | Tested |
| Carry-over above the cap or below 0 sent to the store (employee file, new employee, the signed-in user's own) | Brought back within 0 and the cap of the current leave year, with a warning; the dialog already refuses it | — | Tested |
| Signed-in user's own carry-over | Edited from their employee file, stored where their balance reads it | — | Tested |

### Legal minimums

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Days a year below 30, above 60, or not whole or half days | Field error: "The Labour Code sets at least 30 days (art. 180)" | art. 180 | Tested |
| Carry-over cap outside 0–30 | Field error | — | Tested |
| Company seniority step: years outside 1–50, days outside 1–30, two steps for the same years | Field error on the step | art. 181 | Tested |
| Sick-pay band below the legal full or half months, or band years changed | Field error naming the legal months | art. 113 | Tested |
| A rate below 0% or above 100% (CNSS, abatement, IUTS band, allowance share, family reduction) | Field error | — | Tested |
| IUTS bands not strictly ascending, last band bounded, a middle band unbounded | Field error on the band | — | Tested |
| Family reduction above 0 with no dependents, or lower with more dependents | Field error | CGI art. 113 | Tested |
| Negative allowance cap, hours a month at 0, negative overtime premium | Field error | — | Tested |

### Drafts and approval

| Case | What the app does | Basis | Status |
|---|---|---|---|
| A second draft while one is open (draft or pending) | Not created: editing goes to the open draft | — | Tested |
| Editing a draft waiting for approval | It goes back to draft and has to be sent again | — | Tested |
| Draft with no change, a figure out of range, or no reason | Can't be sent | — | Tested |
| Effective date before today, or before the latest published version's | Can't be sent | — | Tested |
| Payroll change starting in or before the latest validated month | Can't be sent; the message gives the first day allowed | — | Tested |
| Payroll month validated after the draft was sent | Approval is refused until that month is reopened or the date moved | — | Tested |
| Leave-only change starting in a validated month | Allowed: closed payslips don't depend on it | — | Tested |
| Approver is whoever prepared it (any case or spacing) | Refused | — | Tested |
| Preparer renamed their own employee file after preparing it | Still recognised (the version records their file): not offered as approver, approval refused | — | Tested |
| Effective date passed while waiting for approval | The review says why and Approve is disabled; approval is refused. Decline it, or edit its date (it goes back to draft) and send it again | — | Tested |
| Declined | Back to draft with the approver's note; can be sent again | — | Tested |
| Discarded | Kept in the history as discarded; the next draft takes the next number | — | Tested |
| Payroll block changed by a version | Its "verified" mark is dropped; unchanged blocks keep it | — | Tested |
| Marking a block verified | Changes the version in force (metadata only, no new version); a future date or an empty name is refused | — | Tested |
| Marking a block verified while a later version is already published | The check also goes to every later published version with the same figures for that block, so it holds on their first day; a later version that changes them keeps "To verify" and the dialog says so | — | Tested |
| Published | A notification "Policy vN published, in force from …" | — | Tested |
| Publication undone | The version is back to pending and its notification is withdrawn; redo brings both back | — | Tested |

### Impact preview

| Case | What the app does | Status |
|---|---|---|
| Who is counted | Employees employed in the draft's first month (former employees and contracts ended before are left out) | Tested |
| Leave | Yearly entitlement on the draft's first day, current vs draft rules (days a year only from a 1 January) | Tested |
| Pay | Net pay for a month with no inputs (no overtime, bonus or absence), current vs draft payroll rules | Tested |

### Migration (v17)

| Case | What the app does | Status |
|---|---|---|
| Saved data with a yearly allowance of 32 in Settings | Version 1, published, 32 days a year and the statutory rest; Settings lose the field | Tested |
| Saved allowance below 30 | Raised to 30 | Tested |
| Version 1's first day | 1 January 2026, or the first payroll month if earlier | Tested |
| Closed payroll months | Unchanged, no `rulesVersion` | Tested |

### Pages and approval

| Case | What the app does | Basis | Status |
|---|---|---|---|
| Overview chip of a domain the open draft changes | "Draft" (tax-free allowances and working time are kept apart from CNSS/IUTS) | — | Tested |
| Payroll domain whose CNSS or IUTS block isn't verified in the rules in force | "To verify"; otherwise "In force" | — | Tested |
| Payroll page intro on what is checked | Built from the verification marks of the month's rules (CNSS, IUTS with allowance exemptions, overtime), with "Payroll rules vN · see rules" | — | Tested |
| Approvals badge in the sidebar | Counts policy versions waiting for approval with leave requests and family declarations | — | By design |
| Entitlement tile without bonus | "N days per month" from the leave year's days a year (32 → 2.67) | — | By design |
| Company policies card | Shown as "Not available yet": out of scope | — | Tested |
| Header line | "Version N · in force since … · 1 draft" (or "waiting for approval"), plus a published version that starts later; "Statutory rules" before any version | — | Tested |
| A published version that starts later | Its card note names it; the chips keep showing the rules in force today | — | To verify |
| History and recent changes | Every version, newest first: drafted, sent, declined (with the note), published (with the approver), discarded | — | Tested |
| What a version changed | Compared with the published version below it, or the statutory rules; discarded versions are skipped | — | Tested |
| Approvals: which versions show | Pending → Waiting, published after approval → Approved, declined back to draft → Declined; the migration's v1 (never sent) and fresh or discarded drafts don't show | — | Tested |
| Approvals row title | "Leave policy", "Payroll policy" or "Leave and payroll policy", from what it changes | — | Tested |
| Approver picker | The team, minus whoever prepared it (any case or spacing), each name once | — | Tested |
| Declining | Needs an approver and a note | — | Tested |
| A figure typed with a comma ("12,5") | Read as 12.5; text that isn't a number isn't saved and goes back on blur | — | Tested |
| Rates | Typed as percentages, stored as rates without float noise (5.5% → 0.055) | — | Tested |
| Adding an IUTS band | Inserted before the last band, 50 000 FCFA above the band before, at its rate; the scale stays valid | — | Tested |
| Removing an IUTS band | The last band stays unbounded; the scale never empties | — | Tested |
| Days a month (30), legal seniority steps, young-mother bonus, unpaid leave, leave types, contracts, pay dates & records | Shown read-only with their article | art. 49, 59, 61, 76, 180–186, 194, 215, 218, 221, 432 | By design |
| Editing a figure while a draft waits for approval | The banner warns; the edit takes it back to draft | — | Tested |
| "Mark as verified" with only the statutory rules in force | Button disabled: there is no version to record it on | — | Tested |
| Public holidays | Added and removed in Policies → Public holidays, applied at once, not versioned; the holidays dialog elsewhere is read-only with a link | — | By design |
| Settings → Time off | No longer edits days a year, carry-over or holidays; links to the leave policy, public holidays and the signed-in user's employee file | — | By design |
| Pages at 375 px | No sideways page scroll; tables scroll inside their card | — | To verify |

### Open decisions for the product owner
- **Leave years:** days a year and the carry-over cap follow the version in force on 1 January; seniority and sick pay follow the day evaluated. Confirm, or apply yearly figures pro rata from the effective date.
- **Approval:** single account: the approver is picked from the team, not signed in, so anyone using the account can approve. Only "not the preparer" is enforced (recognised by name and by their employee file, so renaming the file doesn't get round it).
- **Drafts start from the latest published version**, which may start in the future, rather than from the rules in force today.
- **Carry-over cap without a policy:** the Code sets none; the statutory default is 30 days (a year's leave).
- **Company leave types** are out of scope: leave types and unpaid leave are shown read-only.
- **Mobile app:** only gets the "Policy vN published" notification.
