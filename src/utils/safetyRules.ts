import type {
  AppNotification,
  BoardingRecord,
  BusTrip,
  GpsLocation,
  HardwareDevice,
  ScannerConnectionStatus,
  Student,
  StudentBoardingStatus,
  UserRole,
} from '../types';

export const RFID_UID_PATTERN = /^[A-F0-9:]+$/;

/**
 * Normalizes physical RC522 hex UID strings (e.g., "04 a3 2b 1c" or "04A32B1C")
 * into canonical colon-delimited uppercase bytes ("04:A3:2B:1C").
 * Throws if invalid length or characters.
 */
export function normalizeRfidUid(rawUid: string): string {
  const cleaned = rawUid.replace(/[\s:-]/g, '').toUpperCase();
  if (!/^[A-F0-9]+$/.test(cleaned)) {
    throw new Error('RFID UID must contain only hexadecimal characters (0-9, A-F).');
  }
  if (cleaned.length < 8 || cleaned.length > 20 || cleaned.length % 2 !== 0) {
    throw new Error('RC522 RFID UID must be 4 to 10 bytes (8 to 20 hex characters).');
  }
  const bytes: string[] = [];
  for (let i = 0; i < cleaned.length; i += 2) {
    bytes.push(cleaned.slice(i, i + 2));
  }
  return bytes.join(':');
}

export function isDuplicateRfidUid(
  uid: string,
  students: Pick<Student, 'id' | 'rfidUid'>[],
  excludeStudentId?: string
): boolean {
  let normalized: string;
  try {
    normalized = normalizeRfidUid(uid);
  } catch {
    return false;
  }
  return students.some(
    (s) => s.id !== excludeStudentId && s.rfidUid.toUpperCase() === normalized
  );
}

export function computeScannerState(
  lastSeenAt: string | undefined | null,
  timeoutSeconds: number,
  nowMs: number = Date.now()
): ScannerConnectionStatus {
  if (!lastSeenAt) return 'SCANNER DISCONNECTED';
  const lastMs = Date.parse(lastSeenAt);
  if (Number.isNaN(lastMs)) return 'SCANNER DISCONNECTED';
  const elapsedSec = (nowMs - lastMs) / 1000;
  return elapsedSec <= timeoutSeconds ? 'SCANNER CONNECTED' : 'SCANNER DISCONNECTED';
}

export function validateGpsTelemetry(payload: {
  latitude?: unknown;
  longitude?: unknown;
  satellites?: unknown;
  gpsFix?: unknown;
}): boolean {
  if (payload.gpsFix === false) return false;
  if (typeof payload.latitude !== 'number' || typeof payload.longitude !== 'number') {
    return false;
  }
  if (!Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude)) {
    return false;
  }
  if (payload.latitude < -90 || payload.latitude > 90) return false;
  if (payload.longitude < -180 || payload.longitude > 180) return false;
  if (payload.latitude === 0 && payload.longitude === 0) return false;
  if (typeof payload.satellites === 'number' && payload.satellites <= 0) return false;
  return true;
}

export function computeGpsState(
  gps: Pick<GpsLocation, 'status' | 'latitude' | 'longitude' | 'updatedAt'> | undefined,
  timeoutSeconds: number,
  nowMs: number = Date.now()
): 'GPS ACTIVE' | 'GPS UNAVAILABLE' {
  if (!gps || gps.status !== 'GPS ACTIVE') return 'GPS UNAVAILABLE';
  if (typeof gps.latitude !== 'number' || typeof gps.longitude !== 'number') {
    return 'GPS UNAVAILABLE';
  }
  const updatedMs = Date.parse(gps.updatedAt);
  if (Number.isNaN(updatedMs)) return 'GPS UNAVAILABLE';
  return (nowMs - updatedMs) / 1000 <= timeoutSeconds ? 'GPS ACTIVE' : 'GPS UNAVAILABLE';
}

export interface StudentTripEvaluation {
  student: Student;
  status: StudentBoardingStatus;
  boardingRecord?: BoardingRecord;
}

export interface TripBoardingSummary {
  totalAssigned: number;
  verifiedCount: number;
  notYetVerifiedCount: number;
  scannerStatus: ScannerConnectionStatus;
  evaluations: StudentTripEvaluation[];
  notYetVerifiedStudents: Student[];
  deadlineReached: boolean;
}

/**
 * Evaluates genuine hardware boarding verification for a trip.
 * CRITICAL RULE: Never returns VERIFIED unless a genuine BoardingRecord
 * with verificationStatus === 'VERIFIED' exists for the student & trip.
 */
export function evaluateTripBoarding(
  trip: BusTrip,
  assignedStudents: Student[],
  records: BoardingRecord[],
  device: HardwareDevice | undefined,
  nowMs: number = Date.now(),
  scannerTimeoutSeconds: number = 30
): TripBoardingSummary {
  const scannerStatus = computeScannerState(device?.lastSeenAt, scannerTimeoutSeconds, nowMs);
  const tripRecords = records.filter(
    (r) => r.tripId === trip.id && r.verificationStatus === 'VERIFIED'
  );
  const recordByStudent = new Map<string, BoardingRecord>();
  for (const r of tripRecords) {
    if (!recordByStudent.has(r.studentId)) {
      recordByStudent.set(r.studentId, r);
    }
  }

  const deadlineMs = Date.parse(trip.boardingDeadline);
  const deadlineReached = !Number.isNaN(deadlineMs) && nowMs >= deadlineMs;

  const evaluations: StudentTripEvaluation[] = assignedStudents.map((student) => {
    const rec = recordByStudent.get(student.id);
    if (rec) {
      return { student, status: 'VERIFIED', boardingRecord: rec };
    }
    if (scannerStatus === 'SCANNER DISCONNECTED') {
      return { student, status: 'SCANNER DISCONNECTED' };
    }
    if (trip.status === 'in_progress' && !deadlineReached) {
      return { student, status: 'WAITING FOR RFID SCAN' };
    }
    return { student, status: 'NOT VERIFIED' };
  });

  const notYetVerifiedStudents = evaluations
    .filter((e) => e.status !== 'VERIFIED')
    .map((e) => e.student);

  return {
    totalAssigned: assignedStudents.length,
    verifiedCount: evaluations.filter((e) => e.status === 'VERIFIED').length,
    notYetVerifiedCount: notYetVerifiedStudents.length,
    scannerStatus,
    evaluations,
    notYetVerifiedStudents,
    deadlineReached,
  };
}

export function buildStableAlertId(category: string, uniqueKey: string): string {
  const cleanCat = category.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanKey = uniqueKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `alert_${cleanCat}_${cleanKey}`.slice(0, 128);
}

export function filterNotificationsForUser(
  notifications: AppNotification[],
  params: {
    userId: string;
    role: UserRole;
    studentId?: string;
    assignedBusId?: string;
    includeDismissed?: boolean;
  }
): AppNotification[] {
  return notifications.filter((n) => {
    const isDismissedByMe = n.dismissedBy.includes(params.userId);
    if (!params.includeDismissed && isDismissedByMe) {
      return false;
    }
    if (params.role === 'admin') {
      return true;
    }
    if (n.recipientType === 'all') return true;
    if (params.role === 'driver') {
      if (n.recipientType === 'driver') {
        return n.recipientId === 'all' || n.recipientId === params.userId || (params.assignedBusId && n.busId === params.assignedBusId);
      }
      if (n.recipientType === 'bus') {
        return Boolean(params.assignedBusId && n.recipientId === params.assignedBusId);
      }
      return false;
    }
    // Student isolation: only notifications addressed to all, their bus, or their own studentId/userId
    if (n.recipientType === 'student') {
      return n.recipientId === params.studentId || n.recipientId === params.userId;
    }
    if (n.recipientType === 'bus') {
      return Boolean(params.assignedBusId && n.recipientId === params.assignedBusId);
    }
    return false;
  });
}

export function sanitizeCsvCell(value: string | number | boolean | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  // Prevent spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function exportRowsToCsv(headers: string[], rows: (string | number | boolean | undefined | null)[][]): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}
