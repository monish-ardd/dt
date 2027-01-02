import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AppStateSnapshot,
  AuthSession,
  BoardingRecord,
  Bus,
  BusTrip,
  Driver,
  HardwareDevice,
  AppNotification,
  Route,
  Student,
  SystemSetting,
} from '../types';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from './firebase';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isBootstrappedAdminUser(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

function toIsoString(val: unknown, fallback = new Date().toISOString()): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return fallback;
}

function parseIsoMs(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string' && val) {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

// Tracks last mirrored content signature per Firestore path to avoid redundant writes on polling ticks
const mirroredSignatureCache = new Map<string, string>();
const knownSyncedStudentIds = new Set<string>();
let mirrorInFlight: Promise<void> | null = null;

async function upsertDocWithCreatedAt(
  collectionName: string,
  docId: string,
  createFields: Record<string, unknown>,
  updateFields: Record<string, unknown>,
  signaturePayload: unknown,
  localUpdatedAt?: string
): Promise<void> {
  if (!VALID_ID_RE.test(docId)) return;
  const path = `${collectionName}/${docId}`;
  const sig = JSON.stringify(signaturePayload);
  if (mirroredSignatureCache.get(path) === sig) return;

  const ref = doc(db, collectionName, docId);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ...createFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const remoteMs = parseIsoMs(existingSnap.data()?.updatedAt);
      const localMs = parseIsoMs(localUpdatedAt);
      if (remoteMs > localMs + 1500) {
        mirroredSignatureCache.set(path, sig);
        return;
      }
      await updateDoc(ref, {
        ...updateFields,
        updatedAt: serverTimestamp(),
      });
    }
    mirroredSignatureCache.set(path, sig);
  } catch (error) {
    if (error instanceof Error && error.message.includes('insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

async function setDocWithUpdatedAt(
  collectionName: string,
  docId: string,
  fields: Record<string, unknown>,
  signaturePayload: unknown,
  localUpdatedAt?: string
): Promise<void> {
  if (!VALID_ID_RE.test(docId)) return;
  const path = `${collectionName}/${docId}`;
  const sig = JSON.stringify(signaturePayload);
  if (mirroredSignatureCache.get(path) === sig) return;

  const ref = doc(db, collectionName, docId);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const remoteMs = parseIsoMs(existingSnap.data()?.updatedAt);
      const localMs = parseIsoMs(localUpdatedAt);
      if (remoteMs > localMs + 1500) {
        mirroredSignatureCache.set(path, sig);
        return;
      }
    }
    await setDoc(ref, {
      ...fields,
      updatedAt: serverTimestamp(),
    });
    mirroredSignatureCache.set(path, sig);
  } catch (error) {
    if (error instanceof Error && error.message.includes('insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

/**
 * Ensures the signed-in Firebase user profile document exists in `/users/{uid}`
 * without attempting unauthorized role escalation.
 */
export async function syncFirebaseUserProfile(session: AuthSession): Promise<void> {
  const user = auth.currentUser;
  if (!user || session.authProvider !== 'firebase_google') return;

  const userDocRef = doc(db, 'users', user.uid);
  try {
    const existingSnap = await getDoc(userDocRef);
    const role = user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ? 'admin' : session.role;
    if (!existingSnap.exists()) {
      await setDoc(userDocRef, {
        uid: user.uid,
        email: (user.email || '').slice(0, 200),
        displayName: (user.displayName || session.displayName || 'User').slice(0, 120),
        role,
        studentId: session.studentId || '',
        driverId: session.driverId || '',
        assignedBusId: session.assignedBusId || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userDocRef, {
        displayName: (user.displayName || session.displayName || 'User').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
  }
}

/**
 * Mirrors all operational collections into Firestore when the bootstrapped Admin
 * is signed in via Google Firebase Authentication, enabling cross-device & cross-instance sync.
 */
export async function mirrorSnapshotToFirestoreAsAdmin(snapshot: AppStateSnapshot): Promise<void> {
  if (!isBootstrappedAdminUser()) return;
  if (mirrorInFlight) return mirrorInFlight;

  mirrorInFlight = (async () => {
    try {
      for (const route of snapshot.routes) {
        const fields = {
          id: route.id,
          name: route.name.slice(0, 120),
          code: route.code.slice(0, 24),
          origin: route.origin.slice(0, 120),
          destination: route.destination.slice(0, 120),
          stops: (route.stops || []).slice(0, 30),
        };
        await upsertDocWithCreatedAt(
          'routes',
          route.id,
          fields,
          {
            name: fields.name,
            code: fields.code,
            origin: fields.origin,
            destination: fields.destination,
            stops: fields.stops,
          },
          fields,
          route.updatedAt
        );
      }

      for (const bus of snapshot.buses) {
        const mutable = {
          busNumber: bus.busNumber.slice(0, 32),
          plateNumber: bus.plateNumber.slice(0, 24),
          capacity: Math.max(1, Math.min(120, Number(bus.capacity) || 40)),
          driverId: bus.driverId || '',
          routeId: bus.routeId || '',
          deviceId: bus.deviceId || '',
          status: bus.status,
        };
        await upsertDocWithCreatedAt(
          'buses',
          bus.id,
          { id: bus.id, ...mutable },
          mutable,
          { id: bus.id, ...mutable },
          bus.updatedAt
        );
      }

      for (const driver of snapshot.drivers) {
        const mutable = {
          name: driver.name.slice(0, 120),
          licenseNumber: driver.licenseNumber.slice(0, 40),
          phone: driver.phone.slice(0, 24),
          loginUsername: driver.loginUsername.slice(0, 64),
          userId: driver.userId || '',
          assignedBusId: driver.assignedBusId || '',
        };
        await upsertDocWithCreatedAt(
          'drivers',
          driver.id,
          { id: driver.id, ...mutable },
          mutable,
          { id: driver.id, ...mutable },
          driver.updatedAt
        );
      }

      const currentStudentIds = new Set(snapshot.students.map((s) => s.id));
      for (const prevId of Array.from(knownSyncedStudentIds)) {
        if (!currentStudentIds.has(prevId) && VALID_ID_RE.test(prevId)) {
          try {
            await deleteDoc(doc(db, 'students', prevId));
            mirroredSignatureCache.delete(`students/${prevId}`);
            knownSyncedStudentIds.delete(prevId);
          } catch (error) {
            if (error instanceof Error && error.message.includes('insufficient permissions')) {
              handleFirestoreError(error, OperationType.DELETE, `students/${prevId}`);
            }
          }
        }
      }

      for (const stu of snapshot.students) {
        if (!VALID_ID_RE.test(stu.assignedBusId) || !VALID_ID_RE.test(stu.assignedRouteId)) continue;
        knownSyncedStudentIds.add(stu.id);
        const mutable: Record<string, unknown> = {
          name: stu.name.slice(0, 120),
          admissionNumber: stu.admissionNumber.slice(0, 40),
          rollNumber: stu.rollNumber.slice(0, 20),
          studentClass: stu.studentClass.slice(0, 20),
          section: stu.section.slice(0, 10),
          parentName: stu.parentName.slice(0, 120),
          parentContact: stu.parentContact.slice(0, 24),
          loginUsername: stu.loginUsername.slice(0, 64),
          userId: stu.userId || '',
          assignedBusId: stu.assignedBusId,
          assignedRouteId: stu.assignedRouteId,
          boardingPoint: stu.boardingPoint.slice(0, 120),
          rfidUid: stu.rfidUid.slice(0, 32),
        };
        if (stu.photoUrl) {
          mutable.photoUrl = stu.photoUrl.slice(0, 500);
        }
        await upsertDocWithCreatedAt(
          'students',
          stu.id,
          { id: stu.id, ...mutable },
          mutable,
          { id: stu.id, ...mutable },
          stu.updatedAt
        );
      }

      for (const dev of snapshot.devices) {
        if (!VALID_ID_RE.test(dev.busId)) continue;
        const fields = {
          id: dev.id,
          label: dev.label.slice(0, 80),
          busId: dev.busId,
          connectionStatus: dev.connectionStatus,
          firmwareVersion: (dev.firmwareVersion || '').slice(0, 32),
          lastSeenAt: (dev.lastSeenAt || '').slice(0, 64),
          registrationMode: Boolean(dev.registrationMode),
          lastScannedUid: (dev.lastScannedUid || '').slice(0, 32),
        };
        await setDocWithUpdatedAt('devices', dev.id, fields, fields, dev.updatedAt);
      }

      for (const trip of snapshot.trips) {
        if (!VALID_ID_RE.test(trip.busId) || !VALID_ID_RE.test(trip.routeId)) continue;
        const mutable = {
          busId: trip.busId,
          routeId: trip.routeId,
          driverUid: trip.driverUid || '',
          tripDate: trip.tripDate.slice(0, 20),
          direction: trip.direction,
          status: trip.status,
          boardingDeadline: trip.boardingDeadline.slice(0, 64),
          deadlineEvaluated: Boolean(trip.deadlineEvaluated),
        };
        await upsertDocWithCreatedAt(
          'busTrips',
          trip.id,
          { id: trip.id, ...mutable },
          mutable,
          { id: trip.id, ...mutable },
          trip.updatedAt
        );
      }

      for (const rec of snapshot.boardingRecords.slice(0, 50)) {
        if (!VALID_ID_RE.test(rec.id) || !VALID_ID_RE.test(rec.tripId) || !VALID_ID_RE.test(rec.busId) || !VALID_ID_RE.test(rec.studentId) || !VALID_ID_RE.test(rec.deviceId)) {
          continue;
        }
        const path = `boardingRecords/${rec.id}`;
        if (mirroredSignatureCache.has(path)) continue;
        const ref = doc(db, 'boardingRecords', rec.id);
        try {
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              id: rec.id,
              tripId: rec.tripId,
              busId: rec.busId,
              studentId: rec.studentId,
              studentUid: rec.studentUid || '',
              driverUid: rec.driverUid || '',
              rfidUid: rec.rfidUid.slice(0, 32),
              deviceId: rec.deviceId,
              verificationStatus: rec.verificationStatus,
              scannedAt: serverTimestamp(),
            });
          }
          mirroredSignatureCache.set(path, rec.id);
        } catch (error) {
          if (error instanceof Error && error.message.includes('insufficient permissions')) {
            handleFirestoreError(error, OperationType.CREATE, path);
          }
        }
      }

      for (const gps of snapshot.gpsLocations) {
        if (!VALID_ID_RE.test(gps.busId)) continue;
        const fields: Record<string, unknown> = {
          busId: gps.busId,
          status: gps.status,
        };
        if (typeof gps.latitude === 'number' && gps.latitude >= -90 && gps.latitude <= 90) {
          fields.latitude = gps.latitude;
        }
        if (typeof gps.longitude === 'number' && gps.longitude >= -180 && gps.longitude <= 180) {
          fields.longitude = gps.longitude;
        }
        if (typeof gps.speedKmh === 'number' && gps.speedKmh >= 0 && gps.speedKmh <= 200) {
          fields.speedKmh = gps.speedKmh;
        }
        if (typeof gps.satellites === 'number' && gps.satellites >= 0 && gps.satellites <= 64) {
          fields.satellites = gps.satellites;
        }
        await setDocWithUpdatedAt('gpsLocations', gps.busId, fields, fields, gps.updatedAt);
      }

      for (const notif of snapshot.notifications.slice(0, 30)) {
        const createFields = {
          id: notif.id,
          alertKey: notif.alertKey.slice(0, 128),
          category: notif.category,
          title: notif.title.slice(0, 160),
          message: notif.message.slice(0, 1000),
          sender: notif.sender.slice(0, 120),
          recipientType: notif.recipientType,
          recipientId: notif.recipientId.slice(0, 128),
          busId: (notif.busId || '').slice(0, 128),
          priority: notif.priority,
          readBy: (notif.readBy || []).slice(0, 200),
          dismissedBy: (notif.dismissedBy || []).slice(0, 200),
          resolvedStatus: notif.resolvedStatus,
          resolvedBy: (notif.resolvedBy || '').slice(0, 128),
          resolutionNote: (notif.resolutionNote || '').slice(0, 500),
        };
        const updateFields = {
          readBy: createFields.readBy,
          dismissedBy: createFields.dismissedBy,
          resolvedStatus: createFields.resolvedStatus,
          resolvedBy: createFields.resolvedBy,
          resolutionNote: createFields.resolutionNote,
          priority: createFields.priority,
        };
        await upsertDocWithCreatedAt(
          'notifications',
          notif.id,
          createFields,
          updateFields,
          { ...updateFields, id: notif.id },
          notif.updatedAt
        );
      }

      const s = snapshot.settings;
      const settingFields = {
        id: 'global',
        scannerTimeoutSeconds: Math.max(5, Math.min(600, Number(s.scannerTimeoutSeconds) || 30)),
        gpsTimeoutSeconds: Math.max(5, Math.min(600, Number(s.gpsTimeoutSeconds) || 60)),
        alertSoundMinSeconds: Math.max(3, Math.min(30, Number(s.alertSoundMinSeconds) || 3)),
        autoMissingCheckEnabled: Boolean(s.autoMissingCheckEnabled),
      };
      await setDocWithUpdatedAt('systemSettings', 'global', settingFields, settingFields, s.updatedAt);
    } finally {
      mirrorInFlight = null;
    }
  })();

  return mirrorInFlight;
}

export interface FirestoreSyncPatch {
  buses?: Bus[];
  routes?: Route[];
  drivers?: Driver[];
  students?: Student[];
  deletedStudentIds?: string[];
  devices?: HardwareDevice[];
  trips?: BusTrip[];
  boardingRecords?: BoardingRecord[];
  notifications?: AppNotification[];
  settings?: SystemSetting;
}

/**
 * Subscribes to real-time Firestore collection updates when Firebase Auth is active,
 * allowing cross-device and cross-instance state synchronization.
 */
export function subscribeFirestoreSync(
  session: AuthSession,
  onPatch: (patch: FirestoreSyncPatch) => void,
  onPing: () => void
): Unsubscribe | null {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || session.authProvider !== 'firebase_google') {
    return null;
  }

  const unsubs: Unsubscribe[] = [];

  if (session.role === 'admin' && isBootstrappedAdminUser()) {
    unsubs.push(
      onSnapshot(
        collection(db, 'students'),
        (snap) => {
          const deletedStudentIds = snap
            .docChanges()
            .filter((c) => c.type === 'removed')
            .map((c) => c.doc.id);
          const students: Student[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              name: String(data.name || ''),
              admissionNumber: String(data.admissionNumber || ''),
              rollNumber: String(data.rollNumber || ''),
              studentClass: String(data.studentClass || ''),
              section: String(data.section || ''),
              parentName: String(data.parentName || ''),
              parentContact: String(data.parentContact || ''),
              loginUsername: String(data.loginUsername || ''),
              userId: data.userId ? String(data.userId) : undefined,
              assignedBusId: String(data.assignedBusId || ''),
              assignedRouteId: String(data.assignedRouteId || ''),
              boardingPoint: String(data.boardingPoint || ''),
              rfidUid: String(data.rfidUid || ''),
              photoUrl: data.photoUrl ? String(data.photoUrl) : undefined,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ students, deletedStudentIds });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'students')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'buses'),
        (snap) => {
          const buses: Bus[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              busNumber: String(data.busNumber || ''),
              plateNumber: String(data.plateNumber || ''),
              capacity: Number(data.capacity) || 40,
              driverId: data.driverId ? String(data.driverId) : undefined,
              routeId: data.routeId ? String(data.routeId) : undefined,
              deviceId: data.deviceId ? String(data.deviceId) : undefined,
              status: (data.status as Bus['status']) || 'active',
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ buses });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'buses')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'drivers'),
        (snap) => {
          const drivers: Driver[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              name: String(data.name || ''),
              licenseNumber: String(data.licenseNumber || ''),
              phone: String(data.phone || ''),
              loginUsername: String(data.loginUsername || ''),
              userId: data.userId ? String(data.userId) : undefined,
              assignedBusId: data.assignedBusId ? String(data.assignedBusId) : undefined,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ drivers });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'drivers')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'routes'),
        (snap) => {
          const routes: Route[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              name: String(data.name || ''),
              code: String(data.code || ''),
              origin: String(data.origin || ''),
              destination: String(data.destination || ''),
              stops: Array.isArray(data.stops) ? data.stops : [],
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ routes });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'routes')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'devices'),
        (snap) => {
          const devices: HardwareDevice[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              label: String(data.label || ''),
              busId: String(data.busId || ''),
              connectionStatus: (data.connectionStatus as HardwareDevice['connectionStatus']) || 'SCANNER DISCONNECTED',
              firmwareVersion: data.firmwareVersion ? String(data.firmwareVersion) : undefined,
              lastSeenAt: data.lastSeenAt ? String(data.lastSeenAt) : undefined,
              registrationMode: Boolean(data.registrationMode),
              lastScannedUid: data.lastScannedUid ? String(data.lastScannedUid) : undefined,
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ devices });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'devices')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'busTrips'),
        (snap) => {
          const trips: BusTrip[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              busId: String(data.busId || ''),
              routeId: String(data.routeId || ''),
              driverUid: data.driverUid ? String(data.driverUid) : undefined,
              tripDate: String(data.tripDate || ''),
              direction: (data.direction as BusTrip['direction']) || 'morning_pickup',
              status: (data.status as BusTrip['status']) || 'scheduled',
              boardingDeadline: String(data.boardingDeadline || ''),
              deadlineEvaluated: Boolean(data.deadlineEvaluated),
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ trips });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'busTrips')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'notifications'),
        (snap) => {
          const notifications: AppNotification[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              alertKey: String(data.alertKey || ''),
              category: data.category as AppNotification['category'],
              title: String(data.title || ''),
              message: String(data.message || ''),
              sender: String(data.sender || ''),
              recipientType: data.recipientType as AppNotification['recipientType'],
              recipientId: String(data.recipientId || ''),
              busId: data.busId ? String(data.busId) : undefined,
              priority: data.priority as AppNotification['priority'],
              readBy: Array.isArray(data.readBy) ? data.readBy : [],
              dismissedBy: Array.isArray(data.dismissedBy) ? data.dismissedBy : [],
              resolvedStatus: (data.resolvedStatus as AppNotification['resolvedStatus']) || 'unresolved',
              resolvedBy: data.resolvedBy ? String(data.resolvedBy) : undefined,
              resolutionNote: data.resolutionNote ? String(data.resolutionNote) : undefined,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          onPatch({ notifications });
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'systemSettings', 'global'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          const settings: SystemSetting = {
            id: 'global',
            scannerTimeoutSeconds: Number(data.scannerTimeoutSeconds) || 30,
            gpsTimeoutSeconds: Number(data.gpsTimeoutSeconds) || 60,
            alertSoundMinSeconds: Number(data.alertSoundMinSeconds) || 3,
            autoMissingCheckEnabled: Boolean(data.autoMissingCheckEnabled),
            updatedAt: toIsoString(data.updatedAt),
          };
          onPatch({ settings });
        },
        (error) => handleFirestoreError(error, OperationType.GET, 'systemSettings/global')
      )
    );
  } else {
    // Non-admin Google users subscribe to shared read-allowed collections
    unsubs.push(
      onSnapshot(
        collection(db, 'buses'),
        () => onPing(),
        (error) => handleFirestoreError(error, OperationType.LIST, 'buses')
      ),
      onSnapshot(
        collection(db, 'busTrips'),
        () => onPing(),
        (error) => handleFirestoreError(error, OperationType.LIST, 'busTrips')
      ),
      onSnapshot(
        doc(db, 'systemSettings', 'global'),
        () => onPing(),
        (error) => handleFirestoreError(error, OperationType.GET, 'systemSettings/global')
      )
    );
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
