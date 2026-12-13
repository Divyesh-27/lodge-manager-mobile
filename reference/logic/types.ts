// Room Types - EXACT as per original software
export interface Room {
  roomNo: string;
  category: 'AC' | 'Air Cooled' | 'Hall' | string;
  bedType: string;
  rent: number;
  roomName?: string;
  roomType?: string;
  floor?: string;
  description?: string;
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | string;
}

// ============================================================
// SEASON / RATE MODES
// ============================================================
// `Room.rent` is always the Normal-mode rate. Rates for other modes live in
// the store (`roomModeRates`), and each booking keeps a snapshot of the rates
// it was created with (`bookingRateSnapshots`) so later mode or rate changes
// never alter existing bookings, bills, history or revenue.
export interface RateMode {
  id: string;
  name: string;
}

/** modeId -> roomNo -> per-night rate. A missing entry means "use the Normal rate". */
export type RoomModeRates = Record<string, Record<string, number>>;

export interface BookingRateSnapshot {
  modeId: string;
  modeName: string;
  /** roomNo -> per-night rate locked in when the booking was created */
  rates: Record<string, number>;
  /**
   * Nights priced differently from `rates` (weekend or rate period):
   * "YYYY-MM-DD" (the night's date) -> roomNo -> rate. Absent on older bookings.
   */
  nights?: Record<string, Record<string, number>>;
  created_at: string;
}

/**
 * Automatic pricing by date. 'weekend': Saturday and Sunday nights use modeId.
 * 'period': nights from startDate to endDate (inclusive, YYYY-MM-DD) use
 * modeId. A period beats the weekend rule.
 */
export interface RateRule {
  id: string;
  kind: 'weekend' | 'period';
  name?: string;
  modeId: string;
  startDate?: string;
  endDate?: string;
  isActive: boolean;
}

export type RoomStatusType = 'available' | 'occupied' | 'reserved' | 'cleaning' | 'maintenance';

export interface ExtraCharge {
  desc: string;
  amt: number;
}

// Advance Payment Entry
export interface AdvancePayment {
  receiptId: string;
  date: string;
  amount: number;
  payMode: 'Cash' | 'UPI' | 'Card' | 'Other';
  note?: string;
}

// --- BOOKING INTERFACE (Fixed) ---
export interface Booking {
  id: string;
  billNo: number; // Day-wise bill number
  billDate: string; // Date for bill number reset
  guestName: string;
  mobile: string;
  address: string;
  persons: string;
  /** Adults and children (14 Dec 2026). `persons` keeps the total for old bills. */
  adults?: number;
  children?: number;
  age: string;
  coming: string;
  going: string;
  checkIn: string;
  days: number;
  roomNos: string[];
  advance: number; // Total advance (sum of all advance payments)
  advancePayments: AdvancePayment[]; // Multiple advance entries
  payMode: string;
  extras: ExtraCharge[];
  discount: number;
  isReservation?: boolean;

  // --- NEW FIELDS ADDED ---
  carNo?: string;
  carModel?: string;
  occupation?: string;
  identityProofType?: string; // e.g. Aadhaar Card, Driving Licence, PAN Card, Election Card (Voter ID), Passport
  otherPersons?: string; // <--- This is the new field we added
  discountNote?: string; // Reason for the discount
  discountReason?: string; // Dropdown reason
  showDiscountOnInvoice?: boolean; // Toggle to show/hide discount line on invoice
  enableGstInvoice?: boolean; // Toggle for GST invoice
  customerGstin?: string; // <--- ADDED: Customer GSTIN
  invoiceHtml?: string; // Stored invoice HTML for History viewing
  
  // Images (Base64 Strings)
  identityProof?: string; 
  identityProofUrl?: string;
  digitalSignature?: string;
  digitalSignatureUrl?: string;

  // --- GST FIELDS ---
  gst_rate?: number;
  cgst_amount?: number;
  sgst_amount?: number;
  total_gst?: number;
  grand_total_with_gst?: number;

  // --- SYNC ENGINE FIELDS ---
  checkoutDate?: string;
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | string;
  /** "HM-0042" once a requested booking's advance is received (13 Dec 2026). */
  bookingNo?: string;
  /** A requested booking holds its room until this time (ISO) unless the advance comes in. */
  holdUntil?: string;
  /** The booking request (link) this booking came from. */
  requestId?: string;
}

export interface HistoryRecord extends Booking {
  checkoutDate: string;
  finalAmount: number;
  totalPaid: number;
}

// ============================================================
// STAFF & PAYROLL MODULE TYPES (Desktop & Sync Ready)
// ============================================================
export interface StaffRole {
  id: string; // UUID
  name: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface Shift {
  id: string; // UUID
  name: string;
  startTime?: string;
  endTime?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface Employee {
  id: string; // UUID
  name: string;
  roleId: string;
  shiftId: string;
  monthlySalary: number;
  joiningDate: string; // YYYY-MM-DD
  status: 'active' | 'inactive';
  phone?: string;
  address?: string;
  aadhaarLast4?: string; // Only last 4 digits stored in JSON
  lastWorkingDate?: string; // YYYY-MM-DD for inactive employees
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface AttendanceRecord {
  id: string; // UUID
  employeeId: string;
  date: string; // YYYY-MM-DD
  /** Present | Absent | Half Day. Paid/Unpaid Leave are legacy values kept only for old records. */
  status: 'Present' | 'Absent' | 'Half Day' | 'Paid Leave' | 'Unpaid Leave';
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface SalaryAdvance {
  id: string; // UUID
  employeeId: string;
  amount: number;
  deducted_amount: number; // Tracker for how much has been deducted
  date: string; // YYYY-MM-DD (legacy / display)
  transactionDate?: string; // YYYY-MM-DD (decides the cycle)
  status?: 'Open' | 'Settled' | 'Voided' | 'Written off';
  payoutId?: string | null; // payout that settled (used) this record
  reason?: string;
  /** 'debt' = negative payable carried to the next cycle (shown as "Debt"). */
  kind?: 'advance' | 'debt';
  /** Payout that created this debt. Reversing it voids the debt. */
  sourcePayoutId?: string | null;
  /** 0-based index of the cycle whose payout created this debt. */
  debtFromCycleIndex?: number;
  /** Final-settlement shortfall: money the (former) employee still owes. Never forgiven silently. */
  owedByEmployee?: boolean;
  /** Recoveries / write-off of an owed debt, each with a reason. */
  resolutions?: Array<{ type: 'Recovered' | 'Written off'; amount: number; reason: string; at: string; by: string }>;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface BorrowRecord {
  id: string; // UUID
  employeeId: string;
  amount: number;
  repaid_amount: number; // Tracker for how much has been repaid
  status: 'outstanding' | 'partially_repaid' | 'settled' | 'Voided';
  date: string; // YYYY-MM-DD (legacy / display)
  transactionDate?: string; // YYYY-MM-DD (decides the cycle)
  payoutId?: string | null;
  reason?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface SalaryAdjustment {
  id: string; // UUID
  employeeId: string;
  cycleId?: string;
  amount: number; // Signed (+ or - in rupees)
  reason: string;
  type: 'manual' | 'auto_attendance_change' | 'late_advance';
  status: 'Open' | 'Applied' | 'Voided';
  payoutId?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface SalaryPayment {
  id: string; // UUID
  employeeId: string;
  month: string; // YYYY-MM (legacy compatibility)
  slipNumber?: string; // e.g. SLIP-2026-0001
  cycleStart?: string; // YYYY-MM-DD
  cycleEnd?: string;   // YYYY-MM-DD
  cycleDays?: number;
  salaryUsed?: number;
  perDay?: number;
  gross: number; // Monthly gross salary
  presentDays?: number;
  absentDays?: number;
  paidLeaveDays?: number;
  unpaidLeaveDays?: number;
  notMarkedDays?: number;
  halfDays?: number;
  deductedDates?: Array<{ date: string; type: 'Absent' | 'Half Day' | 'Unpaid Leave'; amount: number }>;
  /** 30 for slips on the 30-day basis; missing on older slips (per-day = salary / cycle days). */
  payBasisDays?: number;
  /** Debts deducted on this slip, e.g. "Debt carried forward from cycle #3". */
  debtInLines?: Array<{ id: string; label: string; amount: number }>;
  /** Signed payable before paying out (negative = debt carried forward). */
  payableAmount?: number;
  /** Transition cycle after a joining-date change (paid by days). */
  isTransitionCycle?: boolean;
  attendanceDeduction?: number;
  earnedAmount?: number;
  advance_deducted: number;
  carriedForwardAdvanceIn?: number;
  carriedForwardAdvanceOut?: number;
  borrow_deducted: number;
  borrowRecoveries?: Array<{ borrowId: string; amount: number; reason?: string }>;
  adjustmentsTotal?: number;
  adjustmentsApplied?: Array<{ id: string; amount: number; reason: string }>;
  net_paid: number;
  paid_on: string; // YYYY-MM-DD
  payment_ref?: string; // Check / UPI / Cash reference note
  note?: string;
  status?: 'Paid' | 'Reversed';
  reversed_at?: string | null;
  reversed_reason?: string | null;
  isLegacy?: boolean;
  isFinalSettlement?: boolean;
  lastWorkingDate?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

/** Audit trail for money owed by employees (created, recovered, written off). */
export interface SalaryAuditEntry {
  id: string;
  at: string; // ISO timestamp
  by: string; // username or 'master'
  employeeId: string;
  action: 'owed_debt_created' | 'owed_debt_recovered' | 'owed_debt_written_off' | 'joining_date_changed';
  recordId: string; // SalaryAdvance id of the owed debt
  amount: number;
  balanceAfter: number;
  reason?: string;
}

export interface SalaryDeductionLedgerItem {
  id: string; // UUID
  salaryPaymentId: string; // References SalaryPayment.id
  targetType: 'advance' | 'borrow';
  targetId: string; // References SalaryAdvance.id or BorrowRecord.id
  amount: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

// Legacy types (for backward compatibility during migration)
export interface Staff {
  name: string;
  role: string;
  salary: number;
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | string;
}

export interface StaffLog {
  date: string;
  staff: string;
  type: 'Advance' | 'Salary' | 'Bonus' | 'Deduction';
  amount: number;
  msg: string;
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | 'cloud';
}

export interface RoomHold {
  id: string;
  room_no: string;
  device_id: string;
  expires_at: string;
  status: 'active' | 'released' | 'converted';
}

export type SectionType = 'dashboard' | 'registration' | 'billing' | 'calendar' | 'room-cards' | 'history' | 'revenue' | 'admin' | 'staff' | 'online';

/**
 * Data handed to New Registration. Guest fields come from "New Booking (Same
 * Guest)"; roomNos/checkIn/isReservation/returnTo come from a Room Cards card.
 */
export type RegistrationPrefill = Partial<Booking> & { returnTo?: SectionType };

export interface InvoiceSettings {
  id?: string;
  gst_enabled: boolean;
  gst_number: string;
  
  // Slab 1: Below limit
  slab1_limit: number;
  slab1_gst: number;
  slab1_cgst: number;
  slab1_sgst: number;
  
  // Slab 2: From - To
  slab2_from: number;
  slab2_to: number;
  slab2_gst: number;
  slab2_cgst: number;
  slab2_sgst: number;
  
  // Slab 3: Above from
  slab3_from: number;
  slab3_gst: number;
  slab3_cgst: number;
  slab3_sgst: number;
  
  // Display toggles
  show_gstin_advance: boolean;
  show_gstin_final: boolean;
  show_breakup_advance: boolean;
  show_breakup_final: boolean;

  hotel_name?: string;
  hotel_address?: string;
  hotel_phone?: string;

  custom_bed_types?: string[];
  custom_categories?: string[];
  ac_to_non_ac_discount_rates?: AcToNonAcDiscountRate[];
  
  updated_at?: string;
}

export interface AcToNonAcDiscountRate {
  rent: number;
  discount: number;
}

export const DEFAULT_AC_TO_NON_AC_DISCOUNT_RATES: AcToNonAcDiscountRate[] = [
  { rent: 1600, discount: 400 },
  { rent: 2500, discount: 500 },
  { rent: 3500, discount: 1000 },
];

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = {
  id: 'default-settings',
  gst_enabled: true,
  gst_number: "27AAAAA0000A1Z5",
  slab1_limit: 1000,
  slab1_gst: 0,
  slab1_cgst: 0,
  slab1_sgst: 0,
  slab2_from: 1001,
  slab2_to: 7500,
  slab2_gst: 5,
  slab2_cgst: 2.5,
  slab2_sgst: 2.5,
  slab3_from: 7501,
  slab3_gst: 18,
  slab3_cgst: 9,
  slab3_sgst: 9,
  show_gstin_advance: true,
  show_gstin_final: true,
  show_breakup_advance: false,
  show_breakup_final: true,
  custom_bed_types: ['Single Bed', 'Double Bed', 'Triple Bed', '4 Bed', '5 Bed', '6 Bed'],
  custom_categories: ['AC', 'Air Cooled', 'Hall', 'Suite', 'Deluxe', 'Dormitory', 'Family Room', 'VIP Room'],
  ac_to_non_ac_discount_rates: DEFAULT_AC_TO_NON_AC_DISCOUNT_RATES,
};

// --- APP USERS & ROLES ---
export interface AppRole {
  id: string;
  name: string;
  permissions: SectionType[];
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | string;
}

export interface AppUser {
  id: string;
  fullName: string;
  username: string;
  passwordHash: string;
  roleId: string;
  status: 'active' | 'disabled';
  updated_at?: string;
  version?: number;
  source?: 'desktop' | 'mobile' | string;
}

declare global {
  interface Window {
    electronAPI?: {
      get: (key: string) => Promise<any>;
      set: (key: string, value: any) => Promise<void>;
      delete: (key: string) => Promise<void>;
      createBackup?: () => Promise<{ success: boolean; path?: string; error?: string }>;
      restoreBackup?: (path: string) => Promise<{ success: boolean; error?: string }>;
      vaultStatus: () => Promise<{ initialized: boolean; unlocked: boolean; lockedUntil?: number }>;
      vaultSetup: (password: string) => Promise<{ success: boolean; error?: string }>;
      vaultUnlock: (password: string) => Promise<{ success: boolean; error?: string; lockedUntil?: number }>;
      vaultLock: () => Promise<{ success: boolean }>;
      vaultSave: (recordId: string, data: any) => Promise<{ success: boolean; error?: string }>;
      vaultGet: (recordId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
      vaultDelete: (recordId: string) => Promise<{ success: boolean; error?: string }>;
      pdfGenerate?: (filename: string, htmlContent: string) => Promise<boolean>;
      pdfSaveAs?: (defaultFilename: string, htmlContent: string) => Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }>;
      pdfOpen?: (filename: string) => Promise<boolean>;
      refocusWindow?: () => void;
      printPreview?: (htmlContent: string) => Promise<boolean>;
      checkForUpdates?: () => Promise<{ success: boolean; version?: string; error?: string }>;
      installUpdate?: () => void;
      onUpdateChecking?: (cb: () => void) => void;
      onUpdateAvailable?: (cb: (info: { version: string; releaseDate?: string }) => void) => void;
      onUpdateNotAvailable?: (cb: (info: { version: string }) => void) => void;
      onUpdateDownloadProgress?: (cb: (progress: { percent: number; bytesPerSecond: number; transferred: number; total: number }) => void) => void;
      onUpdateDownloaded?: (cb: (info: { version: string; releaseDate?: string }) => void) => void;
      onUpdateError?: (cb: (err: { message: string }) => void) => void;
      removeUpdateListeners?: () => void;
      [key: string]: any;
    };
  }
}