import { withAssumedDeclarations } from "./cnss-declarations";
import { withDerivedCounts } from "./family";
import { withAssumedAllowances } from "./leave-allowance";
import { statutoryRules } from "./policies";
import { allRequests, freezeRuns, ME } from "./team";
import type { AppState, Asset, Dependent, Employee, FixedTermContract, PolicyVersion, TeamRequest } from "./types";

/** The calendar opens on the week shown in the design, with Tue Nov 10 selected. */
export const DESIGN_DATE = "2026-11-10";

/** Used only for server rendering; the browser swaps in the real date on hydration. */
export const SERVER_TODAY = "2026-10-26";

export const STATE_VERSION = 17;

/**
 * The demo's leave allowances (art. 194) are recorded as paid for annual leave that started
 * before this day, like the v16 migration does for saved data. Leave from here on shows what is due.
 */
export const SEED_ALLOWANCES_UNTIL = "2026-12-01";

const h = (hours: number, minutes = 0) => hours * 60 + minutes;

/**
 * How the demo team is paid. Yacouba has nothing on file, so the payroll screen has someone
 * to flag as "to pay by hand".
 */
export const SEED_PAYOUTS: Record<string, NonNullable<Employee["payout"]>> = {
  "emp-me": { method: "wave", account: "+226 70 12 34 56" },
  "emp-mariam": { method: "bank", account: "BF042 01001 000123456789 55" },
  "emp-issouf": { method: "bank", account: "BF084 01203 004567891234 12" },
  "emp-boukary": { method: "wave", account: "+226 76 48 20 15" },
  "emp-salimata": { method: "pi-spi", account: "+226 65 30 77 42" },
  "emp-ousmane": { method: "orange-money", account: "+226 07 55 21 40" },
  "emp-rasmata": { method: "orange-money", account: "+226 54 18 96 03" },
  "emp-awa": { method: "orange-money", account: "+226 57 42 81 09" },
};

/** Adds the demo payout details to employees that have none on file. */
export const withSeedPayouts = (team: Employee[]) => team.map((e) => (e.payout || !SEED_PAYOUTS[e.id] ? e : { ...e, payout: SEED_PAYOUTS[e.id] }));

/** Boukary's dismissal, notified on Nov 30 with 3 months' notice running past today (art. 75, 76, 90). */
export const SEED_BOUKARY_DEPARTURE: NonNullable<Employee["departure"]> = {
  date: "2027-02-28",
  reason: "Dismissal",
  note: "Performance below expectations in the 2026 reviews; improvement plan not met",
  recordedAt: "2026-11-30T09:00:00.000Z",
  notice: {
    notifiedOn: "2026-11-30",
    inWriting: true,
    reasonStated: true,
    category: "supervisor",
    motive: "insuffisance professionnelle constatée lors des évaluations de 2026, malgré le plan d'amélioration convenu",
  },
};

/** Who prepared the seed's draft policy: the signed-in user (the profile's name). */
const SEED_PREPARER = "Aminata Ouédraogo";

/**
 * The demo's policies: v1, the statutory rules from 1 January 2026, its CNSS rates checked by
 * Rasmané Sawadogo; and v2 waiting for approval: 32 days a year and a company step of +1 working
 * day after 10 years, from 1 January 2027.
 */
export function seedPolicies(): PolicyVersion[] {
  const v1 = statutoryRules();
  v1.verification.cnss = { verified: true, by: "Rasmané Sawadogo", against: "CNSS circular 2026", on: "2026-03-14" };
  const v2 = statutoryRules();
  v2.verification = structuredClone(v1.verification);
  v2.leave.annualDays = 32;
  v2.leave.seniorityExtra = [{ years: 10, days: 1 }];
  return [
    {
      id: "pol-1",
      version: 1,
      status: "published",
      effectiveFrom: "2026-01-01",
      rules: v1,
      reason: "The Labour Code minimums and the 2026 payroll rates.",
      preparedBy: SEED_PREPARER,
      preparedAt: "2025-12-10T09:00:00.000Z",
      submittedAt: "2025-12-10T09:30:00.000Z",
      approvedBy: "Issouf Sawadogo",
      publishedAt: "2025-12-12T10:00:00.000Z",
    },
    {
      id: "pol-2",
      version: 2,
      status: "pending",
      effectiveFrom: "2027-01-01",
      rules: v2,
      reason: "Agreed at the 2026 staff meeting: two extra days and a 10-year step.",
      preparedBy: SEED_PREPARER,
      preparedById: ME,
      preparedAt: "2026-11-24T14:00:00.000Z",
      submittedAt: "2026-11-24T14:20:00.000Z",
    },
  ];
}

export function createSeed(): AppState {
  const seed = seedData();
  // Each employee's dependent count comes from the family register.
  // Everyone's hire is declared to the CNSS (art. 432) except Awa, who has just started.
  const team = withAssumedDeclarations(withDerivedCounts(withSeedPayouts(seed.team), seed.dependents));
  // September and October are closed: their payslips are frozen like any validated month.
  const payrollRuns = freezeRuns(seed.payrollRuns, team, allRequests(seed), seed.holidays, seed.policies);
  // Leave allowances for annual leave already taken are recorded as paid, at the minimum
  const byId = new Map(team.map((e) => [e.id, e]));
  return {
    ...seed,
    team,
    payrollRuns,
    requests: withAssumedAllowances(seed.requests, () => byId.get(ME), payrollRuns, SEED_ALLOWANCES_UNTIL),
    teamRequests: withAssumedAllowances(seed.teamRequests, (r) => byId.get(r.employeeId), payrollRuns, SEED_ALLOWANCES_UNTIL),
  };
}

function seedData(): AppState {
  return {
    version: STATE_VERSION,
    workspaceId: "ws-main",
    workspaces: [
      { id: "ws-main", name: "Nuru Workspace" },
      { id: "ws-acme", name: "Sahel Studio" },
      { id: "ws-personal", name: "Personal" },
    ],
    events: [
      { id: "ev-1", title: "Annual leave", date: "2026-11-09", start: 0, end: 1440, allDay: true, color: "green", requestId: "rq-5" },
      { id: "ev-2", title: "Personal matters", date: "2026-11-08", start: h(11), end: h(12), allDay: false, color: "cyan" },
      {
        id: "ev-3",
        title: "Personal appointment",
        date: "2026-11-10",
        start: h(7),
        end: h(9),
        allDay: false,
        color: "orange",
        note: "Pending",
        requestId: "rq-6",
      },
      {
        id: "ev-4",
        title: "Carryover leave",
        date: "2026-11-10",
        start: h(11),
        end: h(13),
        allDay: false,
        color: "pink",
        note: "From carryover days",
      },
      { id: "ev-5", title: "Submit medical certificate", date: "2026-11-11", start: h(10), end: h(11), allDay: false, color: "blue" },
      { id: "ev-6", title: "Update time tracking", date: "2026-11-12", start: h(7, 30), end: h(8), allDay: false, color: "cyan" },
      { id: "ev-7", title: "Benefits review", date: "2026-11-12", start: h(12), end: h(13), allDay: false, color: "blue" },
      {
        id: "ev-8",
        title: "Half-day leave",
        date: "2026-11-13",
        start: h(8),
        end: h(12),
        allDay: false,
        color: "green",
        note: "Approved",
        requestId: "rq-7",
      },
      { id: "ev-9", title: "Team sync", date: "2026-10-26", start: h(9, 30), end: h(10), allDay: false, color: "blue" },
      { id: "ev-10", title: "Design review", date: "2026-10-27", start: h(14), end: h(15, 30), allDay: false, color: "purple" },
      { id: "ev-11", title: "Payroll cut-off", date: "2026-10-30", start: 0, end: 1440, allDay: true, color: "orange" },
      { id: "ev-12", title: "1:1 with manager", date: "2026-11-04", start: h(11), end: h(11, 30), allDay: false, color: "cyan" },
      { id: "ev-13", title: "Annual leave", date: "2026-12-23", start: 0, end: 1440, allDay: true, color: "green", requestId: "rq-8" },
      { id: "ev-14", title: "Annual leave", date: "2026-12-24", start: 0, end: 1440, allDay: true, color: "green", requestId: "rq-8" },
      { id: "ev-15", title: "Annual leave", date: "2026-12-28", start: h(9), end: h(15), allDay: false, color: "green", note: "Pending", requestId: "rq-9" },
    ],
    // Annual leave counts calendar days (weekends included); public holidays inside it don't count.
    requests: [
      {
        id: "rq-1",
        status: "approved",
        type: "Annual leave",
        duration: "7 days",
        days: 7,
        from: "2026-02-16",
        to: "2026-02-22",
        allDay: true,
        notes: "Family visit in Bobo-Dioulasso",
        submittedAt: "2026-01-26T09:12:00.000Z",
      },
      {
        id: "rq-2",
        status: "declined",
        type: "Sick",
        duration: "1 day",
        days: 1,
        from: "2026-04-17",
        to: "2026-04-17",
        allDay: true,
        notes: "Request submitted without medical certificate",
        submittedAt: "2026-04-17T08:40:00.000Z",
      },
      {
        id: "rq-3",
        status: "approved",
        type: "Family event",
        duration: "2 days",
        days: 2,
        from: "2026-06-11",
        to: "2026-06-12",
        allDay: true,
        notes: "Sister’s wedding in Koudougou",
        submittedAt: "2026-05-20T15:05:00.000Z",
      },
      {
        id: "rq-4",
        status: "approved",
        type: "Annual leave",
        duration: "6 days",
        days: 6,
        from: "2026-08-03",
        to: "2026-08-09",
        allDay: true,
        notes: "Independence week with family · Aug 5 is a public holiday and isn’t counted",
        submittedAt: "2026-07-06T11:30:00.000Z",
      },
      {
        id: "rq-5",
        status: "approved",
        type: "Annual leave",
        duration: "1 day",
        days: 1,
        from: "2026-11-09",
        to: "2026-11-09",
        allDay: true,
        notes: "Long weekend",
        submittedAt: "2026-10-12T10:00:00.000Z",
      },
      {
        id: "rq-6",
        status: "pending",
        type: "Personal",
        duration: "2 hours",
        days: 0.25,
        from: "2026-11-10",
        to: "2026-11-10",
        allDay: false,
        start: h(7),
        end: h(9),
        notes: "Personal appointment",
        submittedAt: "2026-10-08T10:00:00.000Z",
      },
      {
        id: "rq-7",
        status: "approved",
        type: "Half-day leave",
        duration: "4 hours",
        days: 0.5,
        from: "2026-11-13",
        to: "2026-11-13",
        allDay: false,
        start: h(8),
        end: h(12),
        notes: "Half-day leave",
        submittedAt: "2026-10-05T10:00:00.000Z",
      },
      {
        id: "rq-8",
        status: "approved",
        type: "Annual leave",
        duration: "2 days",
        days: 2,
        from: "2026-12-23",
        to: "2026-12-24",
        allDay: true,
        notes: "End-of-year travel",
        submittedAt: "2026-09-20T10:00:00.000Z",
      },
      {
        id: "rq-9",
        status: "pending",
        type: "Annual leave",
        duration: "6 hours",
        days: 0.75,
        from: "2026-12-28",
        to: "2026-12-28",
        allDay: false,
        start: h(9),
        end: h(15),
        notes: "Moving house",
        submittedAt: "2026-09-12T10:00:00.000Z",
      },
    ],
    // Burkina Faso public holidays. Islamic holidays follow the moon and are confirmed by the
    // authorities shortly before; the dates here are the expected ones.
    holidays: [
      { id: "ho-26-01", date: "2026-01-01", name: "New Year’s Day" },
      { id: "ho-26-02", date: "2026-01-03", name: "Popular Uprising Day (3 January 1966)" },
      { id: "ho-26-03", date: "2026-03-08", name: "International Women’s Day" },
      { id: "ho-26-04", date: "2026-03-20", name: "Korité (Eid al-Fitr)", lunar: true },
      { id: "ho-26-05", date: "2026-04-06", name: "Easter Monday" },
      { id: "ho-26-06", date: "2026-05-01", name: "Labour Day" },
      { id: "ho-26-07", date: "2026-05-14", name: "Ascension Day" },
      { id: "ho-26-08", date: "2026-05-15", name: "Day of Customs and Traditions" },
      { id: "ho-26-09", date: "2026-05-27", name: "Tabaski (Eid al-Adha)", lunar: true },
      { id: "ho-26-10", date: "2026-08-05", name: "Independence Day" },
      { id: "ho-26-11", date: "2026-08-15", name: "Assumption Day" },
      { id: "ho-26-12", date: "2026-08-26", name: "Maouloud (Prophet’s Birthday)", lunar: true },
      { id: "ho-26-13", date: "2026-10-31", name: "Martyrs’ Day" },
      { id: "ho-26-14", date: "2026-11-01", name: "All Saints’ Day" },
      { id: "ho-26-15", date: "2026-12-11", name: "Proclamation of the Republic" },
      { id: "ho-26-16", date: "2026-12-25", name: "Christmas Day" },
      { id: "ho-27-01", date: "2027-01-01", name: "New Year’s Day" },
      { id: "ho-27-02", date: "2027-01-03", name: "Popular Uprising Day (3 January 1966)" },
      { id: "ho-27-03", date: "2027-03-08", name: "International Women’s Day" },
      { id: "ho-27-04", date: "2027-03-10", name: "Korité (Eid al-Fitr)", lunar: true },
      { id: "ho-27-05", date: "2027-03-29", name: "Easter Monday" },
      { id: "ho-27-06", date: "2027-05-01", name: "Labour Day" },
      { id: "ho-27-07", date: "2027-05-06", name: "Ascension Day" },
      { id: "ho-27-08", date: "2027-05-15", name: "Day of Customs and Traditions" },
      { id: "ho-27-09", date: "2027-05-17", name: "Tabaski (Eid al-Adha)", lunar: true },
      { id: "ho-27-10", date: "2027-08-05", name: "Independence Day" },
      { id: "ho-27-11", date: "2027-08-15", name: "Assumption Day" },
      { id: "ho-27-12", date: "2027-08-15", name: "Maouloud (Prophet’s Birthday)", lunar: true },
      { id: "ho-27-13", date: "2027-10-31", name: "Martyrs’ Day" },
      { id: "ho-27-14", date: "2027-11-01", name: "All Saints’ Day" },
      { id: "ho-27-15", date: "2027-12-11", name: "Proclamation of the Republic" },
      { id: "ho-27-16", date: "2027-12-25", name: "Christmas Day" },
    ],
    profile: {
      name: "Aminata Ouédraogo",
      email: "aminata.ouedraogo@example.com",
      initials: "AO",
      phone: "+226 70 12 34 56",
      jobTitle: "Product Designer",
      department: "Design",
      manager: "Issouf Sawadogo",
      location: "Ouagadougou, Burkina Faso",
      startDate: "2023-09-01",
      birthday: "1994-03-12",
      address: "Secteur 30, Ouaga 2000, Ouagadougou",
      emergencyContact: "Moussa Ouédraogo · +226 76 00 11 22",
      bio: "Designs calm, fast interfaces for the people team.",
    },
    settings: {
      weekStartsOn: 0,
      timeFormat: "24h",
      dayStartHour: 6,
      carryoverDays: 4,
      showWeekends: true,
      emailNotifications: true,
      pushNotifications: false,
      weeklyDigest: true,
    },
    notifications: [
      {
        id: "no-1",
        title: "Half-day leave approved",
        body: "Your half-day leave on Nov 13 was approved by Issouf.",
        createdAt: "2026-10-25T16:20:00.000Z",
        read: true,
        href: "/time-off/requests",
      },
      {
        id: "no-2",
        title: "Medical certificate due",
        body: "Upload your certificate before Nov 11 to keep your sick leave valid.",
        createdAt: "2026-10-24T09:00:00.000Z",
        read: true,
        href: "/documents",
      },
      {
        id: "no-3",
        title: "Benefits review scheduled",
        body: "A benefits review was added to your calendar for Nov 12.",
        createdAt: "2026-10-21T13:45:00.000Z",
        read: true,
        href: "/benefits",
      },
    ],
    documents: [
      { id: "doc-1", name: "Employment contract.pdf", category: "Contract", size: 482_311, uploadedAt: "2023-08-21T10:00:00.000Z", starred: true },
      { id: "doc-2", name: "Payslip – September 2026.pdf", category: "Payslip", size: 121_004, uploadedAt: "2026-09-30T10:00:00.000Z" },
      { id: "doc-3", name: "Payslip – August 2026.pdf", category: "Payslip", size: 119_662, uploadedAt: "2026-08-31T10:00:00.000Z" },
      { id: "doc-4", name: "Leave policy 2026.pdf", category: "Policy", size: 248_120, uploadedAt: "2026-01-04T10:00:00.000Z" },
      { id: "doc-5", name: "Tax certificate – 2025.pdf", category: "Tax", size: 88_430, uploadedAt: "2026-05-12T10:00:00.000Z" },
      { id: "doc-6", name: "CNSS registration.pdf", category: "Other", size: 201_877, uploadedAt: "2025-02-17T10:00:00.000Z" },
    ],
    timeEntries: [
      { id: "te-1", date: "2026-10-26", project: "Nuru HR", task: "Week view polish", minutes: 150, billable: true },
      { id: "te-2", date: "2026-10-23", project: "Nuru HR", task: "Event drag & drop", minutes: 240, billable: true },
      { id: "te-3", date: "2026-10-23", project: "Internal", task: "Team sync", minutes: 30, billable: false },
      { id: "te-4", date: "2026-10-22", project: "Design system", task: "Token audit", minutes: 300, billable: true },
      { id: "te-5", date: "2026-10-21", project: "Nuru HR", task: "Request flow", minutes: 360, billable: true },
      { id: "te-6", date: "2026-10-20", project: "Internal", task: "Planning", minutes: 90, billable: false },
      { id: "te-7", date: "2026-10-20", project: "Design system", task: "Icon review", minutes: 210, billable: true },
    ],
    timer: { running: false, startedAt: null, project: "Nuru HR", task: "" },
    invoices: [
      {
        id: "in-1",
        number: "INV-2026-014",
        client: "Sahel Studio",
        issueDate: "2026-10-01",
        dueDate: "2026-10-31",
        status: "sent",
        currency: "XOF",
        notes: "Payment by bank transfer to Coris Bank. Thank you for your business.",
        items: [
          { id: "it-1", description: "Product design — October", quantity: 80, rate: 25_000 },
          { id: "it-2", description: "Design system maintenance", quantity: 12, rate: 25_000 },
        ],
      },
      {
        id: "in-2",
        number: "INV-2026-013",
        client: "Sahel Studio",
        issueDate: "2026-09-01",
        dueDate: "2026-09-30",
        status: "paid",
        currency: "XOF",
        notes: "",
        items: [{ id: "it-3", description: "Product design — September", quantity: 76, rate: 25_000 }],
      },
      {
        id: "in-3",
        number: "INV-2026-012",
        client: "Faso Data Labs",
        issueDate: "2026-08-14",
        dueDate: "2026-09-13",
        status: "overdue",
        currency: "XOF",
        notes: "Second reminder sent.",
        items: [{ id: "it-4", description: "UX audit", quantity: 1, rate: 1_500_000 }],
      },
    ],
    withdrawalMethods: [
      {
        id: "wm-1",
        kind: "bank",
        label: "Coris Bank",
        holder: "Aminata Ouédraogo",
        last4: "4821",
        currency: "XOF",
        isDefault: true,
        addedAt: "2024-01-12T10:00:00.000Z",
      },
      {
        id: "wm-2",
        kind: "card",
        label: "Visa",
        holder: "Aminata Ouédraogo",
        last4: "0937",
        currency: "XOF",
        isDefault: false,
        addedAt: "2025-06-02T10:00:00.000Z",
      },
    ],
    // Budgets are in FCFA (the workspace currency)
    benefits: [
      {
        id: "be-1",
        name: "Health insurance",
        provider: "Company mutual",
        category: "Health",
        description: "Consultations, hospital stays, maternity and medicines for you and your dependents.",
        budget: 0,
        used: 0,
        enrolled: true,
        renewsOn: "2027-01-01",
      },
      {
        id: "be-2",
        name: "Learning budget",
        provider: "Company",
        category: "Learning",
        description: "Courses, books and conferences that help you grow.",
        budget: 900_000,
        used: 250_000,
        enrolled: true,
        renewsOn: "2027-01-01",
      },
      {
        id: "be-3",
        name: "Sport & wellness",
        provider: "Company",
        category: "Wellness",
        description: "Gym membership, sports clubs and wellbeing apps.",
        budget: 300_000,
        used: 140_000,
        enrolled: true,
        renewsOn: "2027-01-01",
      },
      {
        id: "be-4",
        name: "Supplementary pension",
        provider: "Company",
        category: "Financial",
        description: "We match voluntary pension savings up to 5% of your salary, on top of CNSS.",
        budget: 0,
        used: 0,
        enrolled: false,
        renewsOn: "2027-01-01",
      },
      {
        id: "be-5",
        name: "Home office stipend",
        provider: "Company",
        category: "Lifestyle",
        description: "Desk, chair, a power backup or a 4G router — whatever makes home work better.",
        budget: 400_000,
        used: 0,
        enrolled: false,
        renewsOn: "2027-01-01",
      },
    ],
    // The company the admin view manages. "emp-me" is the signed-in user: identity from
    // `profile`, requests from `requests`; the rest is their HR file.
    // Sex and a few birth dates feed the young-mother leave bonus (art. 182). Rasmata is the one
    // woman under 22 on 1 January 2026 (born Nov 2004) with an approved child (Josué), so she
    // gets +2 days this year; Yacouba is under 22 too but the rule is for women only.
    // Each has a category for the trial length (art. 49). Rasmata is on trial as staff: one month
    // from Sep 1, renewed once in writing, so it can last until Oct 31 (art. 49); her end used to
    // be Nov 30, past that limit. It ends inside the 60-day alert window of SERVER_TODAY (Oct 26),
    // so the warning shows for the seed's fixed dates (and tests); on a later real date her trial
    // reads as "Ended". A later end would need a different category or start, and both are pinned.
    // Ousmane is the fixed-term employee (art. 56–62). He came in for the end-of-year sales peak
    // (exempt under art. 60, so not counted), then signed a CDD and one renewal: 2 of 3 contracts,
    // 1 of 2 renewals. His contract end (Dec 31) is the renewal's last day, unchanged. He isn't a
    // national: the inspectorate's visa came a week before he started (art. 63–65).
    // Boukary was dismissed by a letter handed over on Nov 30: as a technician-grade worker
    // (supervisor) his notice is 3 months (art. 76), to Feb 28, his last day. His approved annual
    // leave starts Dec 7, less than 15 days after the letter, so the notice indemnity grows by a
    // month (art. 90).
    // Awa joined on Nov 26 and her hire isn't declared to the CNSS yet: it is due within 8 days
    // (art. 432), by Dec 4. Everyone else's was declared on their start date (see createSeed).
    team: [
      emp("emp-me", "Aminata Ouédraogo", "Product Designer", "Design", "Issouf Sawadogo", "Ouagadougou", "2023-09-01", "CDI", 850_000, { category: "staff", sex: "female", birthDate: "1994-03-12", carryoverDays: 4, allowances: { housing: 100_000, transport: 25_000 } }),
      emp("emp-mariam", "Mariam Traoré", "Managing Director", "Management", "—", "Ouagadougou", "2015-01-05", "CDI", 2_100_000, { category: "supervisor", sex: "female", birthDate: "1977-08-24", executive: true, allowances: { housing: 250_000, transport: 50_000, function: 150_000 } }),
      emp("emp-issouf", "Issouf Sawadogo", "Head of Product", "Product", "Mariam Traoré", "Ouagadougou", "2004-03-01", "CDI", 1_450_000, { category: "supervisor", sex: "male", carryoverDays: 6, executive: true, allowances: { housing: 150_000, transport: 40_000, function: 75_000 } }),
      emp("emp-boukary", "Boukary Compaoré", "Software Engineer", "Engineering", "Issouf Sawadogo", "Ouagadougou", "2021-06-14", "CDI", 950_000, {
        category: "supervisor",
        sex: "male",
        carryoverDays: 2,
        allowances: { housing: 100_000, transport: 25_000 },
        departure: SEED_BOUKARY_DEPARTURE,
        // Hire declared; the departure is declared once he has left (art. 432)
        cnssDeclarations: { hire: "2021-06-14" },
      }),
      emp("emp-salimata", "Salimata Zongo", "Accountant", "Finance", "Mariam Traoré", "Ouagadougou", "2019-02-01", "CDI", 780_000, { category: "supervisor", sex: "female", birthDate: "1989-05-27", executive: true, allowances: { housing: 80_000, transport: 25_000 } }),
      emp("emp-ousmane", "Ousmane Kaboré", "Sales Representative", "Sales", "Mariam Traoré", "Bobo-Dioulasso", "2025-11-17", "CDD", 450_000, {
        category: "staff",
        sex: "male",
        contractEnd: "2026-12-31",
        fixedTerms: OUSMANE_FIXED_TERMS,
        nonNational: true,
        workVisaOn: "2025-11-10",
        allowances: { transport: 30_000, other: 20_000 },
      }),
      emp("emp-rasmata", "Rasmata Ilboudo", "Customer Support Agent", "Operations", "Salimata Zongo", "Ouagadougou", "2026-09-01", "CDI", 380_000, { category: "staff", sex: "female", birthDate: "2004-11-02", trialEnd: "2026-10-31", trialRenewedOn: "2026-09-28", allowances: { transport: 20_000 } }),
      emp("emp-yacouba", "Yacouba Ouattara", "Data Intern", "Engineering", "Boukary Compaoré", "Ouagadougou", "2026-07-01", "Intern", 150_000, { category: "staff", sex: "male", birthDate: "2005-02-18", contractEnd: "2026-12-20" }),
      emp("emp-awa", "Awa Sanou", "Customer Support Agent", "Operations", "Salimata Zongo", "Ouagadougou", "2026-11-26", "CDI", 350_000, { category: "staff", sex: "female", allowances: { transport: 20_000 }, cnssDeclarations: {} }),
    ],
    teamRequests: [
      teamReq("tr-1", "emp-issouf", "approved", "Annual leave", "2026-10-26", "2026-11-06", 10, "Family trip to Bobo-Dioulasso · Oct 31 and Nov 1 are holidays", "2026-10-02"),
      teamReq("tr-2", "emp-boukary", "approved", "Sick", "2026-10-29", "2026-10-30", 2, "Malaria · medical certificate uploaded", "2026-10-29"),
      teamReq("tr-3", "emp-salimata", "pending", "Annual leave", "2026-11-16", "2026-11-22", 7, "Before the year-end close", "2026-10-27"),
      teamReq("tr-4", "emp-ousmane", "pending", "Family event", "2026-11-05", "2026-11-06", 2, "Brother’s wedding in Banfora", "2026-10-28"),
      {
        ...teamReq("tr-5", "emp-rasmata", "pending", "Personal", "2026-11-04", "2026-11-04", 0.375, "Administrative appointment (CNIB renewal)", "2026-10-30"),
        duration: "3 hours",
        allDay: false,
        start: h(9),
        end: h(12),
      },
      teamReq("tr-6", "emp-mariam", "approved", "Annual leave", "2026-12-21", "2027-01-03", 11, "End-of-year holidays", "2026-09-15"),
      teamReq("tr-7", "emp-yacouba", "declined", "Sick", "2026-09-14", "2026-09-14", 1, "No medical certificate received", "2026-09-14"),
      teamReq("tr-8", "emp-boukary", "approved", "Annual leave", "2026-07-06", "2026-07-19", 14, "Summer holidays", "2026-06-01"),
      // Due Feb 15: starting Jan 11, 5 weeks before, is inside the 8-to-4-week window (art. 169)
      { ...teamReq("tr-9", "emp-salimata", "pending", "Maternity", "2027-01-11", "2027-04-18", 95, "Expected due date Feb 15 · 14 weeks", "2026-10-20"), dueDate: "2027-02-15" },
      teamReq("tr-10", "emp-issouf", "approved", "Family event", "2026-05-12", "2026-05-13", 2, "Funeral in Koudougou", "2026-05-11"),
      // Over a month in hospital: under a year of service, so 1 month full pay then half pay (art. 113)
      teamReq("tr-11", "emp-ousmane", "approved", "Sick", "2026-10-02", "2026-11-03", 23, "Hospitalised after a road accident (not work-related) · medical certificate uploaded", "2026-10-02"),
      // Unpaid (art. 186): 3 working days, so November's payslip takes them off
      teamReq("tr-12", "emp-boukary", "approved", "Training or event", "2026-11-18", "2026-11-20", 3, "National cybersecurity training, at the ministry’s request", "2026-10-30"),
      // Art. 184: 6 months once she is back from maternity leave, asked months ahead (Jun 1 + 6 months − 1 day)
      teamReq("tr-13", "emp-salimata", "pending", "Child care", "2027-06-01", "2027-11-30", 179, "To look after the baby after maternity leave", "2026-11-20"),
      // Art. 109 point 15: 61 days off, so 5 fewer days of paid leave this year and seniority pushed back
      teamReq("tr-14", "emp-issouf", "approved", "Spouse care", "2026-03-02", "2026-05-01", 57, "Wife’s surgery and recovery", "2026-02-20"),
      // Starts Dec 7: its leave allowance (art. 194) is due by Dec 6 and not paid yet
      teamReq("tr-15", "emp-boukary", "approved", "Annual leave", "2026-12-07", "2026-12-10", 4, "Visiting family in Fada N’Gourma", "2026-11-16"),
    ],
    payrollRuns: {
      "2026-09": { month: "2026-09", status: "paid", validatedAt: "2026-09-25T09:00:00.000Z", paidAt: "2026-09-30T09:00:00.000Z", rulesVersion: 1 },
      // October was paid on Nov 10, two days after the art. 218 deadline (Nov 8); November isn't paid yet
      "2026-10": { month: "2026-10", status: "paid", validatedAt: "2026-10-26T09:00:00.000Z", paidAt: "2026-11-10T09:00:00.000Z", rulesVersion: 1 },
    },
    // November's variable pay, entered before validating; and salary advances being repaid.
    payrollInputs: {
      "2026-11": {
        "emp-ousmane": { overtime15: 8, bonus: 75_000, note: "Sales bonus: Q3 target met" },
        "emp-boukary": { overtime15: 6, overtime35: 4, note: "Release weekend" },
        "emp-yacouba": { absenceDays: 2, note: "Unpaid leave, Nov 12–13" },
      },
    },
    advances: [
      { id: "adv-1", employeeId: "emp-rasmata", amount: 150_000, date: "2026-10-20", installment: 50_000, firstMonth: "2026-11", note: "Rent deposit" },
      { id: "adv-2", employeeId: "emp-ousmane", amount: 100_000, date: "2026-10-28", installment: 25_000, firstMonth: "2026-11" },
    ],
    // The family register. Counts match the earlier figures (Aminata 1, Mariam 3, Issouf 4,
    // Boukary 2, Salimata 2, Rasmata 1) so seeded payroll is unchanged: Boukary's newborn is
    // still waiting for approval and Salimata's husband isn't counted for IUTS. Mariam's eldest
    // is past the review age, to show the prompt.
    dependents: [
      dep("dep-1", "emp-me", "Kadiatou Ouédraogo", "child", "2019-04-12", { proof: { fileName: "Acte de naissance - Kadiatou.pdf", addedAt: "2023-09-04T09:00:00.000Z" } }),
      dep("dep-2", "emp-mariam", "Adama Traoré", "spouse", "1978-02-17", { proof: { fileName: "Acte de mariage - Traore.pdf", addedAt: "2015-01-12T09:00:00.000Z" } }),
      dep("dep-3", "emp-mariam", "Fatoumata Traoré", "child", "2010-06-03"),
      dep("dep-4", "emp-mariam", "Moussa Traoré", "child", "2003-09-21", { note: "Student at Université Joseph Ki-Zerbo" }),
      dep("dep-5", "emp-issouf", "Clarisse Sawadogo", "spouse", "1982-11-30"),
      dep("dep-6", "emp-issouf", "Rodrigue Sawadogo", "child", "2008-01-15"),
      dep("dep-7", "emp-issouf", "Nadège Sawadogo", "child", "2011-05-30"),
      dep("dep-8", "emp-issouf", "Wendkouni Sawadogo", "child", "2016-10-08"),
      dep("dep-9", "emp-boukary", "Mariétou Compaoré", "spouse", "1994-07-22"),
      dep("dep-10", "emp-boukary", "Ismaël Compaoré", "child", "2022-02-11"),
      dep("dep-11", "emp-boukary", "Aïcha Compaoré", "child", "2026-10-14", {
        status: "declared",
        declaredBy: "employee",
        declaredAt: "2026-10-22T08:30:00.000Z",
        decidedAt: undefined,
        proof: { fileName: "Acte de naissance - Aicha Compaore.pdf", addedAt: "2026-10-22T08:30:00.000Z" },
        note: "Born at CHU Yalgado Ouédraogo",
      }),
      dep("dep-12", "emp-salimata", "Ange Zongo", "child", "2014-07-19"),
      dep("dep-13", "emp-salimata", "Habibou Zongo", "other", undefined, { note: "Her mother, lives with the family" }),
      dep("dep-14", "emp-salimata", "Hamidou Zongo", "spouse", "1986-03-08", { countsForIuts: false, note: "HR decision: not counted for IUTS" }),
      dep("dep-15", "emp-rasmata", "Josué Ilboudo", "child", "2024-12-05"),
    ],
    policies: seedPolicies(),
    // Company equipment: what each person holds, plus stock and repairs.
    assets: [
      asset("as-1", "Laptop", "Dell Latitude 5440", "SN DL5440-7Q2K9", "emp-me", "2023-09-01", "Good", 650_000, "2023-08-20"),
      asset("as-2", "Phone", "Samsung Galaxy A35", "IMEI ···4417", "emp-me", "2025-02-10", "Good", 220_000, "2025-02-01"),
      asset("as-3", "Vehicle", "Toyota Hilux", "Plate 11 HM 4521", "emp-issouf", "2022-05-02", "Fair", 18_500_000, "2022-04-15"),
      asset("as-4", "Laptop", "HP EliteBook 840", "SN 5CG3301XZT", "emp-boukary", "2021-06-14", "Good", 720_000, "2021-06-01"),
      asset("as-5", "Motorbike", "Yamaha Crypton 115", "Plate 11 MK 0873", "emp-ousmane", "2025-11-17", "Good", 750_000, "2025-11-10"),
      asset("as-6", "Phone", "Tecno Spark 20", "IMEI ···9021", "emp-ousmane", "2025-11-17", "New", 95_000, "2025-11-10"),
      asset("as-7", "Tablet", "Lenovo Tab M10", "SN HA1K22QF", "emp-rasmata", "2026-09-01", "New", 160_000, "2026-08-25"),
      asset("as-8", "Laptop", "Dell Latitude 3540", "SN DL3540-2M8P1", null, undefined, "New", 480_000, "2026-10-05"),
      {
        ...asset("as-9", "Laptop", "Apple MacBook Air 13", "SN C02FK3ZBQ6L4", null, undefined, "Damaged", 900_000, "2024-03-12"),
        status: "in-repair",
        issue: { note: "Cracked screen, sent to the repair shop on Oct 20", reportedAt: "2026-10-18T10:00:00.000Z" },
      },
    ],
  };
}

const OUSMANE_FIXED_TERMS: FixedTermContract[] = [
  {
    id: "ft-ousmane-1",
    kind: "contract",
    from: "2025-11-17",
    to: "2026-01-31",
    signedOn: "2025-11-12",
    documentName: "CDD Kaboré – fêtes 2025.pdf",
    exemption: "activity-peak",
    exemptionNote: "Extra sales staff for the year-end season",
  },
  { id: "ft-ousmane-2", kind: "contract", from: "2026-02-01", to: "2026-06-30", signedOn: "2026-01-26", documentName: "CDD Kaboré 2026.pdf" },
  { id: "ft-ousmane-3", kind: "renewal", from: "2026-07-01", to: "2026-12-31", signedOn: "2026-06-22", documentName: "Avenant de renouvellement Kaboré.pdf" },
];

function emp(
  id: string,
  name: string,
  jobTitle: string,
  department: string,
  manager: string,
  location: string,
  startDate: string,
  contract: Employee["contract"],
  monthlySalary: number,
  extra: Partial<Employee> = {},
): Employee {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ /g, ".");
  const n = id.length * 7919 + name.length * 104_729;
  return {
    id,
    name,
    initials: name
      .split(" ")
      .map((w) => w[0])
      .join("")
      .slice(0, 2),
    email: `${slug}@example.com`,
    phone: `+226 70 ${String(n % 100).padStart(2, "0")} ${String((n >> 3) % 100).padStart(2, "0")} ${String((n >> 6) % 100).padStart(2, "0")}`,
    jobTitle,
    department,
    manager,
    location,
    startDate,
    contract,
    monthlySalary,
    cnssNumber: `BF-${startDate.slice(0, 4)}-${String(n % 100_000).padStart(5, "0")}`,
    // Set from the family register by createSeed
    dependents: 0,
    carryoverDays: 0,
    ...extra,
  };
}

function dep(
  id: string,
  employeeId: string,
  fullName: string,
  relationship: Dependent["relationship"],
  birthDate: string | undefined,
  extra: Partial<Dependent> = {},
): Dependent {
  return {
    id,
    employeeId,
    fullName,
    relationship,
    birthDate,
    status: "approved",
    countsForIuts: true,
    healthCover: true,
    declaredBy: "hr",
    declaredAt: "2026-01-05T09:00:00.000Z",
    decidedAt: "2026-01-05T09:00:00.000Z",
    ...extra,
  };
}

function asset(
  id: string,
  category: Asset["category"],
  name: string,
  identifier: string,
  employeeId: string | null,
  assignedOn: string | undefined,
  condition: Asset["condition"],
  value: number,
  purchasedOn: string,
): Asset {
  return { id, category, name, identifier, employeeId, assignedOn, status: employeeId ? "in-use" : "in-stock", condition, value, purchasedOn };
}

function teamReq(
  id: string,
  employeeId: string,
  status: TeamRequest["status"],
  type: TeamRequest["type"],
  from: string,
  to: string,
  days: number,
  notes: string,
  submitted: string,
): TeamRequest {
  return {
    id,
    employeeId,
    status,
    type,
    duration: days === 1 ? "1 day" : `${days} days`,
    days,
    from,
    to,
    allDay: true,
    notes,
    submittedAt: `${submitted}T09:00:00.000Z`,
  };
}
