import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import type {
  AlertHistoryEntry,
  AppNotification,
  AppStateSnapshot,
  BoardingRecord,
  Bus,
  BusTrip,
  Driver,
  HardwareDevice,
  MobileDeviceLocation,
  Route,
  SimulatedScanRecord,
  Student,
} from './src/types';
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
} from './src/utils/safetyRules';
import { hashScryptSecret, signSessionToken, verifyScryptSecret, verifySessionToken, type SessionTokenPayload } from './server/auth';
import { runtimeStore } from './server/store';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const BOOTSTRAPPED_ADMIN_EMAIL = 'monishd885@gmail.com';

interface AuthenticatedRequest extends Request {
  session?: SessionTokenPayload;
}

// SSE client registry for real-time dashboard streaming
const sseClients = new Map<string, { res: Response; session: SessionTokenPayload }>();

function broadcastSseEvent(eventName: string, payload: unknown, busIdScope?: string, studentIdScope?: string, adminOnly = false) {
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  const db = runtimeStore.getDb();

  for (const [, client] of sseClients) {
    const { role, userId } = client.session;
    if (adminOnly && role !== 'admin') continue;

    let liveBusId = client.session.assignedBusId;
    let liveStudentId = client.session.studentId;
    if (role === 'student') {
      const stu = db.students.find((s) => s.id === client.session.studentId || s.userId === userId);
      if (stu) {
        liveBusId = stu.assignedBusId;
        liveStudentId = stu.id;
      }
      if (studentIdScope && liveStudentId !== studentIdScope) continue;
      if (!studentIdScope && busIdScope && liveBusId !== busIdScope) continue;
    } else if (role === 'driver') {
      const drv = db.drivers.find((d) => d.id === client.session.driverId || d.userId === userId);
      if (drv) {
        liveBusId = drv.assignedBusId;
      }
      if (busIdScope && liveBusId !== busIdScope) continue;
    }

    try {
      client.res.write(serialized);
    } catch {
      // Closed socket cleaned up on 'close'
    }
  }
}

function getFilteredSnapshotForSession(session: SessionTokenPayload): AppStateSnapshot {
  const db = runtimeStore.getDb();
  const nowMs = Date.now();

  // Refresh dynamic timeout states without inventing fake scans or fake GPS
  const devices: HardwareDevice[] = db.devices.map((d) => ({
    ...d,
    connectionStatus: computeScannerState(d.lastSeenAt, db.settings.scannerTimeoutSeconds, nowMs),
  }));

  const gpsLocations = db.gpsLocations.map((g) => ({
    ...g,
    status: computeGpsState(g, db.settings.gpsTimeoutSeconds, nowMs),
  }));

  const mobileCutoffMs = nowMs - 5 * 60 * 1000;
  const activeMobileLocations = (db.mobileLocations || []).filter((m) => {
    const t = Date.parse(m.updatedAt);
    return !Number.isNaN(t) && t >= mobileCutoffMs;
  });

  if (session.role === 'admin') {
    return {
      isDevelopmentEnvironment: db.isDevelopmentEnvironment,
      students: db.students,
      buses: db.buses,
      drivers: db.drivers,
      routes: db.routes,
      rfidCards: db.rfidCards,
      devices,
      deviceLogs: db.deviceLogs.slice(-100),
      trips: db.trips,
      boardingRecords: db.boardingRecords,
      simulatedScans: db.simulatedScans.slice(0, 50),
      gpsLocations,
      mobileLocations: activeMobileLocations,
      notifications: db.notifications,
      alertHistory: db.alertHistory.slice(-200),
      settings: db.settings,
    };
  }

  if (session.role === 'driver') {
    const driverRec = db.drivers.find((d) => d.id === session.driverId || d.userId === session.userId);
    const busId = driverRec?.assignedBusId ?? session.assignedBusId ?? '';
    const bus = db.buses.find((b) => b.id === busId);
    const routeId = bus?.routeId || '';
    return {
      isDevelopmentEnvironment: db.isDevelopmentEnvironment,
      students: db.students.filter((s) => s.assignedBusId === busId),
      buses: bus ? [bus] : [],
      drivers: db.drivers.filter((d) => d.id === session.driverId || d.assignedBusId === busId),
      routes: db.routes.filter((r) => r.id === routeId),
      rfidCards: [],
      devices: devices.filter((d) => d.busId === busId),
      deviceLogs: db.deviceLogs.filter((l) => l.busId === busId).slice(-50),
      trips: db.trips.filter((t) => t.busId === busId),
      boardingRecords: db.boardingRecords.filter((r) => r.busId === busId),
      simulatedScans: db.simulatedScans.filter((s) => !s.busId || s.busId === busId).slice(0, 30),
      gpsLocations: gpsLocations.filter((g) => g.busId === busId),
      mobileLocations: activeMobileLocations.filter(
        (m) => m.userId === session.userId || m.role === 'admin' || m.busId === busId
      ),
      notifications: filterNotificationsForUser(db.notifications, {
        userId: session.userId,
        role: 'driver',
        assignedBusId: busId,
        includeDismissed: true,
      }),
      alertHistory: [],
      settings: db.settings,
    };
  }

  // Student isolation: strictly ONLY their own student record, assigned bus/route, own boarding records, and eligible notifications
  const student = db.students.find((s) => s.id === session.studentId || s.userId === session.userId);
  const busId = student?.assignedBusId || session.assignedBusId || '';
  const routeId = student?.assignedRouteId || '';

  return {
    isDevelopmentEnvironment: db.isDevelopmentEnvironment,
    students: student ? [student] : [],
    buses: db.buses.filter((b) => b.id === busId),
    drivers: [],
    routes: db.routes.filter((r) => r.id === routeId),
    rfidCards: [],
    devices: devices.filter((d) => d.busId === busId),
    deviceLogs: [],
    trips: db.trips.filter((t) => t.busId === busId),
    boardingRecords: student ? db.boardingRecords.filter((r) => r.studentId === student.id) : [],
    simulatedScans: [],
    gpsLocations: gpsLocations.filter((g) => g.busId === busId),
    mobileLocations: activeMobileLocations.filter(
      (m) =>
        m.userId === session.userId ||
        (Boolean(busId) && m.busId === busId && (m.role === 'driver' || m.role === 'admin'))
    ),
    notifications: filterNotificationsForUser(db.notifications, {
      userId: session.userId,
      role: 'student',
      studentId: student?.id,
      assignedBusId: busId,
      includeDismissed: true,
    }),
    alertHistory: [],
    settings: db.settings,
  };
}

function requireAuth(allowedRoles?: ('admin' | 'student' | 'driver')[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const payload = verifySessionToken(rawToken);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }
    if (allowedRoles && !allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient role privileges.' });
      return;
    }
    req.session = payload;
    next();
  };
}

function authenticateEsp32Device(req: Request, res: Response): HardwareDevice | null {
  const deviceId = String(req.headers['x-device-id'] || '').trim();
  const deviceSecret = String(req.headers['x-device-secret'] || '').trim();

  if (!deviceId || !deviceSecret) {
    res.status(401).json({ error: 'Missing x-device-id or x-device-secret header.' });
    return null;
  }

  const db = runtimeStore.getDb();
  const device = db.devices.find((d) => d.id === deviceId);
  const secretRec = db.deviceSecrets.find((s) => s.deviceId === deviceId);

  if (!device || !secretRec || !verifyScryptSecret(deviceSecret, secretRec.secretHash)) {
    res.status(403).json({ error: 'Device authentication failed.' });
    return null;
  }

  return device;
}

function evaluateMissingStudentsForTrip(trip: BusTrip, actorUid: string, actorRole: 'admin' | 'driver' | 'system') {
  const db = runtimeStore.getDb();
  const now = new Date().toISOString();
  const assignedStudents = db.students.filter((s) => s.assignedBusId === trip.busId);
  const device = db.devices.find((d) => d.busId === trip.busId);
  const summary = evaluateTripBoarding(
    trip,
    assignedStudents,
    db.boardingRecords,
    device,
    Date.now(),
    db.settings.scannerTimeoutSeconds
  );

  const createdOrUpdatedAlerts: AppNotification[] = [];

  for (const stu of summary.notYetVerifiedStudents) {
    const alertKey = `${trip.id}:${stu.id}`;
    const stableId = buildStableAlertId('missing_student', alertKey);
    const existing = db.notifications.find((n) => n.id === stableId || n.alertKey === alertKey);

    if (!existing) {
      const notif: AppNotification = {
        id: stableId,
        alertKey,
        category: 'missing_student',
        title: `NOT YET VERIFIED: ${stu.name}`,
        message: `${stu.name} (${stu.admissionNumber}) has not scanned onto ${trip.busId} by the boarding deadline (${new Date(trip.boardingDeadline).toLocaleTimeString()}). Status: NOT YET VERIFIED.`,
        sender: actorRole === 'system' ? 'Boarding Deadline Monitor' : actorUid,
        recipientType: 'student',
        recipientId: stu.id,
        busId: trip.busId,
        priority: 'high',
        readBy: [],
        dismissedBy: [],
        resolvedStatus: 'unresolved',
        createdAt: now,
        updatedAt: now,
      };
      db.notifications.unshift(notif);
      db.alertHistory.unshift({
        id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        notificationId: notif.id,
        action: 'created',
        actorUid,
        actorRole,
        note: 'Generated at boarding deadline check; student status NOT YET VERIFIED.',
        createdAt: now,
      });
      createdOrUpdatedAlerts.push(notif);
    } else if (existing.resolvedStatus === 'unresolved' && existing.dismissedBy.length > 0) {
      // Re-surface dismissed unresolved alert per persistent alert rules
      existing.dismissedBy = [];
      existing.updatedAt = now;
      db.alertHistory.unshift({
        id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        notificationId: existing.id,
        action: 'resurfaced',
        actorUid,
        actorRole,
        note: 'Unresolved missing-student alert re-surfaced after deadline re-check.',
        createdAt: now,
      });
      createdOrUpdatedAlerts.push(existing);
    }
  }

  trip.deadlineEvaluated = true;
  trip.updatedAt = now;
  runtimeStore.save();

  for (const alert of createdOrUpdatedAlerts) {
    broadcastSseEvent('notification', alert, alert.busId, alert.recipientType === 'student' ? alert.recipientId : undefined);
  }

  return { summary, alerts: createdOrUpdatedAlerts };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Background Watchdog: evaluates scanner timeouts, GPS timeouts, and active trip deadlines every 5s
  setInterval(() => {
    const db = runtimeStore.getDb();
    const nowMs = Date.now();
    let changed = false;

    for (const dev of db.devices) {
      const computed = computeScannerState(dev.lastSeenAt, db.settings.scannerTimeoutSeconds, nowMs);
      if (dev.connectionStatus !== computed) {
        dev.connectionStatus = computed;
        dev.updatedAt = new Date(nowMs).toISOString();
        changed = true;
        broadcastSseEvent('hardware_update', { device: dev }, dev.busId);
      }
    }

    for (const gps of db.gpsLocations) {
      const computed = computeGpsState(gps, db.settings.gpsTimeoutSeconds, nowMs);
      if (gps.status !== computed) {
        gps.status = computed;
        gps.updatedAt = new Date(nowMs).toISOString();
        changed = true;
        broadcastSseEvent('gps_update', gps, gps.busId);
      }
    }

    if (db.settings.autoMissingCheckEnabled) {
      for (const trip of db.trips) {
        if (trip.status === 'in_progress' && !trip.deadlineEvaluated) {
          const deadlineMs = Date.parse(trip.boardingDeadline);
          if (!Number.isNaN(deadlineMs) && nowMs >= deadlineMs) {
            evaluateMissingStudentsForTrip(trip, 'system_watchdog', 'system');
            changed = true;
          }
        }
      }
    }

    if (changed) {
      runtimeStore.save();
    }
  }, 5000);

  // ---------------- Health & Auth Routes ----------------
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const db = runtimeStore.getDb();
    const cred = db.credentials.find((c) => c.username.toLowerCase() === username.toLowerCase());
    if (!cred || !verifyScryptSecret(password, cred.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const token = signSessionToken({
      userId: cred.id,
      role: cred.role,
      displayName: cred.displayName,
      username: cred.username,
      studentId: cred.studentId,
      driverId: cred.driverId,
      assignedBusId: cred.assignedBusId,
      authProvider: 'credentials',
    });

    res.json({
      userId: cred.id,
      role: cred.role,
      displayName: cred.displayName,
      username: cred.username,
      studentId: cred.studentId,
      driverId: cred.driverId,
      assignedBusId: cred.assignedBusId,
      authProvider: 'credentials',
      token,
    });
  });

  // Password-only Admin Portal authentication (no Gmail / Google login required)
  app.post('/api/auth/admin-login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Admin password is required.' });
      return;
    }

    const db = runtimeStore.getDb();
    const cred = db.credentials.find((c) => c.id === 'cred_admin_portal' && c.role === 'admin');
    if (!cred || !verifyScryptSecret(password, cred.passwordHash)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }

    const token = signSessionToken({
      userId: cred.id,
      role: 'admin',
      displayName: cred.displayName,
      username: cred.username,
      authProvider: 'credentials',
    });

    res.json({
      userId: cred.id,
      role: 'admin',
      displayName: cred.displayName,
      username: cred.username,
      authProvider: 'credentials',
      token,
    });
  });

  // Verifies Firebase Google Sign-In ID token via Identity Toolkit and issues role-bound session
  app.post('/api/auth/firebase-session', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase idToken is required.' });
      return;
    }

    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!verifyResp.ok) {
        res.status(401).json({ error: 'Firebase token verification failed.' });
        return;
      }

      const data = (await verifyResp.json()) as {
        users?: Array<{
          localId: string;
          email?: string;
          emailVerified?: boolean;
          displayName?: string;
        }>;
      };
      const fbUser = data.users?.[0];
      if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
        res.status(401).json({ error: 'Verified Google email is required.' });
        return;
      }

      const db = runtimeStore.getDb();
      const emailLower = fbUser.email.toLowerCase();
      let role: 'admin' | 'student' | 'driver' = 'student';
      let studentId: string | undefined;
      let driverId: string | undefined;
      let assignedBusId: string | undefined;

      if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        role = 'admin';
      } else {
        const matchedDriver = db.drivers.find(
          (d) => d.userId === fbUser.localId || d.loginUsername.toLowerCase() === emailLower
        );
        const matchedStudent = db.students.find(
          (s) => s.userId === fbUser.localId || s.loginUsername.toLowerCase() === emailLower
        );
        if (matchedDriver) {
          role = 'driver';
          driverId = matchedDriver.id;
          assignedBusId = matchedDriver.assignedBusId;
        } else if (matchedStudent) {
          role = 'student';
          studentId = matchedStudent.id;
          assignedBusId = matchedStudent.assignedBusId;
        }
      }

      const displayName = fbUser.displayName || fbUser.email;
      const token = signSessionToken({
        userId: fbUser.localId,
        role,
        displayName,
        email: fbUser.email,
        studentId,
        driverId,
        assignedBusId,
        authProvider: 'firebase_google',
      });

      res.json({
        userId: fbUser.localId,
        role,
        displayName,
        email: fbUser.email,
        studentId,
        driverId,
        assignedBusId,
        authProvider: 'firebase_google',
        token,
      });
    } catch {
      res.status(502).json({ error: 'Failed to reach Firebase Auth verification service.' });
    }
  });

  // ---------------- Real-Time State & SSE Stream ----------------
  app.get('/api/state', requireAuth(), (req: AuthenticatedRequest, res) => {
    if (!req.session) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json(getFilteredSnapshotForSession(req.session));
  });

  app.get('/api/events/stream', requireAuth(), (req: AuthenticatedRequest, res) => {
    if (!req.session) {
      res.status(401).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const clientId = crypto.randomUUID();
    sseClients.set(clientId, { res, session: req.session });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, role: req.session.role })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  // ---------------- ESP32 Hardware Endpoints ----------------
  app.post('/api/esp32/heartbeat', (req, res) => {
    const device = authenticateEsp32Device(req, res);
    if (!device) return;

    const now = new Date().toISOString();
    device.lastSeenAt = now;
    device.connectionStatus = 'SCANNER CONNECTED';
    device.updatedAt = now;
    if (typeof req.body?.firmwareVersion === 'string') {
      device.firmwareVersion = req.body.firmwareVersion.slice(0, 32);
    }
    if (typeof req.body?.wifiRssi === 'number') {
      device.wifiRssi = req.body.wifiRssi;
    }
    if (typeof req.body?.ipAddress === 'string') {
      device.ipAddress = req.body.ipAddress.slice(0, 64);
    }

    runtimeStore.save();
    broadcastSseEvent('hardware_update', { device }, device.busId);

    res.json({
      ok: true,
      deviceId: device.id,
      connectionStatus: device.connectionStatus,
      registrationMode: device.registrationMode,
      serverTime: now,
    });
  });

  app.post('/api/esp32/rfid-scan', (req, res) => {
    const device = authenticateEsp32Device(req, res);
    if (!device) return;

    const rawUid = typeof req.body?.rfidUid === 'string' ? req.body.rfidUid : '';
    let uid: string;
    try {
      uid = normalizeRfidUid(rawUid);
    } catch (err) {
      res.status(400).json({
        status: 'INVALID_UID',
        error: err instanceof Error ? err.message : 'Invalid RFID UID format.',
      });
      return;
    }

    const db = runtimeStore.getDb();
    const now = new Date().toISOString();
    device.lastSeenAt = now;
    device.connectionStatus = 'SCANNER CONNECTED';
    device.updatedAt = now;

    // 1. RFID Card Registration Mode (Admin tapped a card to assign to a student)
    if (device.registrationMode) {
      device.lastScannedUid = uid;
      device.registrationMode = false;
      runtimeStore.save();
      broadcastSseEvent('rfid_captured', { deviceId: device.id, rfidUid: uid, capturedAt: now }, undefined, undefined, true);
      res.json({
        status: 'CARD_CAPTURED_FOR_REGISTRATION',
        rfidUid: uid,
        buzzerPattern: 'SUCCESS_SHORT_BEEP',
      });
      return;
    }

    // 2. Validate against registered student & RFID card registry
    const card = db.rfidCards.find((c) => c.uid === uid && c.status === 'active');
    const student = db.students.find((s) => s.rfidUid === uid);

    if (!student || !card) {
      device.lastUnregisteredUid = uid;
      device.lastUnregisteredAt = now;
      db.deviceLogs.push({
        id: `dlog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        deviceId: device.id,
        busId: device.busId,
        severity: 'warning',
        code: 'UNREGISTERED_CARD',
        message: `Unregistered RFID card (${uid}) tapped on ${device.label}.`,
        createdAt: now,
      });

      const alertId = buildStableAlertId('rfid_hardware_problem', `unreg_${device.id}_${uid}`);
      if (!db.notifications.some((n) => n.id === alertId && n.resolvedStatus === 'unresolved')) {
        const notif: AppNotification = {
          id: alertId,
          alertKey: `unreg_${device.id}_${uid}`,
          category: 'rfid_hardware_problem',
          title: `Unregistered RFID Card Detected (${uid})`,
          message: `Scanner ${device.label} detected card UID ${uid} which is not assigned to any active student.`,
          sender: device.label,
          recipientType: 'admin',
          recipientId: 'admin',
          busId: device.busId,
          priority: 'high',
          readBy: [],
          dismissedBy: [],
          resolvedStatus: 'unresolved',
          createdAt: now,
          updatedAt: now,
        };
        db.notifications.unshift(notif);
        db.alertHistory.unshift({
          id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          notificationId: notif.id,
          action: 'created',
          actorUid: device.id,
          actorRole: 'system',
          note: `Physical tap of unregistered card ${uid}`,
          createdAt: now,
        });
        broadcastSseEvent('notification', notif, device.busId);
      }

      runtimeStore.save();
      broadcastSseEvent('hardware_update', { device, unregisteredUid: uid }, device.busId);
      res.json({
        status: 'UNREGISTERED_CARD',
        rfidUid: uid,
        buzzerPattern: 'WARNING_TRIPLE_BEEP',
      });
      return;
    }

    // 3. Find active trip for the bus
    const activeTrip = db.trips.find((t) => t.busId === device.busId && t.status === 'in_progress');
    if (!activeTrip) {
      db.deviceLogs.push({
        id: `dlog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        deviceId: device.id,
        busId: device.busId,
        severity: 'info',
        code: 'NO_ACTIVE_TRIP',
        message: `Card ${uid} (${student.name}) scanned while no trip is in progress on ${device.busId}.`,
        createdAt: now,
      });
      runtimeStore.save();
      res.status(409).json({
        status: 'NO_ACTIVE_TRIP',
        message: 'No active bus trip is currently in progress for this scanner.',
        buzzerPattern: 'ERROR_TONE',
      });
      return;
    }

    // 4. Prevent duplicate boarding records on the same trip
    const existingRecord = db.boardingRecords.find(
      (r) => r.tripId === activeTrip.id && r.studentId === student.id && r.verificationStatus === 'VERIFIED'
    );
    if (existingRecord) {
      res.json({
        status: 'DUPLICATE_SCAN',
        studentId: student.id,
        studentName: student.name,
        admissionNumber: student.admissionNumber,
        scannedAt: existingRecord.scannedAt,
        buzzerPattern: 'DUPLICATE_BEEP',
      });
      return;
    }

    // 5. Record genuine hardware-verified boarding
    const record: BoardingRecord = {
      id: `br_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      tripId: activeTrip.id,
      busId: device.busId,
      studentId: student.id,
      studentUid: student.userId,
      driverUid: activeTrip.driverUid,
      rfidUid: uid,
      deviceId: device.id,
      verificationStatus: 'VERIFIED',
      scannedAt: now,
    };
    db.boardingRecords.unshift(record);

    // Notify student of boarding confirmation
    const confirmAlert: AppNotification = {
      id: buildStableAlertId('boarding_confirmation', `${activeTrip.id}_${student.id}`),
      alertKey: `boarding_${activeTrip.id}_${student.id}`,
      category: 'boarding_confirmation',
      title: `Boarding Verified: ${student.name}`,
      message: `${student.name} scanned onto ${device.busId} at ${new Date(now).toLocaleTimeString()} via RFID reader ${device.label}.`,
      sender: device.label,
      recipientType: 'student',
      recipientId: student.id,
      busId: device.busId,
      priority: 'normal',
      readBy: [],
      dismissedBy: [],
      resolvedStatus: 'resolved',
      resolvedBy: 'system',
      resolutionNote: 'Hardware RFID verification completed.',
      createdAt: now,
      updatedAt: now,
    };
    db.notifications.unshift(confirmAlert);

    runtimeStore.save();
    broadcastSseEvent('boarding_verified', { record, studentName: student.name }, device.busId, student.id);
    broadcastSseEvent('notification', confirmAlert, device.busId, student.id);

    res.json({
      status: 'VERIFIED',
      studentId: student.id,
      studentName: student.name,
      admissionNumber: student.admissionNumber,
      tripId: activeTrip.id,
      scannedAt: now,
      buzzerPattern: 'SUCCESS_SHORT_BEEP',
    });
  });

  app.post('/api/esp32/gps', (req, res) => {
    const device = authenticateEsp32Device(req, res);
    if (!device) return;

    const db = runtimeStore.getDb();
    const now = new Date().toISOString();
    device.lastSeenAt = now;
    device.connectionStatus = 'SCANNER CONNECTED';
    device.updatedAt = now;

    let gps = db.gpsLocations.find((g) => g.busId === device.busId);
    if (!gps) {
      gps = { busId: device.busId, status: 'GPS UNAVAILABLE', updatedAt: now };
      db.gpsLocations.push(gps);
    }

    if (validateGpsTelemetry(req.body || {})) {
      gps.status = 'GPS ACTIVE';
      gps.latitude = Number(req.body.latitude);
      gps.longitude = Number(req.body.longitude);
      gps.speedKmh = typeof req.body.speedKmh === 'number' ? Math.max(0, req.body.speedKmh) : 0;
      gps.satellites = typeof req.body.satellites === 'number' ? req.body.satellites : 4;
      gps.updatedAt = now;
      gps.trail = [...(gps.trail || []), { lat: gps.latitude, lng: gps.longitude, at: now }].slice(-40);
    } else {
      gps.status = 'GPS UNAVAILABLE';
      gps.updatedAt = now;
    }

    runtimeStore.save();
    broadcastSseEvent('gps_update', gps, device.busId);
    res.json({ ok: true, status: gps.status, updatedAt: now });
  });

  app.post('/api/esp32/error', (req, res) => {
    const device = authenticateEsp32Device(req, res);
    if (!device) return;

    const db = runtimeStore.getDb();
    const now = new Date().toISOString();
    const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 48) : 'HARDWARE_FAULT';
    const message = typeof req.body?.message === 'string' ? req.body.message.slice(0, 300) : 'Hardware error reported.';
    const severity = req.body?.severity === 'warning' || req.body?.severity === 'info' ? req.body.severity : 'error';

    db.deviceLogs.push({
      id: `dlog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      deviceId: device.id,
      busId: device.busId,
      severity,
      code,
      message,
      createdAt: now,
    });

    const alertId = buildStableAlertId('rfid_hardware_problem', `${device.id}_${code}`);
    if (!db.notifications.some((n) => n.id === alertId && n.resolvedStatus === 'unresolved')) {
      const notif: AppNotification = {
        id: alertId,
        alertKey: `${device.id}_${code}`,
        category: 'rfid_hardware_problem',
        title: `Hardware Alert: ${device.label}`,
        message: `[${code}] ${message}`,
        sender: device.label,
        recipientType: 'admin',
        recipientId: 'admin',
        busId: device.busId,
        priority: 'high',
        readBy: [],
        dismissedBy: [],
        resolvedStatus: 'unresolved',
        createdAt: now,
        updatedAt: now,
      };
      db.notifications.unshift(notif);
      broadcastSseEvent('notification', notif, device.busId);
    }

    runtimeStore.save();
    broadcastSseEvent('hardware_update', { device }, device.busId);
    res.json({ ok: true });
  });

  // ---------------- Admin CRUD: Students, Buses, Drivers, Routes ----------------
  app.post('/api/students', requireAuth(['admin']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};

    let rfidUid: string;
    try {
      rfidUid = normalizeRfidUid(String(body.rfidUid || ''));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid RFID UID.' });
      return;
    }

    if (isDuplicateRfidUid(rfidUid, db.students)) {
      res.status(409).json({ error: `RFID UID ${rfidUid} is already assigned to another student.` });
      return;
    }

    const requiredFields = [
      'name',
      'admissionNumber',
      'rollNumber',
      'studentClass',
      'section',
      'parentName',
      'parentContact',
      'loginUsername',
      'loginPassword',
      'assignedBusId',
      'assignedRouteId',
      'boardingPoint',
    ];
    for (const f of requiredFields) {
      if (typeof body[f] !== 'string' || !body[f].trim()) {
        res.status(400).json({ error: `Field "${f}" is required.` });
        return;
      }
    }

    const admissionNumber = body.admissionNumber.trim();
    const loginUsername = body.loginUsername.trim();

    if (db.students.some((s) => s.admissionNumber.toLowerCase() === admissionNumber.toLowerCase())) {
      res.status(409).json({ error: `Admission number ${admissionNumber} already exists.` });
      return;
    }
    if (db.credentials.some((c) => c.username.toLowerCase() === loginUsername.toLowerCase())) {
      res.status(409).json({ error: `Login username "${loginUsername}" is already taken.` });
      return;
    }

    const now = new Date().toISOString();
    const id = `stu_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const credId = `cred_${id}`;
    const student: Student = {
      id,
      name: body.name.trim(),
      admissionNumber,
      rollNumber: body.rollNumber.trim(),
      studentClass: body.studentClass.trim(),
      section: body.section.trim(),
      parentName: body.parentName.trim(),
      parentContact: body.parentContact.trim(),
      loginUsername,
      userId: credId,
      assignedBusId: body.assignedBusId.trim(),
      assignedRouteId: body.assignedRouteId.trim(),
      boardingPoint: body.boardingPoint.trim(),
      rfidUid,
      photoUrl: typeof body.photoUrl === 'string' && body.photoUrl.trim() ? body.photoUrl.trim() : undefined,
      createdAt: now,
      updatedAt: now,
    };

    db.students.push(student);
    db.rfidCards.push({
      uid: rfidUid,
      studentId: id,
      cardType: body.cardType === 'MIFARE_ULTRALIGHT' || body.cardType === 'NTAG_COMPATIBLE' ? body.cardType : 'MIFARE_CLASSIC_1K',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    db.credentials.push({
      id: credId,
      username: loginUsername,
      passwordHash: hashScryptSecret(body.loginPassword),
      role: 'student',
      displayName: student.name,
      studentId: id,
      assignedBusId: student.assignedBusId,
    });

    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'student' });
    res.status(201).json(student);
  });

  app.put('/api/students/:id', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const student = db.students.find((s) => s.id === req.params.id);
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const body = req.body || {};
    let rfidUid = student.rfidUid;
    if (typeof body.rfidUid === 'string' && body.rfidUid.trim()) {
      try {
        rfidUid = normalizeRfidUid(body.rfidUid);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid RFID UID.' });
        return;
      }
      if (isDuplicateRfidUid(rfidUid, db.students, student.id)) {
        res.status(409).json({ error: `RFID UID ${rfidUid} is already assigned to another student.` });
        return;
      }
    }

    const oldUid = student.rfidUid;
    const now = new Date().toISOString();
    student.name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : student.name;
    student.rollNumber = typeof body.rollNumber === 'string' && body.rollNumber.trim() ? body.rollNumber.trim() : student.rollNumber;
    student.studentClass = typeof body.studentClass === 'string' && body.studentClass.trim() ? body.studentClass.trim() : student.studentClass;
    student.section = typeof body.section === 'string' && body.section.trim() ? body.section.trim() : student.section;
    student.parentName = typeof body.parentName === 'string' && body.parentName.trim() ? body.parentName.trim() : student.parentName;
    student.parentContact = typeof body.parentContact === 'string' && body.parentContact.trim() ? body.parentContact.trim() : student.parentContact;
    student.assignedBusId = typeof body.assignedBusId === 'string' && body.assignedBusId.trim() ? body.assignedBusId.trim() : student.assignedBusId;
    student.assignedRouteId = typeof body.assignedRouteId === 'string' && body.assignedRouteId.trim() ? body.assignedRouteId.trim() : student.assignedRouteId;
    student.boardingPoint = typeof body.boardingPoint === 'string' && body.boardingPoint.trim() ? body.boardingPoint.trim() : student.boardingPoint;
    student.rfidUid = rfidUid;
    student.updatedAt = now;

    if (oldUid !== rfidUid) {
      db.rfidCards = db.rfidCards.filter((c) => c.uid !== oldUid);
      db.rfidCards.push({
        uid: rfidUid,
        studentId: student.id,
        cardType: 'MIFARE_CLASSIC_1K',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
    }

    const cred = db.credentials.find((c) => c.studentId === student.id);
    if (cred) {
      cred.displayName = student.name;
      cred.assignedBusId = student.assignedBusId;
      if (typeof body.loginPassword === 'string' && body.loginPassword.length >= 6) {
        cred.passwordHash = hashScryptSecret(body.loginPassword);
      }
    }

    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'student' });
    res.json(student);
  });

  app.delete('/api/students/:id', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const idx = db.students.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const [removed] = db.students.splice(idx, 1);
    db.rfidCards = db.rfidCards.filter((c) => c.studentId !== removed.id);
    db.credentials = db.credentials.filter((c) => c.studentId !== removed.id);
    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'student' });
    res.json({ ok: true });
  });

  app.post('/api/buses', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    if (!body.busNumber?.trim() || !body.plateNumber?.trim()) {
      res.status(400).json({ error: 'Bus number and plate number are required.' });
      return;
    }
    const now = new Date().toISOString();
    const bus: Bus = {
      id: `bus_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      busNumber: body.busNumber.trim(),
      plateNumber: body.plateNumber.trim(),
      capacity: Math.max(1, Math.min(120, Number(body.capacity) || 40)),
      driverId: body.driverId?.trim() || undefined,
      routeId: body.routeId?.trim() || undefined,
      status: body.status === 'idle' || body.status === 'maintenance' ? body.status : 'active',
      createdAt: now,
      updatedAt: now,
    };
    db.buses.push(bus);
    db.gpsLocations.push({ busId: bus.id, status: 'GPS UNAVAILABLE', updatedAt: now });
    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'bus' });
    res.status(201).json(bus);
  });

  app.post('/api/drivers', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    if (!body.name?.trim() || !body.licenseNumber?.trim() || !body.phone?.trim() || !body.loginUsername?.trim() || !body.loginPassword) {
      res.status(400).json({ error: 'All driver fields including login credentials are required.' });
      return;
    }
    if (db.credentials.some((c) => c.username.toLowerCase() === body.loginUsername.trim().toLowerCase())) {
      res.status(409).json({ error: 'Driver login username already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const id = `drv_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const credId = `cred_${id}`;
    const driver: Driver = {
      id,
      name: body.name.trim(),
      licenseNumber: body.licenseNumber.trim(),
      phone: body.phone.trim(),
      loginUsername: body.loginUsername.trim(),
      userId: credId,
      assignedBusId: body.assignedBusId?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    db.drivers.push(driver);
    db.credentials.push({
      id: credId,
      username: driver.loginUsername,
      passwordHash: hashScryptSecret(body.loginPassword),
      role: 'driver',
      displayName: driver.name,
      driverId: id,
      assignedBusId: driver.assignedBusId,
    });
    if (driver.assignedBusId) {
      const bus = db.buses.find((b) => b.id === driver.assignedBusId);
      if (bus) {
        bus.driverId = id;
        bus.updatedAt = now;
      }
    }
    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'driver' });
    res.status(201).json(driver);
  });

  app.post('/api/routes', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    if (!body.name?.trim() || !body.code?.trim() || !body.origin?.trim() || !body.destination?.trim()) {
      res.status(400).json({ error: 'Route name, code, origin, and destination are required.' });
      return;
    }
    const now = new Date().toISOString();
    const stopsRaw = Array.isArray(body.stops) ? body.stops : [];
    const route: Route = {
      id: `route_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      name: body.name.trim(),
      code: body.code.trim(),
      origin: body.origin.trim(),
      destination: body.destination.trim(),
      stops: stopsRaw.map((s: { name: string; scheduledTime?: string }, idx: number) => ({
        id: `stop_${Date.now()}_${idx}`,
        name: String(s.name || '').trim(),
        scheduledTime: String(s.scheduledTime || '07:30').trim(),
        order: idx + 1,
      })),
      createdAt: now,
      updatedAt: now,
    };
    db.routes.push(route);
    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'route' });
    res.status(201).json(route);
  });

  // ---------------- Hardware Device Management ----------------
  app.post('/api/devices', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    const deviceId = String(body.id || '').trim();
    const label = String(body.label || '').trim();
    const busId = String(body.busId || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(deviceId) || !label || !busId) {
      res.status(400).json({ error: 'Valid device ID (alphanumeric/underscore/dash), label, and busId are required.' });
      return;
    }
    if (db.devices.some((d) => d.id === deviceId)) {
      res.status(409).json({ error: `Device "${deviceId}" is already registered.` });
      return;
    }
    const plainSecret = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();
    const device: HardwareDevice = {
      id: deviceId,
      label,
      busId,
      connectionStatus: 'SCANNER DISCONNECTED',
      registrationMode: false,
      updatedAt: now,
    };
    db.devices.push(device);
    db.deviceSecrets.push({ deviceId, secretHash: hashScryptSecret(plainSecret) });
    const bus = db.buses.find((b) => b.id === busId);
    if (bus) {
      bus.deviceId = deviceId;
      bus.updatedAt = now;
    }
    runtimeStore.save();
    broadcastSseEvent('hardware_update', { device }, busId);
    res.status(201).json({ device, oneTimeDeviceSecret: plainSecret });
  });

  app.post('/api/devices/:id/registration-mode', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const device = db.devices.find((d) => d.id === req.params.id);
    if (!device) {
      res.status(404).json({ error: 'Hardware device not found.' });
      return;
    }
    device.registrationMode = Boolean(req.body?.enabled);
    if (device.registrationMode) {
      device.lastScannedUid = undefined;
    }
    device.updatedAt = new Date().toISOString();
    runtimeStore.save();
    broadcastSseEvent('hardware_update', { device }, device.busId);
    res.json(device);
  });

  // ---------------- Trip & Boarding Management ----------------
  app.post('/api/trips', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    if (!body.busId || !body.routeId || !body.boardingDeadline) {
      res.status(400).json({ error: 'busId, routeId, and boardingDeadline are required.' });
      return;
    }
    const now = new Date().toISOString();
    const trip: BusTrip = {
      id: `trip_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      busId: String(body.busId),
      routeId: String(body.routeId),
      tripDate: typeof body.tripDate === 'string' && body.tripDate ? body.tripDate : now.slice(0, 10),
      direction: body.direction === 'afternoon_drop' ? 'afternoon_drop' : 'morning_pickup',
      status: body.startImmediately ? 'in_progress' : 'scheduled',
      boardingDeadline: String(body.boardingDeadline),
      deadlineEvaluated: false,
      createdAt: now,
      updatedAt: now,
    };
    db.trips.unshift(trip);
    runtimeStore.save();
    broadcastSseEvent('trip_update', trip, trip.busId);
    res.status(201).json(trip);
  });

  app.post('/api/trips/:id/start', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const trip = db.trips.find((t) => t.id === req.params.id);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    if (req.session?.role === 'driver' && trip.busId !== req.session.assignedBusId) {
      res.status(403).json({ error: 'Drivers can only start trips for their assigned bus.' });
      return;
    }
    trip.status = 'in_progress';
    trip.updatedAt = new Date().toISOString();
    runtimeStore.save();
    broadcastSseEvent('trip_update', trip, trip.busId);
    res.json(trip);
  });

  app.post('/api/trips/:id/complete', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const trip = db.trips.find((t) => t.id === req.params.id);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    if (req.session?.role === 'driver' && trip.busId !== req.session.assignedBusId) {
      res.status(403).json({ error: 'Drivers can only complete trips for their assigned bus.' });
      return;
    }
    trip.status = 'completed';
    trip.updatedAt = new Date().toISOString();
    runtimeStore.save();
    broadcastSseEvent('trip_update', trip, trip.busId);
    res.json(trip);
  });

  app.post('/api/trips/:id/check-deadline', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const trip = db.trips.find((t) => t.id === req.params.id);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    if (req.session?.role === 'driver' && trip.busId !== req.session.assignedBusId) {
      res.status(403).json({ error: 'Drivers can only evaluate their assigned bus.' });
      return;
    }
    const result = evaluateMissingStudentsForTrip(
      trip,
      req.session?.userId || 'admin',
      req.session?.role === 'driver' ? 'driver' : 'admin'
    );
    broadcastSseEvent('trip_update', trip, trip.busId);
    res.json(result);
  });

  // ---------------- Notifications & Persistent Alert Lifecycle ----------------
  app.post('/api/notifications', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const message = String(body.message || '').trim();
    if (title.length < 2 || message.length < 2) {
      res.status(400).json({ error: 'Notification title and message are required.' });
      return;
    }

    const category = body.category || 'general_announcement';
    const recipientType = body.recipientType || 'all';
    const recipientId = String(body.recipientId || 'all').trim();
    const busId = typeof body.busId === 'string' && body.busId.trim() ? body.busId.trim() : recipientType === 'bus' ? recipientId : undefined;
    const priority = body.priority || 'high';
    const now = new Date().toISOString();
    const id = `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const notification: AppNotification = {
      id,
      alertKey: `${category}_${recipientType}_${recipientId}_${Date.now()}`,
      category,
      title,
      message,
      sender: req.session?.displayName || 'Transport Administrator',
      recipientType,
      recipientId,
      busId,
      priority,
      readBy: [],
      dismissedBy: [],
      resolvedStatus: 'unresolved',
      createdAt: now,
      updatedAt: now,
    };

    db.notifications.unshift(notification);
    db.alertHistory.unshift({
      id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      notificationId: id,
      action: 'created',
      actorUid: req.session?.userId || 'admin',
      actorRole: req.session?.role === 'driver' ? 'driver' : 'admin',
      note: `Sent ${category} alert (${priority})`,
      createdAt: now,
    });

    runtimeStore.save();
    broadcastSseEvent(
      'notification',
      notification,
      busId,
      recipientType === 'student' ? recipientId : undefined
    );
    res.status(201).json(notification);
  });

  // DISMISS: Temporarily hides from current user view WITHOUT deleting original alert or closing unresolved status
  app.post('/api/notifications/:id/dismiss', requireAuth(), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const notif = db.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const uid = req.session!.userId;
    const now = new Date().toISOString();
    if (!notif.dismissedBy.includes(uid)) {
      notif.dismissedBy.push(uid);
      notif.updatedAt = now;
      if (req.session!.role === 'admin' || req.session!.role === 'driver') {
        const entry: AlertHistoryEntry = {
          id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          notificationId: notif.id,
          action: 'dismissed',
          actorUid: uid,
          actorRole: req.session!.role,
          note: notif.resolvedStatus === 'unresolved'
            ? 'Temporarily dismissed from active view; remains UNRESOLVED and recoverable in Alert History.'
            : 'Dismissed resolved notification.',
          createdAt: now,
        };
        db.alertHistory.unshift(entry);
      }
      runtimeStore.save();
      broadcastSseEvent('notification_updated', notif, notif.busId);
    }
    res.json(notif);
  });

  app.post('/api/notifications/:id/undismiss', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const notif = db.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const now = new Date().toISOString();
    notif.dismissedBy = notif.dismissedBy.filter((u) => u !== req.session!.userId);
    notif.updatedAt = now;
    db.alertHistory.unshift({
      id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      notificationId: notif.id,
      action: 'resurfaced',
      actorUid: req.session!.userId,
      actorRole: req.session!.role === 'driver' ? 'driver' : 'admin',
      note: 'Recovered previously dismissed alert into active queue.',
      createdAt: now,
    });
    runtimeStore.save();
    broadcastSseEvent('notification_updated', notif, notif.busId);
    res.json(notif);
  });

  // RESOLVE: Authorized closure of the underlying safety issue, synchronized across Admin & Student views
  app.post('/api/notifications/:id/resolve', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const notif = db.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const note = typeof req.body?.resolutionNote === 'string' && req.body.resolutionNote.trim()
      ? req.body.resolutionNote.trim().slice(0, 500)
      : 'Verified and closed by authorized staff.';
    const now = new Date().toISOString();
    notif.resolvedStatus = 'resolved';
    notif.resolvedBy = req.session!.displayName;
    notif.resolutionNote = note;
    notif.updatedAt = now;

    db.alertHistory.unshift({
      id: `ah_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      notificationId: notif.id,
      action: 'resolved',
      actorUid: req.session!.userId,
      actorRole: req.session!.role === 'driver' ? 'driver' : 'admin',
      note,
      createdAt: now,
    });

    runtimeStore.save();
    broadcastSseEvent('notification_updated', notif, notif.busId);
    res.json(notif);
  });

  app.post('/api/notifications/:id/read', requireAuth(), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const notif = db.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const uid = req.session!.userId;
    if (!notif.readBy.includes(uid)) {
      notif.readBy.push(uid);
      notif.updatedAt = new Date().toISOString();
      runtimeStore.save();
      broadcastSseEvent('notification_updated', notif, notif.busId, notif.recipientType === 'student' ? notif.recipientId : undefined);
    }
    res.json(notif);
  });

  // ---------------- Settings & Cross-Instance Firestore Import ----------------
  app.put('/api/settings', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    db.settings = {
      id: 'global',
      scannerTimeoutSeconds: Math.max(5, Math.min(600, Number(body.scannerTimeoutSeconds) || db.settings.scannerTimeoutSeconds)),
      gpsTimeoutSeconds: Math.max(5, Math.min(600, Number(body.gpsTimeoutSeconds) || db.settings.gpsTimeoutSeconds)),
      alertSoundMinSeconds: Math.max(3, Math.min(30, Number(body.alertSoundMinSeconds) || db.settings.alertSoundMinSeconds)),
      autoMissingCheckEnabled: typeof body.autoMissingCheckEnabled === 'boolean' ? body.autoMissingCheckEnabled : db.settings.autoMissingCheckEnabled,
      updatedAt: new Date().toISOString(),
    };
    runtimeStore.save();
    broadcastSseEvent('state_sync', { entity: 'settings' });
    res.json(db.settings);
  });

  app.post('/api/sync/firestore-import', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const body = req.body || {};
    let changed = false;

    const parseTs = (val: unknown): number => {
      if (typeof val !== 'string') return 0;
      const t = Date.parse(val);
      return Number.isNaN(t) ? 0 : t;
    };

    const mergeList = <T extends { id: string; updatedAt?: string }>(target: T[], incoming: unknown): T[] => {
      if (!Array.isArray(incoming)) return target;
      const map = new Map(target.map((item) => [item.id, item]));
      for (const raw of incoming) {
        if (!raw || typeof raw !== 'object' || typeof (raw as { id?: unknown }).id !== 'string') continue;
        const item = raw as T;
        const existing = map.get(item.id);
        if (!existing) {
          map.set(item.id, item);
          changed = true;
        } else if (parseTs(item.updatedAt) > parseTs(existing.updatedAt)) {
          map.set(item.id, { ...existing, ...item });
          changed = true;
        }
      }
      return Array.from(map.values());
    };

    if (Array.isArray(body.buses)) {
      db.buses = mergeList(db.buses, body.buses);
    }
    if (Array.isArray(body.routes)) {
      db.routes = mergeList(db.routes, body.routes);
    }
    if (Array.isArray(body.drivers)) {
      db.drivers = mergeList(db.drivers, body.drivers);
    }
    if (Array.isArray(body.deletedStudentIds)) {
      const delSet = new Set(body.deletedStudentIds.filter((id: unknown): id is string => typeof id === 'string'));
      if (delSet.size > 0) {
        const beforeLen = db.students.length;
        db.students = db.students.filter((s) => !delSet.has(s.id));
        if (db.students.length !== beforeLen) {
          db.rfidCards = db.rfidCards.filter((c) => !delSet.has(c.studentId));
          db.credentials = db.credentials.filter((c) => !c.studentId || !delSet.has(c.studentId));
          changed = true;
        }
      }
    }
    if (Array.isArray(body.students)) {
      db.students = mergeList(db.students, body.students);
      // Keep student credential assignedBusId & rfidCards in sync
      for (const stu of db.students) {
        const cred = db.credentials.find((c) => c.studentId === stu.id);
        if (cred && (cred.assignedBusId !== stu.assignedBusId || cred.displayName !== stu.name)) {
          cred.assignedBusId = stu.assignedBusId;
          cred.displayName = stu.name;
          changed = true;
        }
        if (stu.rfidUid && !db.rfidCards.some((c) => c.uid === stu.rfidUid && c.studentId === stu.id)) {
          db.rfidCards = db.rfidCards.filter((c) => c.studentId !== stu.id);
          db.rfidCards.push({
            uid: stu.rfidUid,
            studentId: stu.id,
            cardType: 'MIFARE_CLASSIC_1K',
            status: 'active',
            createdAt: stu.createdAt,
            updatedAt: stu.updatedAt,
          });
          changed = true;
        }
      }
    }
    if (Array.isArray(body.devices)) {
      db.devices = mergeList(db.devices, body.devices);
    }
    if (Array.isArray(body.trips)) {
      db.trips = mergeList(db.trips, body.trips);
    }
    if (Array.isArray(body.boardingRecords)) {
      const existingIds = new Set(db.boardingRecords.map((r) => r.id));
      for (const rec of body.boardingRecords as BoardingRecord[]) {
        if (rec && typeof rec.id === 'string' && !existingIds.has(rec.id)) {
          db.boardingRecords.unshift(rec);
          existingIds.add(rec.id);
          changed = true;
        }
      }
    }
    if (Array.isArray(body.notifications)) {
      db.notifications = mergeList(db.notifications, body.notifications);
    }
    if (body.settings && typeof body.settings === 'object') {
      const incSettings = body.settings as typeof db.settings;
      if (parseTs(incSettings.updatedAt) > parseTs(db.settings.updatedAt)) {
        db.settings = {
          ...db.settings,
          ...incSettings,
          id: 'global',
        };
        changed = true;
      }
    }

    if (changed) {
      runtimeStore.save();
      broadcastSseEvent('state_sync', { entity: 'firestore_import' });
    }
    res.json({ ok: true, changed });
  });

  // ---------------- Temporary Software Scanner Simulation (Demo Mode) ----------------
  app.post('/api/scanner-simulation/scan', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const outcome = req.body?.outcome === 'VERIFIED' ? 'VERIFIED' : req.body?.outcome === 'NOT VERIFIED' ? 'NOT VERIFIED' : null;
    if (!outcome) {
      res.status(400).json({ error: 'outcome must be VERIFIED or NOT VERIFIED.' });
      return;
    }

    const now = new Date().toISOString();
    const requestedDeviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
    const driverBusId = req.session?.role === 'driver' ? req.session.assignedBusId : undefined;
    const device =
      db.devices.find((d) => d.id === requestedDeviceId && (!driverBusId || d.busId === driverBusId)) ||
      db.devices.find((d) => !driverBusId || d.busId === driverBusId) ||
      db.devices[0];
    const deviceId = device?.id || 'sim_rfid_reader_01';

    if (outcome === 'NOT VERIFIED') {
      const scanRecord: SimulatedScanRecord = {
        id: `sim_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        mode: 'HARDWARE_SIMULATION',
        isDemo: true,
        status: 'NOT VERIFIED',
        busId: driverBusId || device?.busId,
        busNumber: db.buses.find((b) => b.id === (driverBusId || device?.busId))?.busNumber,
        rfidUid: 'FF:00:DE:M0',
        deviceId,
        boardingConfirmed: false,
        operatorName: req.session?.displayName || 'Operator',
        scannedAt: now,
      };
      db.simulatedScans.unshift(scanRecord);
      db.simulatedScans = db.simulatedScans.slice(0, 50);
      runtimeStore.save();
      broadcastSseEvent('simulation_scan', scanRecord, scanRecord.busId);
      res.status(201).json(scanRecord);
      return;
    }

    const requestedStudentId = typeof req.body?.studentId === 'string' ? req.body.studentId.trim() : '';
    const eligibleStudents = driverBusId ? db.students.filter((s) => s.assignedBusId === driverBusId) : db.students;
    const student =
      eligibleStudents.find((s) => s.id === requestedStudentId) ||
      eligibleStudents[0] ||
      db.students[0];

    if (!student) {
      res.status(404).json({ error: 'No registered students available for verified demo scan.' });
      return;
    }

    const bus = db.buses.find((b) => b.id === student.assignedBusId);
    const route = db.routes.find((r) => r.id === student.assignedRouteId);
    const activeTrip = db.trips.find((t) => t.busId === student.assignedBusId && t.status === 'in_progress');
    const existingBoarding = activeTrip
      ? db.boardingRecords.find(
          (r) => r.tripId === activeTrip.id && r.studentId === student.id && r.verificationStatus === 'VERIFIED'
        )
      : undefined;

    const scanRecord: SimulatedScanRecord = {
      id: `sim_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      mode: 'HARDWARE_SIMULATION',
      isDemo: true,
      status: 'VERIFIED',
      studentId: student.id,
      studentName: student.name,
      admissionNumber: student.admissionNumber,
      studentClass: student.studentClass,
      section: student.section,
      rollNumber: student.rollNumber,
      boardingPoint: student.boardingPoint,
      parentName: student.parentName,
      parentContact: student.parentContact,
      busId: student.assignedBusId,
      busNumber: bus?.busNumber || student.assignedBusId,
      routeCode: route?.code || student.assignedRouteId,
      routeName: route?.name,
      rfidUid: student.rfidUid,
      deviceId,
      tripId: activeTrip?.id,
      boardingConfirmed: Boolean(existingBoarding),
      boardingConfirmedAt: existingBoarding?.scannedAt,
      operatorName: req.session?.displayName || 'Operator',
      scannedAt: now,
    };

    db.simulatedScans.unshift(scanRecord);
    db.simulatedScans = db.simulatedScans.slice(0, 50);
    runtimeStore.save();
    broadcastSseEvent('simulation_scan', scanRecord, scanRecord.busId);
    res.status(201).json(scanRecord);
  });

  app.post('/api/scanner-simulation/:id/confirm-boarding', requireAuth(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
    const db = runtimeStore.getDb();
    const scan = db.simulatedScans.find((s) => s.id === req.params.id);
    if (!scan || scan.status !== 'VERIFIED' || !scan.studentId) {
      res.status(404).json({ error: 'Verified scan record not found.' });
      return;
    }

    const student = db.students.find((s) => s.id === scan.studentId);
    if (!student) {
      res.status(404).json({ error: 'Registered student record no longer exists.' });
      return;
    }

    if (req.session?.role === 'driver' && student.assignedBusId !== req.session.assignedBusId) {
      res.status(403).json({ error: 'Drivers can only confirm boarding for students assigned to their bus.' });
      return;
    }

    const activeTrip = db.trips.find((t) => t.busId === student.assignedBusId && t.status === 'in_progress');
    if (!activeTrip) {
      res.status(409).json({ error: 'No active in-progress bus trip found for this student. Start a trip first to confirm boarding.' });
      return;
    }

    const now = new Date().toISOString();
    let record = db.boardingRecords.find(
      (r) => r.tripId === activeTrip.id && r.studentId === student.id && r.verificationStatus === 'VERIFIED'
    );

    if (!record) {
      record = {
        id: `br_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        tripId: activeTrip.id,
        busId: student.assignedBusId,
        studentId: student.id,
        studentUid: student.userId,
        driverUid: activeTrip.driverUid,
        rfidUid: student.rfidUid,
        deviceId: scan.deviceId,
        verificationStatus: 'VERIFIED',
        scannedAt: now,
      };
      db.boardingRecords.unshift(record);

      const confirmAlert: AppNotification = {
        id: buildStableAlertId('boarding_confirmation', `${activeTrip.id}_${student.id}`),
        alertKey: `boarding_${activeTrip.id}_${student.id}`,
        category: 'boarding_confirmation',
        title: `Boarding Confirmed: ${student.name}`,
        message: `${student.name} boarding confirmed on ${scan.busNumber || student.assignedBusId} at ${new Date(now).toLocaleTimeString()}.`,
        sender: req.session?.displayName || 'Scanner Console',
        recipientType: 'student',
        recipientId: student.id,
        busId: student.assignedBusId,
        priority: 'normal',
        readBy: [],
        dismissedBy: [],
        resolvedStatus: 'resolved',
        resolvedBy: req.session?.displayName || 'staff',
        resolutionNote: 'Boarding confirmed by authorized operator.',
        createdAt: now,
        updatedAt: now,
      };
      db.notifications.unshift(confirmAlert);
      broadcastSseEvent('notification', confirmAlert, student.assignedBusId, student.id);
    }

    scan.tripId = activeTrip.id;
    scan.boardingConfirmed = true;
    scan.boardingConfirmedAt = record.scannedAt;
    runtimeStore.save();

    broadcastSseEvent('boarding_verified', { record, studentName: student.name }, student.assignedBusId, student.id);
    broadcastSseEvent('simulation_scan', scan, scan.busId);
    res.json({ scan, boardingRecordId: record.id });
  });

  app.delete('/api/scanner-simulation/clear', requireAuth(['admin']), (_req, res) => {
    const db = runtimeStore.getDb();
    db.simulatedScans = [];
    runtimeStore.save();
    broadcastSseEvent('simulation_scan', { cleared: true });
    res.json({ ok: true });
  });

  // ---------------- Google Maps Config & Opt-In Live Mobile Location ----------------
  app.get('/api/maps/config', requireAuth(), (_req, res) => {
    const apiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
    res.json({ apiKey });
  });

  app.post('/api/mobile-location', requireAuth(), (req: AuthenticatedRequest, res) => {
    const session = req.session;
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    if (!validateGpsTelemetry({ latitude, longitude, gpsFix: true })) {
      res.status(400).json({ error: 'Valid mobile latitude and longitude are required.' });
      return;
    }
    const accuracyRaw = req.body?.accuracyMeters;
    const speedRaw = req.body?.speedKmh;
    const headingRaw = req.body?.heading;
    const requestedBusId = typeof req.body?.busId === 'string' ? req.body.busId.trim() : '';

    const db = runtimeStore.getDb();
    if (!Array.isArray(db.mobileLocations)) {
      db.mobileLocations = [];
    }

    let resolvedBusId: string | undefined;
    if (session.role === 'driver') {
      resolvedBusId = session.assignedBusId;
    } else if (session.role === 'admin' && requestedBusId) {
      const validBus = db.buses.find((b) => b.id === requestedBusId || b.busNumber === requestedBusId);
      resolvedBusId = validBus?.id;
    }

    const now = new Date().toISOString();
    const record: MobileDeviceLocation = {
      userId: session.userId,
      displayName: session.displayName,
      role: session.role,
      busId: resolvedBusId,
      latitude,
      longitude,
      accuracyMeters: typeof accuracyRaw === 'number' && Number.isFinite(accuracyRaw) ? Math.max(1, accuracyRaw) : undefined,
      speedKmh: typeof speedRaw === 'number' && Number.isFinite(speedRaw) ? Math.max(0, speedRaw) : undefined,
      heading: typeof headingRaw === 'number' && Number.isFinite(headingRaw) ? headingRaw : undefined,
      updatedAt: now,
    };

    const idx = db.mobileLocations.findIndex((m) => m.userId === session.userId);
    if (idx >= 0) {
      db.mobileLocations[idx] = record;
    } else {
      db.mobileLocations.push(record);
    }
    runtimeStore.save();
    broadcastSseEvent('mobile_location_update', record, resolvedBusId);
    res.json({ ok: true });
  });

  app.delete('/api/mobile-location', requireAuth(), (req: AuthenticatedRequest, res) => {
    const session = req.session;
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = runtimeStore.getDb();
    if (Array.isArray(db.mobileLocations)) {
      const existing = db.mobileLocations.find((m) => m.userId === session.userId);
      db.mobileLocations = db.mobileLocations.filter((m) => m.userId !== session.userId);
      runtimeStore.save();
      broadcastSseEvent(
        'mobile_location_update',
        { userId: session.userId, removed: true },
        existing?.busId || session.assignedBusId
      );
    }
    res.json({ ok: true });
  });

  app.get('/api/reports/csv', requireAuth(['admin']), (req, res) => {
    const db = runtimeStore.getDb();
    const reportType = String(req.query.type || 'attendance');

    let csv = '';
    if (reportType === 'alerts') {
      csv = exportRowsToCsv(
        ['Notification ID', 'Category', 'Title', 'Priority', 'Resolved Status', 'Resolved By', 'Created At'],
        db.notifications.map((n) => [n.id, n.category, n.title, n.priority, n.resolvedStatus, n.resolvedBy || '', n.createdAt])
      );
    } else if (reportType === 'devices') {
      csv = exportRowsToCsv(
        ['Device ID', 'Label', 'Bus ID', 'Status', 'Firmware', 'Last Seen'],
        db.devices.map((d) => [d.id, d.label, d.busId, d.connectionStatus, d.firmwareVersion || '', d.lastSeenAt || 'Never'])
      );
    } else {
      csv = exportRowsToCsv(
        ['Record ID', 'Trip ID', 'Bus ID', 'Student ID', 'RFID UID', 'Device ID', 'Status', 'Scanned At'],
        db.boardingRecords.map((r) => [r.id, r.tripId, r.busId, r.studentId, r.rfidUid, r.deviceId, r.verificationStatus, r.scannedAt])
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="transitguard-${reportType}-report.csv"`);
    res.send(csv);
  });

  // ---------------- Vite Dev Middleware / Production Static ----------------
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TransitGuard server listening on http://localhost:${PORT}`);
  });
}

startServer();
