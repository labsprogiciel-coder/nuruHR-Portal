import type { SickPayTier } from "./labour-code";
import type { Payslip } from "./payroll";

export type EventColor = "green" | "purple" | "cyan" | "orange" | "pink" | "blue";

/** Dates are local calendar days stored as "YYYY-MM-DD"; times are minutes from midnight. */
export type CalEvent = {
  id: string;
  title: string;
  date: string;
  start: number;
  end: number;
  allDay: boolean;
  color: EventColor;
  note?: string;
  location?: string;
  requestId?: string;
};

export type LeaveStatus = "approved" | "pending" | "declined" | "cancelled";

export type LeaveType =
  | "Annual leave"
  | "Sick"
  | "Family event"
  | "Maternity"
  | "Half-day leave"
  | "Personal"
  /** Unpaid leave to look after a child (art. 184) */
  | "Child care"
  /** Unpaid absence to assist a sick spouse (art. 109 point 15) */
  | "Spouse care"
  /** Unpaid authorised absence for training, an association or representing the country (art. 186) */
  | "Training or event"
  /** Unpaid leave for workers under eighteen (art. 180 al. 2) */
  | "Under-18 leave";

export type LeaveRequest = {
  id: string;
  status: LeaveStatus;
  type: LeaveType;
  /** Human label shown in the table, e.g. "2 days 4 hours" */
  duration: string;
  /** Days counted against the allowance */
  days: number;
  from: string;
  to: string;
  allDay: boolean;
  start?: number;
  end?: number;
  notes: string;
  submittedAt: string;
  /** Why it was declined, as HR wrote it for the employee */
  declineReason?: string;
  /** Maternity only: the expected due date (art. 169). Requests saved before v15 have none. */
  dueDate?: string;
  /** Maternity only: a doctor's certificate allows a start up to 2 weeks before the due date (art. 169 al. 2) */
  lateStartCertified?: boolean;
  /** Maternity only: 0 to 3 extra weeks for a certified illness from the pregnancy or the birth (art. 169) */
  extensionWeeks?: number;
  /** Maternity only: the day the child was born, recorded by HR */
  birthDate?: string;
  /** Child care only: the child is seriously ill, so up to a year and no notice needed (art. 184) */
  seriousIllness?: boolean;
  /**
   * Approved annual leave only: the day the leave allowance (allocation de congé, art. 194) was
   * paid, YYYY-MM-DD. Once recorded it is final: it is an entry of the pay register (art. 221).
   */
  allowancePaidOn?: string;
  /** Approved annual leave only: the leave allowance paid, in FCFA (see allowancePaidOn) */
  allowanceAmount?: number;
};

export type Holiday = {
  id: string;
  date: string;
  name: string;
  /** Islamic holidays: the date is confirmed by moon sighting and can move by a day */
  lunar?: boolean;
};

export type Profile = {
  name: string;
  email: string;
  initials: string;
  phone: string;
  jobTitle: string;
  department: string;
  manager: string;
  location: string;
  startDate: string;
  birthday: string;
  address: string;
  emergencyContact: string;
  bio: string;
};

export type Settings = {
  weekStartsOn: 0 | 1;
  timeFormat: "24h" | "12h";
  dayStartHour: number;
  /**
   * The signed-in user's own carried-over leave days (everyone else's is on their employee file).
   * Edited from their employee file. The yearly allowance moved to the leave policy in v17.
   */
  carryoverDays: number;
  showWeekends: boolean;
  emailNotifications: boolean;
  pushNotifications: boolean;
  weeklyDigest: boolean;
};

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  href?: string;
  /** The policy version whose publication it announces: undoing that publication withdraws it */
  policyId?: string;
};

export type DocCategory = "Contract" | "Payslip" | "Policy" | "Medical" | "Tax" | "Other";

export type DocumentFile = {
  id: string;
  name: string;
  category: DocCategory;
  size: number;
  uploadedAt: string;
  /** data: URL for files uploaded in this browser (small files only) */
  dataUrl?: string;
  starred?: boolean;
};

export type TimeEntry = {
  id: string;
  date: string;
  project: string;
  task: string;
  minutes: number;
  billable: boolean;
};

export type Timer = { running: boolean; startedAt: number | null; project: string; task: string };

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue";

export type InvoiceItem = { id: string; description: string; quantity: number; rate: number };

export type Invoice = {
  id: string;
  number: string;
  client: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  items: InvoiceItem[];
  notes: string;
  currency: string;
};

export type WithdrawalKind = "bank" | "paypal" | "wise" | "card";

export type WithdrawalMethod = {
  id: string;
  kind: WithdrawalKind;
  label: string;
  holder: string;
  /** Masked tail only, never a full number */
  last4: string;
  currency: string;
  isDefault: boolean;
  addedAt: string;
};

export type Benefit = {
  id: string;
  name: string;
  provider: string;
  category: "Health" | "Wellness" | "Learning" | "Financial" | "Lifestyle";
  description: string;
  budget: number;
  used: number;
  enrolled: boolean;
  renewsOn: string;
};

export type Workspace = { id: string; name: string };

export type Sex = "female" | "male";

/** CDI: permanent · CDD: fixed-term · Apprentice/Intern: training contracts */
export type ContractType = "CDI" | "CDD" | "Apprentice" | "Intern";

/**
 * Category for the trial length (art. 49): paid by the hour or day; staff; or manager, supervisor
 * or technician (cadre, agent de maîtrise, technicien et assimilés). Unrelated to `executive`.
 */
export type TrialCategory = "hourly" | "staff" | "supervisor";

/**
 * The cases art. 60 takes out of the art. 59 limits: a job of one day or less paid by the hour or
 * day; extra staff for a temporary rise in activity; replacing a worker whose contract is
 * suspended (art. 109); seasonal work; sectors where permanent contracts aren't usual.
 */
export type FixedTermExemption = "one-day" | "activity-peak" | "replacement" | "seasonal" | "sector";

/** One fixed-term contract (CDD) with this employer, or a renewal or extension of one (art. 59). */
export type FixedTermContract = {
  id: string;
  kind: "contract" | "renewal";
  /** First day, YYYY-MM-DD */
  from: string;
  /** Last day; undefined when the end isn't fixed in advance (art. 56, the art. 61 exception) */
  to?: string;
  /** The day it was signed: a CDD, renewal or extension must be in writing (art. 62) */
  signedOn?: string;
  /** The signed document, by file name only */
  documentName?: string;
  /** Not counted toward the art. 59 limits (art. 60) */
  exemption?: FixedTermExemption;
  exemptionNote?: string;
};

/**
 * An employee's HR file, as the admin sees it. The signed-in user is the employee with id
 * "emp-me": their identity comes from `profile` and their requests from `requests`.
 */
export type Employee = {
  id: string;
  name: string;
  initials: string;
  email: string;
  phone: string;
  jobTitle: string;
  department: string;
  manager: string;
  location: string;
  startDate: string;
  contract: ContractType;
  /**
   * CDD, apprentice and intern contracts end on this date. For a CDD it is the `to` of the latest
   * entry in `fixedTerms`; the store keeps the two in step, so don't set it apart from them.
   */
  contractEnd?: string;
  /** Fixed-term contracts and renewals with this employer, oldest first (art. 56–62) */
  fixedTerms?: FixedTermContract[];
  /** Not a national: the contract needs the labour inspectorate's visa (art. 63–66, 73) */
  nonNational?: boolean;
  /** The day the work visa was obtained (visa du contrat) */
  workVisaOn?: string;
  /** Last day of the trial period (période d'essai) */
  trialEnd?: string;
  /** Sets the longest trial allowed (art. 49); see labour-code.ts */
  category?: TrialCategory;
  /** The day the one written renewal of the trial was signed (art. 49) */
  trialRenewedOn?: string;
  /** Calendar days added to the trial for a suspension, agreed by both parties (art. 50) */
  trialExtensionDays?: number;
  /** Gross monthly salary in FCFA */
  monthlySalary: number;
  cnssNumber: string;
  /** Optional; used for the young-mother leave bonus (art. 182). Unknown means it doesn't apply. */
  sex?: Sex;
  /** Date of birth, YYYY-MM-DD; optional, used for the young-mother leave bonus (art. 182) */
  birthDate?: string;
  /**
   * How many dependents count for IUTS. Derived from the family register (`AppState.dependents`:
   * approved and marked "counts for IUTS"); the store recomputes it, so don't set it by hand.
   */
  dependents: number;
  carryoverDays: number;
  /** Executive staff (cadre): a smaller flat deduction for professional expenses in IUTS */
  executive?: boolean;
  /** Set once HR records that the person is leaving; they stay on file as a former employee */
  departure?: Departure;
  /** Allowances paid every month on top of the base salary, in FCFA */
  allowances?: Partial<Record<AllowanceKind, number>>;
  /** How their salary is paid, and the number or account it goes to */
  payout?: { method: PayoutMethod; account: string };
  /** How the breastfeeding breaks are taken, as agreed between the parties (art. 172) */
  breastfeedingArrangement?: string;
  /**
   * The days the hire and the departure were declared to the CNSS, YYYY-MM-DD (art. 432: within
   * 8 days). Absent on files saved before v16; the migration assumes those were declared.
   */
  cnssDeclarations?: { hire?: string; departure?: string };
};

export type PayoutMethod = "wave" | "orange-money" | "pi-spi" | "bank" | "cash";

export type AllowanceKind = "housing" | "transport" | "function" | "other";

/** What changes from one month to the next for one employee: entered by HR before validating. */
export type PayrollInput = {
  bonus?: number;
  /** Overtime hours paid at the first premium (+15%) */
  overtime15?: number;
  /** Overtime hours paid at the higher premium (+35%) */
  overtime35?: number;
  /** Days of unpaid absence */
  absenceDays?: number;
  note?: string;
};

/** Money lent against future salary, withheld in equal monthly instalments. */
export type Advance = {
  id: string;
  employeeId: string;
  amount: number;
  /** Day it was handed over, YYYY-MM-DD */
  date: string;
  /** Withheld from each payslip until repaid */
  installment: number;
  /** First month repaid, YYYY-MM */
  firstMonth: string;
  note?: string;
};

export type DepartureReason =
  | "Resignation"
  | "End of contract"
  | "Dismissal"
  | "Serious misconduct"
  | "Mutual agreement"
  | "Retirement"
  | "Other";

export type Departure = {
  /** Last day worked (YYYY-MM-DD); from the next day they count as a former employee */
  date: string;
  reason: DepartureReason;
  note?: string;
  recordedAt: string;
  /**
   * A CDI ended by the employer or the worker: how it was notified (art. 75). Absent on other
   * departures and on those recorded before it existed.
   */
  notice?: DepartureNotice;
};

/** The written notification of the end of a CDI (art. 75), as HR records it with the departure. */
export type DepartureNotice = {
  /** The day the notification was handed over; the notice runs from it (art. 75) */
  notifiedOn: string;
  /** Notified in writing (art. 75, 83) */
  inWriting: boolean;
  /** The reason is stated in the letter (art. 75, 83) */
  reasonStated: boolean;
  /** Dismissal only: the worker left before the end of the notice to take a new job (art. 77) */
  leftEarlyForNewJob?: boolean;
  /** The reason as written in the letter, used for the printed letter only */
  motive?: string;
  /**
   * The employee's category (art. 76) when the departure was recorded: it sets the notice length
   * and the art. 90 surcharge basis, so editing the category later doesn't rewrite them. Not set on
   * records made before it existed, or when the file had no category: the employee's current
   * category is used then, and none at all means staff, assumed (see noticeCategory in notice.ts).
   */
  category?: TrialCategory;
};

/** A month's payroll once HR has acted on it; months with no entry are drafts. */
export type PayrollRun = {
  month: string;
  status: "validated" | "paid";
  validatedAt: string;
  paidAt?: string;
  /** How the month was paid out: one entry per method used */
  payments?: { method: PayoutMethod; employees: number; total: number }[];
  /** Payslips frozen at validation, by employee id, so later raises don't rewrite a closed month */
  lines?: Record<string, Payslip>;
  /**
   * The policy version whose payroll rules the month was computed with, set at validation (0: the
   * statutory rules, no version published). Absent on months validated before policies were
   * versioned (v17).
   */
  rulesVersion?: number;
};

export type AssetCategory = "Laptop" | "Phone" | "Tablet" | "Vehicle" | "Motorbike" | "Other";

/** Company equipment. Unassigned assets (no employeeId) are in stock, or in repair. */
export type Asset = {
  id: string;
  category: AssetCategory;
  /** Make and model, e.g. "Dell Latitude 5440" */
  name: string;
  /** Serial number, IMEI or registration plate */
  identifier: string;
  employeeId: string | null;
  /** Date it was handed to the current holder */
  assignedOn?: string;
  status: "in-use" | "in-stock" | "in-repair";
  condition: "New" | "Good" | "Fair" | "Damaged";
  /** Purchase value in FCFA */
  value: number;
  purchasedOn: string;
  /** A problem the holder reported, waiting for the admin */
  issue?: { note: string; reportedAt: string };
};

export type DependentRelationship = "spouse" | "child" | "other";

/**
 * Someone in an employee's family register. HR adds them directly (approved), or the employee
 * declares them and HR approves or rejects. Whether they lower IUTS is HR's call per person.
 */
export type Dependent = {
  id: string;
  employeeId: string;
  fullName: string;
  relationship: DependentRelationship;
  /** YYYY-MM-DD; required for a child, optional otherwise */
  birthDate?: string;
  status: "declared" | "approved" | "rejected";
  /** HR's decision: counts toward the IUTS family reduction once approved */
  countsForIuts: boolean;
  /** Included in the company health cover */
  healthCover: boolean;
  /** Supporting document on file (birth or marriage certificate…), by name only */
  proof?: { fileName: string; addedAt: string };
  note?: string;
  declaredBy: "employee" | "hr";
  declaredAt: string;
  /** When HR approved or rejected it */
  decidedAt?: string;
  rejectReason?: string;
};

/** A colleague's leave request. The signed-in user's own requests live in `requests`. */
export type TeamRequest = LeaveRequest & { employeeId: string };

/** A company seniority step: `days` extra working days once `years` of service are completed. */
export type SeniorityStep = { years: number; days: number };

/** The leave rules a policy version sets (see policies.ts). */
export type LeavePolicy = {
  /** Paid leave per full year of service, in calendar days (art. 180: at least 30) */
  annualDays: number;
  /** The most days an employee's carry-over can be */
  carryoverMax: number;
  /** Company steps on top of the legal 20/25/30-year ones (art. 181); the larger bonus reached applies */
  seniorityExtra: SeniorityStep[];
  /** The five art. 113 bands, each at least the legal months */
  sickPayTiers: SickPayTier[];
};

export type ExemptRule = { share: number; cap: number };

/**
 * The payroll rules a policy version sets. Unlike PAYROLL_RULES, the last IUTS band's upper bound
 * is null (no upper bound), because Infinity doesn't survive JSON (it becomes null in storage).
 */
export type PayrollPolicy = {
  cnss: { ceiling: number; employee: number; employer: { pension: number; family: number; workAccidents: number } };
  iuts: {
    abatement: { staff: number; executive: number };
    /** [upper bound of the band in FCFA, or null for the last band; rate] */
    brackets: [number | null, number][];
    /** Reduction of the tax for 0, 1, 2, 3 and 4+ dependents */
    familyReduction: number[];
    exempt: { housing: ExemptRule; transport: ExemptRule; function: ExemptRule };
  };
  time: {
    monthlyHours: number;
    overtime: { first: number; beyond: number };
    /** Shown, not editable: unpaid days and sick days are priced at salary ÷ 30 everywhere */
    daysPerMonth: number;
  };
};

export type VerificationBlock = "cnss" | "iuts" | "time";

/** Who checked a payroll block against which text, and when. Metadata only: it changes no figure. */
export type Verification = { verified: boolean; by?: string; against?: string; on?: string };

export type PolicyRules = {
  leave: LeavePolicy;
  payroll: PayrollPolicy;
  verification: Record<VerificationBlock, Verification>;
};

export type PolicyStatus = "draft" | "pending" | "published" | "discarded";

/** One version of the company's rules. Only published versions apply (see rulesAt in policies.ts). */
export type PolicyVersion = {
  id: string;
  /** Global and increasing; a draft takes the next number */
  version: number;
  status: PolicyStatus;
  /** First day the rules apply, YYYY-MM-DD */
  effectiveFrom: string;
  rules: PolicyRules;
  /** Why the rules change, required to send for approval */
  reason?: string;
  preparedBy: string;
  /** The employee file of whoever prepared it (the signed-in user), so a later rename can't approve it */
  preparedById?: string;
  /** ISO timestamp */
  preparedAt: string;
  submittedAt?: string;
  approvedBy?: string;
  publishedAt?: string;
  /** Set when an approver sends it back to draft */
  declined?: { by: string; note: string; at: string };
};

export type AppState = {
  version: number;
  workspaceId: string;
  workspaces: Workspace[];
  events: CalEvent[];
  requests: LeaveRequest[];
  holidays: Holiday[];
  profile: Profile;
  settings: Settings;
  notifications: AppNotification[];
  documents: DocumentFile[];
  timeEntries: TimeEntry[];
  timer: Timer;
  invoices: Invoice[];
  withdrawalMethods: WithdrawalMethod[];
  benefits: Benefit[];
  team: Employee[];
  teamRequests: TeamRequest[];
  assets: Asset[];
  /** Keyed by month, "YYYY-MM" */
  payrollRuns: Record<string, PayrollRun>;
  /** Bonus, overtime and absence by month ("YYYY-MM"), then employee id */
  payrollInputs: Record<string, Record<string, PayrollInput>>;
  advances: Advance[];
  /** The family register: every employee's dependents */
  dependents: Dependent[];
  /** Every version of the company's leave and payroll rules, oldest first (v17) */
  policies: PolicyVersion[];
};
