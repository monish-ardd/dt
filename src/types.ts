export type UserRole = 'admin' | 'student' | 'driver';

export type ScannerConnectionStatus = 'SCANNER CONNECTED' | 'SCANNER DISCONNECTED';

export type StudentBoardingStatus =
  | 'VERIFIED'
  | 'NOT VERIFIED'
  | 'WAITING FOR RFID SCAN'
  | 'SCANNER DISCONNECTED';

export type NotificationCategory =
  | 'missing_student'
  | 'bus_delay'
  | 'route_change'
  | 'emergency_announcement'
  | 'general_announcement'
  | 'rfid_hardware_problem'
  | 'boarding_confirmation';

export type NotificationPriority = 'low' | 'normal' | 'high' | 'critical';

export interface RouteStop {
  id: string;
  name: string;
  scheduledTime: string;
  lat?: number;
  lng?: number;
  order: number;
}

export interface Route {
  id: string;
  name: string;
  code: string;
  origin: string;
  destination: string;
  stops: RouteStop[];
  createdAt: string;
  updatedAt: string;
}

export interface Bus {
  id: string;
  busNumber: string;
  plateNumber: string;
  capacity: number;
  driverId?: string;
  driverUid?: string;
  routeId?: string;
  deviceId?: string;
  status: 'active' | 'idle' | 'maintenance';
  createdAt: string;
  updatedAt: string;
}

export interface Driver {
  id: string;
  name: string;
  licenseNumber: string;
  phone: string;
  loginUsername: string;
  userId?: string;
  assignedBusId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  name: string;
  admissionNumber: string;
  rollNumber: string;
  studentClass: string;
  section: string;
  parentName: string;
  parentContact: string;
  loginUsername: string;
  userId?: string;
  driverUid?: string;
  assignedBusId: string;
  assignedRouteId: string;
  boardingPoint: string;
  rfidUid: string;
  photoUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RfidCard {
  uid: string;
  studentId: string;
  cardType: 'MIFARE_CLASSIC_1K' | 'MIFARE_ULTRALIGHT' | 'NTAG_COMPATIBLE';
  status: 'active' | 'revoked' | 'lost';
  createdAt: string;
  updatedAt: string;
}

export interface HardwareDevice {
  id: string;
  label: string;
  busId: string;
  connectionStatus: ScannerConnectionStatus;
  firmwareVersion?: string;
  wifiRssi?: number;
  ipAddress?: string;
  lastSeenAt?: string;
  registrationMode: boolean;
  lastScannedUid?: string;
  lastUnregisteredUid?: string;
  lastUnregisteredAt?: string;
  updatedAt: string;
}

export interface HardwareErrorLog {
  id: string;
  deviceId: string;
  busId: string;
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  createdAt: string;
}

export interface BusTrip {
  id: string;
  busId: string;
  routeId: string;
  driverUid?: string;
  tripDate: string;
  direction: 'morning_pickup' | 'afternoon_drop';
  status: 'scheduled' | 'in_progress' | 'completed';
  boardingDeadline: string;
  deadlineEvaluated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BoardingRecord {
  id: string;
  tripId: string;
  busId: string;
  studentId: string;
  studentUid?: string;
  driverUid?: string;
  rfidUid: string;
  deviceId: string;
  verificationStatus: 'VERIFIED' | 'NOT VERIFIED';
  scannedAt: string;
}

export interface GpsLocation {
  busId: string;
  status: 'GPS ACTIVE' | 'GPS UNAVAILABLE';
  latitude?: number;
  longitude?: number;
  speedKmh?: number;
  satellites?: number;
  trail?: { lat: number; lng: number; at: string }[];
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  alertKey: string;
  category: NotificationCategory;
  title: string;
  message: string;
  sender: string;
  recipientType: 'all' | 'bus' | 'student' | 'admin' | 'driver';
  recipientId: string;
  busId?: string;
  priority: NotificationPriority;
  readBy: string[];
  dismissedBy: string[];
  resolvedStatus: 'unresolved' | 'resolved';
  resolvedBy?: string;
  resolutionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlertHistoryEntry {
  id: string;
  notificationId: string;
  action: 'created' | 'dismissed' | 'resurfaced' | 'resolved' | 'note_added';
  actorUid: string;
  actorRole: 'admin' | 'driver' | 'system';
  note?: string;
  createdAt: string;
}

export interface SystemSetting {
  id: string;
  scannerTimeoutSeconds: number;
  gpsTimeoutSeconds: number;
  alertSoundMinSeconds: number;
  autoMissingCheckEnabled: boolean;
  updatedAt: string;
}

export interface AuthSession {
  userId: string;
  role: UserRole;
  displayName: string;
  email?: string;
  username?: string;
  studentId?: string;
  driverId?: string;
  assignedBusId?: string;
  token: string;
  authProvider: 'firebase_google' | 'credentials';
}

export interface SimulatedScanRecord {
  id: string;
  mode: 'HARDWARE_SIMULATION';
  isDemo: true;
  status: 'VERIFIED' | 'NOT VERIFIED';
  studentId?: string;
  studentName?: string;
  admissionNumber?: string;
  studentClass?: string;
  section?: string;
  rollNumber?: string;
  boardingPoint?: string;
  parentName?: string;
  parentContact?: string;
  busId?: string;
  busNumber?: string;
  routeCode?: string;
  routeName?: string;
  rfidUid: string;
  deviceId: string;
  tripId?: string;
  boardingConfirmed: boolean;
  boardingConfirmedAt?: string;
  operatorName: string;
  scannedAt: string;
}

export interface MobileDeviceLocation {
  userId: string;
  displayName: string;
  role: UserRole;
  busId?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  speedKmh?: number;
  heading?: number;
  updatedAt: string;
}

export interface AppStateSnapshot {
  isDevelopmentEnvironment: boolean;
  students: Student[];
  buses: Bus[];
  drivers: Driver[];
  routes: Route[];
  rfidCards: RfidCard[];
  devices: HardwareDevice[];
  deviceLogs: HardwareErrorLog[];
  trips: BusTrip[];
  boardingRecords: BoardingRecord[];
  simulatedScans: SimulatedScanRecord[];
  gpsLocations: GpsLocation[];
  mobileLocations?: MobileDeviceLocation[];
  notifications: AppNotification[];
  alertHistory: AlertHistoryEntry[];
  settings: SystemSetting;
}
