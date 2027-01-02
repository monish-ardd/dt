import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStableAlertId,
  computeGpsState,
  computeScannerState,
  evaluateTripBoarding,
  exportRowsToCsv,
  filterNotificationsForUser,
  isDuplicateRfidUid,
  normalizeRfidUid,
  validateGpsTelemetry,
} from './safetyRules';
import type { AppNotification, BoardingRecord, BusTrip, HardwareDevice, Student } from '../types';

const nowIso = '2026-11-26T10:00:00.000Z';
const nowMs = Date.parse(nowIso);

test('normalizeRfidUid standardizes hex strings and rejects invalid cards', () => {
  assert.equal(normalizeRfidUid('04 a3 2b 1c'), '04:A3:2B:1C');
  assert.equal(normalizeRfidUid('04-a3-2b-1c-99-00-01'), '04:A3:2B:1C:99:00:01');
  assert.throws(() => normalizeRfidUid('ZZZZ'));
  assert.throws(() => normalizeRfidUid('04A3')); // too short (<4 bytes)
});

test('isDuplicateRfidUid detects duplicates across normalized formats', () => {
  const students = [
    { id: 'stu_1', rfidUid: '04:A3:2B:1C' },
    { id: 'stu_2', rfidUid: 'AA:BB:CC:DD' },
  ];
  assert.equal(isDuplicateRfidUid('04a32b1c', students), true);
  assert.equal(isDuplicateRfidUid('04a32b1c', students, 'stu_1'), false);
  assert.equal(isDuplicateRfidUid('11:22:33:44', students), false);
});

test('computeScannerState respects heartbeat timeout strictly', () => {
  assert.equal(computeScannerState(undefined, 30, nowMs), 'SCANNER DISCONNECTED');
  assert.equal(computeScannerState('2026-11-26T09:59:40.000Z', 30, nowMs), 'SCANNER CONNECTED');
  assert.equal(computeScannerState('2026-11-26T09:59:20.000Z', 30, nowMs), 'SCANNER DISCONNECTED');
});

test('validateGpsTelemetry and computeGpsState never fake unavailable GPS', () => {
  assert.equal(validateGpsTelemetry({ gpsFix: false, latitude: 12.9, longitude: 77.5 }), false);
  assert.equal(validateGpsTelemetry({ latitude: 0, longitude: 0, satellites: 5 }), false);
  assert.equal(validateGpsTelemetry({ latitude: 12.9716, longitude: 77.5946, satellites: 6, gpsFix: true }), true);
  assert.equal(
    computeGpsState({ status: 'GPS UNAVAILABLE', updatedAt: nowIso }, 60, nowMs),
    'GPS UNAVAILABLE'
  );
  assert.equal(
    computeGpsState(
      { status: 'GPS ACTIVE', latitude: 12.9716, longitude: 77.5946, updatedAt: '2026-11-26T09:58:00.000Z' },
      60,
      nowMs
    ),
    'GPS UNAVAILABLE'
  );
});

test('evaluateTripBoarding never marks VERIFIED without a real BoardingRecord', () => {
  const students: Student[] = [
    {
      id: 'stu_1',
      name: 'Aarav Sharma',
      admissionNumber: 'ADM-101',
      rollNumber: '1',
      studentClass: '8',
      section: 'A',
      parentName: 'Rohan Sharma',
      parentContact: '+1-555-0101',
      loginUsername: 'aarav101',
      assignedBusId: 'bus_1',
      assignedRouteId: 'route_1',
      boardingPoint: 'Oak Ridge Gate',
      rfidUid: '04:A3:2B:1C',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'stu_2',
      name: 'Maya Lin',
      admissionNumber: 'ADM-102',
      rollNumber: '2',
      studentClass: '8',
      section: 'A',
      parentName: 'Wei Lin',
      parentContact: '+1-555-0102',
      loginUsername: 'maya102',
      assignedBusId: 'bus_1',
      assignedRouteId: 'route_1',
      boardingPoint: 'Cedar Park',
      rfidUid: '11:22:33:44',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  const trip: BusTrip = {
    id: 'trip_1',
    busId: 'bus_1',
    routeId: 'route_1',
    tripDate: '2026-11-26',
    direction: 'morning_pickup',
    status: 'in_progress',
    boardingDeadline: '2026-11-26T09:50:00.000Z',
    deadlineEvaluated: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const connectedDevice: HardwareDevice = {
    id: 'esp32_bus_1',
    label: 'Bus 1 Reader',
    busId: 'bus_1',
    connectionStatus: 'SCANNER CONNECTED',
    lastSeenAt: '2026-11-26T09:59:50.000Z',
    registrationMode: false,
    updatedAt: nowIso,
  };
  const records: BoardingRecord[] = [
    {
      id: 'br_1',
      tripId: 'trip_1',
      busId: 'bus_1',
      studentId: 'stu_1',
      rfidUid: '04:A3:2B:1C',
      deviceId: 'esp32_bus_1',
      verificationStatus: 'VERIFIED',
      scannedAt: '2026-11-26T09:45:00.000Z',
    },
  ];

  const summary = evaluateTripBoarding(trip, students, records, connectedDevice, nowMs, 30);
  assert.equal(summary.verifiedCount, 1);
  assert.equal(summary.notYetVerifiedCount, 1);
  assert.equal(summary.deadlineReached, true);
  assert.equal(summary.evaluations[0].status, 'VERIFIED');
  assert.equal(summary.evaluations[1].status, 'NOT VERIFIED');
  assert.equal(summary.notYetVerifiedStudents[0].id, 'stu_2');

  // If scanner is disconnected and no records exist, status is SCANNER DISCONNECTED, never VERIFIED
  const disconnectedSummary = evaluateTripBoarding(trip, students, [], undefined, nowMs, 30);
  assert.equal(disconnectedSummary.verifiedCount, 0);
  assert.equal(disconnectedSummary.evaluations[0].status, 'SCANNER DISCONNECTED');
});

test('filterNotificationsForUser isolates student records and handles dismiss', () => {
  const notifications: AppNotification[] = [
    {
      id: 'n1',
      alertKey: 'k1',
      category: 'missing_student',
      title: 'Not yet verified',
      message: 'Student not scanned by deadline',
      sender: 'System',
      recipientType: 'student',
      recipientId: 'stu_1',
      busId: 'bus_1',
      priority: 'high',
      readBy: [],
      dismissedBy: ['user_admin'],
      resolvedStatus: 'unresolved',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'n2',
      alertKey: 'k2',
      category: 'bus_delay',
      title: 'Bus 2 delayed',
      message: '10 min delay',
      sender: 'Admin',
      recipientType: 'bus',
      recipientId: 'bus_2',
      busId: 'bus_2',
      priority: 'normal',
      readBy: [],
      dismissedBy: [],
      resolvedStatus: 'unresolved',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const student1Inbox = filterNotificationsForUser(notifications, {
    userId: 'user_stu_1',
    role: 'student',
    studentId: 'stu_1',
    assignedBusId: 'bus_1',
  });
  assert.equal(student1Inbox.length, 1);
  assert.equal(student1Inbox[0].id, 'n1');

  const student2Inbox = filterNotificationsForUser(notifications, {
    userId: 'user_stu_2',
    role: 'student',
    studentId: 'stu_2',
    assignedBusId: 'bus_2',
  });
  assert.equal(student2Inbox.length, 1);
  assert.equal(student2Inbox[0].id, 'n2');

  const adminActive = filterNotificationsForUser(notifications, {
    userId: 'user_admin',
    role: 'admin',
    includeDismissed: false,
  });
  assert.equal(adminActive.length, 1);

  const adminAll = filterNotificationsForUser(notifications, {
    userId: 'user_admin',
    role: 'admin',
    includeDismissed: true,
  });
  assert.equal(adminAll.length, 2);
});

test('buildStableAlertId and exportRowsToCsv sanitize safely', () => {
  assert.equal(buildStableAlertId('missing_student', 'trip-1:stu-1'), 'alert_missing_student_trip-1_stu-1');
  const csv = exportRowsToCsv(['Name', 'Note'], [['=CMD()', 'Safe "text"']]);
  assert.ok(csv.includes('"\'=CMD()"'));
  assert.ok(csv.includes('"Safe ""text"""'));
});
