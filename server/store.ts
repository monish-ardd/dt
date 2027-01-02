import fs from 'node:fs';
import path from 'node:path';
import type {
  AlertHistoryEntry,
  AppNotification,
  AppStateSnapshot,
  BoardingRecord,
  Bus,
  BusTrip,
  Driver,
  GpsLocation,
  HardwareDevice,
  HardwareErrorLog,
  RfidCard,
  Route,
  SimulatedScanRecord,
  Student,
  SystemSetting,
} from '../src/types';
import { hashScryptSecret } from './auth';

export interface CredentialRecord {
  id: string;
  username: string;
  passwordHash: string;
  role: 'admin' | 'student' | 'driver';
  displayName: string;
  studentId?: string;
  driverId?: string;
  assignedBusId?: string;
}

export interface DeviceSecretRecord {
  deviceId: string;
  secretHash: string;
}

export interface PersistedDatabase extends AppStateSnapshot {
  credentials: CredentialRecord[];
  deviceSecrets: DeviceSecretRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'runtime-db.json');

function ensureAdminPortalCredential(db: PersistedDatabase): void {
  const adminSecret = process.env.ADMIN_PORTAL_PASSWORD?.trim() || '3dthinkers';
  const passwordHash = hashScryptSecret(adminSecret);
  const existing = db.credentials.find((c) => c.id === 'cred_admin_portal');
  if (existing) {
    existing.username = 'admin';
    existing.passwordHash = passwordHash;
    existing.role = 'admin';
    existing.displayName = 'Transport Administrator';
  } else {
    db.credentials.unshift({
      id: 'cred_admin_portal',
      username: 'admin',
      passwordHash,
      role: 'admin',
      displayName: 'Transport Administrator',
    });
  }
}

function buildInitialDevelopmentDb(): PersistedDatabase {
  const isDev = process.env.NODE_ENV !== 'production';
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  // Set deadline 25 minutes from now so trips start in WAITING FOR RFID SCAN and can be evaluated cleanly
  const deadline = new Date(Date.now() + 25 * 60 * 1000).toISOString();

  if (!isDev) {
    return {
      isDevelopmentEnvironment: false,
      students: [],
      buses: [],
      drivers: [],
      routes: [],
      rfidCards: [],
      devices: [],
      deviceLogs: [],
      trips: [],
      boardingRecords: [],
      simulatedScans: [],
      gpsLocations: [],
      mobileLocations: [],
      notifications: [],
      alertHistory: [],
      settings: {
        id: 'global',
        scannerTimeoutSeconds: 30,
        gpsTimeoutSeconds: 60,
        alertSoundMinSeconds: 3,
        autoMissingCheckEnabled: true,
        updatedAt: now,
      },
      credentials: [],
      deviceSecrets: [],
    };
  }

  // Academic Development Sample Data
  // CRITICAL: Zero fake boarding records, scanners start DISCONNECTED, GPS starts UNAVAILABLE.
  const routes: Route[] = [
    {
      id: 'route_north',
      name: 'Porur – CIT Chennai Express',
      code: 'RT-01',
      origin: 'Porur Junction',
      destination: 'CIT Chennai Main Gate',
      stops: [
        { id: 'stop_n1', name: 'Porur Junction', scheduledTime: '07:20', lat: 13.0357, lng: 80.1582, order: 1 },
        { id: 'stop_n2', name: 'Kundrathur Bus Stand', scheduledTime: '07:40', lat: 12.9974, lng: 80.0966, order: 2 },
        { id: 'stop_n3', name: 'CIT Chennai Main Gate', scheduledTime: '08:00', lat: 12.97141, lng: 80.04383, order: 3 },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'route_south',
      name: 'Tambaram – CIT Chennai Shuttle',
      code: 'RT-02',
      origin: 'Tambaram',
      destination: 'CIT Chennai Campus',
      stops: [
        { id: 'stop_s1', name: 'Tambaram', scheduledTime: '07:25', lat: 12.9246, lng: 80.1271, order: 1 },
        { id: 'stop_s2', name: 'Kundrathur', scheduledTime: '07:45', lat: 12.9974, lng: 80.0966, order: 2 },
        { id: 'stop_s3', name: 'CIT Chennai Campus', scheduledTime: '08:00', lat: 12.97141, lng: 80.04383, order: 3 },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const drivers: Driver[] = [
    {
      id: 'drv_01',
      name: 'Rajesh Kumar',
      licenseNumber: 'DL-KA01-99412',
      phone: '+1-555-0141',
      loginUsername: 'driver.rajesh',
      assignedBusId: 'bus_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'drv_02',
      name: 'Elena Vance',
      licenseNumber: 'DL-KA01-88219',
      phone: '+1-555-0142',
      loginUsername: 'driver.elena',
      assignedBusId: 'bus_02',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const buses: Bus[] = [
    {
      id: 'bus_01',
      busNumber: 'BUS-101',
      plateNumber: 'SCH-4401',
      capacity: 40,
      driverId: 'drv_01',
      routeId: 'route_north',
      deviceId: 'esp32_bus_01',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bus_02',
      busNumber: 'BUS-102',
      plateNumber: 'SCH-4402',
      capacity: 36,
      driverId: 'drv_02',
      routeId: 'route_south',
      deviceId: 'esp32_bus_02',
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const students: Student[] = [
    {
      id: 'stu_01',
      name: 'Aarav Sharma',
      admissionNumber: 'ADM-2026-101',
      rollNumber: '12',
      studentClass: '9',
      section: 'A',
      parentName: 'Rohan Sharma',
      parentContact: '+1-555-0201',
      loginUsername: 'aarav101',
      assignedBusId: 'bus_01',
      assignedRouteId: 'route_north',
      boardingPoint: 'Porur Junction',
      rfidUid: '04:A3:2B:1C',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'stu_02',
      name: 'Maya Lin',
      admissionNumber: 'ADM-2026-102',
      rollNumber: '18',
      studentClass: '9',
      section: 'A',
      parentName: 'Wei Lin',
      parentContact: '+1-555-0202',
      loginUsername: 'maya102',
      assignedBusId: 'bus_01',
      assignedRouteId: 'route_north',
      boardingPoint: 'Kundrathur Bus Stand',
      rfidUid: '1A:4F:92:0E',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'stu_03',
      name: 'Liam OConnor',
      admissionNumber: 'ADM-2026-103',
      rollNumber: '07',
      studentClass: '10',
      section: 'B',
      parentName: 'Claire OConnor',
      parentContact: '+1-555-0203',
      loginUsername: 'liam103',
      assignedBusId: 'bus_02',
      assignedRouteId: 'route_south',
      boardingPoint: 'Tambaram',
      rfidUid: '7C:11:84:3B',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const rfidCards: RfidCard[] = students.map((s) => ({
    uid: s.rfidUid,
    studentId: s.id,
    cardType: 'MIFARE_CLASSIC_1K',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  }));

  const devices: HardwareDevice[] = [
    {
      id: 'esp32_bus_01',
      label: 'ESP32-RC522 Bus 101 Front Door',
      busId: 'bus_01',
      connectionStatus: 'SCANNER DISCONNECTED',
      firmwareVersion: '1.0.0-esp32',
      registrationMode: false,
      updatedAt: now,
    },
    {
      id: 'esp32_bus_02',
      label: 'ESP32-RC522 Bus 102 Front Door',
      busId: 'bus_02',
      connectionStatus: 'SCANNER DISCONNECTED',
      firmwareVersion: '1.0.0-esp32',
      registrationMode: false,
      updatedAt: now,
    },
  ];

  const trips: BusTrip[] = [
    {
      id: `trip_bus01_${today.replace(/-/g, '')}_am`,
      busId: 'bus_01',
      routeId: 'route_north',
      tripDate: today,
      direction: 'morning_pickup',
      status: 'in_progress',
      boardingDeadline: deadline,
      deadlineEvaluated: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const gpsLocations: GpsLocation[] = [
    {
      busId: 'bus_01',
      status: 'GPS UNAVAILABLE',
      updatedAt: now,
    },
    {
      busId: 'bus_02',
      status: 'GPS UNAVAILABLE',
      updatedAt: now,
    },
  ];

  const notifications: AppNotification[] = [];
  const alertHistory: AlertHistoryEntry[] = [];
  const deviceLogs: HardwareErrorLog[] = [];
  const boardingRecords: BoardingRecord[] = [];
  const simulatedScans: SimulatedScanRecord[] = [];

  const credentials: CredentialRecord[] = [
    {
      id: 'cred_admin_dev',
      username: 'admin.dev',
      passwordHash: hashScryptSecret('dev-admin-2026'),
      role: 'admin',
      displayName: 'Transport Admin (Dev)',
    },
    {
      id: 'cred_stu_01',
      username: 'aarav101',
      passwordHash: hashScryptSecret('student-101'),
      role: 'student',
      displayName: 'Aarav Sharma',
      studentId: 'stu_01',
      assignedBusId: 'bus_01',
    },
    {
      id: 'cred_stu_02',
      username: 'maya102',
      passwordHash: hashScryptSecret('student-102'),
      role: 'student',
      displayName: 'Maya Lin',
      studentId: 'stu_02',
      assignedBusId: 'bus_01',
    },
    {
      id: 'cred_stu_03',
      username: 'liam103',
      passwordHash: hashScryptSecret('student-103'),
      role: 'student',
      displayName: 'Liam OConnor',
      studentId: 'stu_03',
      assignedBusId: 'bus_02',
    },
    {
      id: 'cred_drv_01',
      username: 'driver.rajesh',
      passwordHash: hashScryptSecret('driver-101'),
      role: 'driver',
      displayName: 'Rajesh Kumar',
      driverId: 'drv_01',
      assignedBusId: 'bus_01',
    },
    {
      id: 'cred_drv_02',
      username: 'driver.elena',
      passwordHash: hashScryptSecret('driver-102'),
      role: 'driver',
      displayName: 'Elena Vance',
      driverId: 'drv_02',
      assignedBusId: 'bus_02',
    },
  ];

  const deviceSecrets: DeviceSecretRecord[] = [
    {
      deviceId: 'esp32_bus_01',
      secretHash: hashScryptSecret(process.env.ESP32_BOOTSTRAP_SECRET || 'dev-esp32-bus01-secret'),
    },
    {
      deviceId: 'esp32_bus_02',
      secretHash: hashScryptSecret(process.env.ESP32_BOOTSTRAP_SECRET || 'dev-esp32-bus02-secret'),
    },
  ];

  return {
    isDevelopmentEnvironment: true,
    students,
    buses,
    drivers,
    routes,
    rfidCards,
    devices,
    deviceLogs,
    trips,
    boardingRecords,
    simulatedScans,
    gpsLocations,
    mobileLocations: [],
    notifications,
    alertHistory,
    settings: {
      id: 'global',
      scannerTimeoutSeconds: 30,
      gpsTimeoutSeconds: 60,
      alertSoundMinSeconds: 3,
      autoMissingCheckEnabled: true,
      updatedAt: now,
    },
    credentials,
    deviceSecrets,
  };
}

class RuntimeStore {
  private data: PersistedDatabase;

  constructor() {
    this.data = this.loadOrInit();
  }

  private loadOrInit(): PersistedDatabase {
    try {
      if (fs.existsSync(DB_PATH)) {
        const raw = fs.readFileSync(DB_PATH, 'utf8');
        const parsed = JSON.parse(raw) as PersistedDatabase;
        if (!Array.isArray(parsed.simulatedScans)) {
          parsed.simulatedScans = [];
        }
        if (!Array.isArray(parsed.mobileLocations)) {
          parsed.mobileLocations = [];
        }
        if (!Array.isArray(parsed.credentials)) {
          parsed.credentials = [];
        }
        // Migrate legacy Bengaluru sample routes to CIT Chennai campus routes
        const migrateTime = new Date().toISOString();
        if (Array.isArray(parsed.routes)) {
          parsed.routes = parsed.routes.map((r) => {
            const hasOldBengaluruStops = r.stops?.some((s) => typeof s.lng === 'number' && s.lng < 78);
            if (r.id === 'route_north' && hasOldBengaluruStops) {
              return {
                ...r,
                name: 'Porur – CIT Chennai Express',
                origin: 'Porur Junction',
                destination: 'CIT Chennai Main Gate',
                stops: [
                  { id: 'stop_n1', name: 'Porur Junction', scheduledTime: '07:20', lat: 13.0357, lng: 80.1582, order: 1 },
                  { id: 'stop_n2', name: 'Kundrathur Bus Stand', scheduledTime: '07:40', lat: 12.9974, lng: 80.0966, order: 2 },
                  { id: 'stop_n3', name: 'CIT Chennai Main Gate', scheduledTime: '08:00', lat: 12.97141, lng: 80.04383, order: 3 },
                ],
                updatedAt: migrateTime,
              };
            }
            if (r.id === 'route_south' && hasOldBengaluruStops) {
              return {
                ...r,
                name: 'Tambaram – CIT Chennai Shuttle',
                origin: 'Tambaram',
                destination: 'CIT Chennai Campus',
                stops: [
                  { id: 'stop_s1', name: 'Tambaram', scheduledTime: '07:25', lat: 12.9246, lng: 80.1271, order: 1 },
                  { id: 'stop_s2', name: 'Kundrathur', scheduledTime: '07:45', lat: 12.9974, lng: 80.0966, order: 2 },
                  { id: 'stop_s3', name: 'CIT Chennai Campus', scheduledTime: '08:00', lat: 12.97141, lng: 80.04383, order: 3 },
                ],
                updatedAt: migrateTime,
              };
            }
            return r;
          });
        }
        ensureAdminPortalCredential(parsed);
        this.save(parsed);
        return parsed;
      }
    } catch (err) {
      console.error('Failed to read runtime-db.json, initializing fresh store:', err);
    }
    const fresh = buildInitialDevelopmentDb();
    ensureAdminPortalCredential(fresh);
    this.save(fresh);
    return fresh;
  }

  public getDb(): PersistedDatabase {
    return this.data;
  }

  public save(nextData?: PersistedDatabase): void {
    if (nextData) {
      this.data = nextData;
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  }
}

export const runtimeStore = new RuntimeStore();
