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
