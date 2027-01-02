import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bus as BusIcon,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Plus,
  Radio,
  RotateCcw,
  Route as RouteIcon,
  ScanLine,
  Settings,
  ShieldAlert,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AppStateSnapshot,
  AuthSession,
  NotificationCategory,
  NotificationPriority,
  Student,
} from '../types';
import { apiClient } from '../lib/api';
import { evaluateTripBoarding } from '../utils/safetyRules';
import { AttendanceChart } from './AttendanceChart';
import { InteractiveMap } from './InteractiveMap';
import { ScannerSection } from './ScannerSection';
import { SoundControlBar } from './SoundControlBar';
import { WiringDiagrams } from './WiringDiagrams';

type AdminTab =
  | 'overview'
  | 'scanner'
  | 'map'
  | 'students'
  | 'fleet'
  | 'trips'
  | 'notifications'
  | 'hardware'
  | 'reports'
  | 'settings';

interface AdminDashboardProps {
  session: AuthSession;
  state: AppStateSnapshot;
  darkMode: boolean;
  audioUnlocked: boolean;
  muted: boolean;
  volume: number;
  browserPushStatus: string;
  capturedRfidUid: string | null;
  onClearCapturedRfid: () => void;
  onToggleDarkMode: () => void;
  onUnlockAudio: () => Promise<void>;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onEnableBrowserPush: () => Promise<void>;
  onRefreshState: () => Promise<void>;
  onLogout: () => void;
}

export function AdminDashboard({
  session,
  state,
  darkMode,
  audioUnlocked,
  muted,
  volume,
  browserPushStatus,
  capturedRfidUid,
  onClearCapturedRfid,
  onToggleDarkMode,
  onUnlockAudio,
  onToggleMute,
  onVolumeChange,
  onEnableBrowserPush,
  onRefreshState,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [filterBus, setFilterBus] = useState('all');
  const [filterRoute, setFilterRoute] = useState('all');
  const [filterClass, setFilterClass] = useState('all');
  const [filterDate, setFilterDate] = useState('');
  const [filterSearch, setFilterSearch] = useState('');

  // Student Registration Form State
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [stuForm, setStuForm] = useState({
    name: '',
    admissionNumber: '',
    rollNumber: '',
    studentClass: '',
    section: '',
    parentName: '',
    parentContact: '',
    loginUsername: '',
    loginPassword: '',
    assignedBusId: state.buses[0]?.id || '',
    assignedRouteId: state.routes[0]?.id || '',
    boardingPoint: '',
    rfidUid: '',
    cardType: 'MIFARE_CLASSIC_1K',
    photoUrl: '',
  });
  const [regDeviceId, setRegDeviceId] = useState(state.devices[0]?.id || '');

  // Fleet Forms
  const [busForm, setBusForm] = useState({ busNumber: '', plateNumber: '', capacity: 40, routeId: state.routes[0]?.id || '', driverId: '' });
  const [driverForm, setDriverForm] = useState({ name: '', licenseNumber: '', phone: '', loginUsername: '', loginPassword: '', assignedBusId: state.buses[0]?.id || '' });
  const [routeForm, setRouteForm] = useState({ name: '', code: '', origin: '', destination: '', stopsText: 'Stop 1 (07:20), Stop 2 (07:40)' });

  // Trip Form
  const [tripForm, setTripForm] = useState({
    busId: state.buses[0]?.id || '',
    routeId: state.routes[0]?.id || '',
    direction: 'morning_pickup' as 'morning_pickup' | 'afternoon_drop',
    boardingDeadlineMinutes: 15,
    startImmediately: true,
  });

  // Notification Form
  const [notifForm, setNotifForm] = useState({
    title: '',
    message: '',
    category: 'emergency_announcement' as NotificationCategory,
    priority: 'high' as NotificationPriority,
    recipientType: 'all' as 'all' | 'bus' | 'student' | 'driver',
    recipientId: 'all',
  });
  const [alertFilter, setAlertFilter] = useState<'active' | 'dismissed' | 'resolved'>('active');
  const [resolveNoteMap, setResolveNoteMap] = useState<Record<string, string>>({});

  // Device Registration Form
  const [newDeviceForm, setNewDeviceForm] = useState({ id: '', label: '', busId: state.buses[0]?.id || '' });
  const [revealedSecret, setRevealedSecret] = useState<{ deviceId: string; secret: string } | null>(null);

  // Settings Form
  const [settingsForm, setSettingsForm] = useState(state.settings);

  React.useEffect(() => {
    setSettingsForm(state.settings);
  }, [state.settings]);

  React.useEffect(() => {
    const firstBusId = state.buses[0]?.id || '';
    const firstRouteId = state.routes[0]?.id || '';
    const firstDeviceId = state.devices[0]?.id || '';

    if (firstBusId) {
      setStuForm((prev) =>
        !prev.assignedBusId || !state.buses.some((b) => b.id === prev.assignedBusId)
          ? { ...prev, assignedBusId: firstBusId }
          : prev
      );
      setDriverForm((prev) =>
        !prev.assignedBusId || !state.buses.some((b) => b.id === prev.assignedBusId)
          ? { ...prev, assignedBusId: firstBusId }
          : prev
      );
      setTripForm((prev) =>
        !prev.busId || !state.buses.some((b) => b.id === prev.busId)
          ? { ...prev, busId: firstBusId }
          : prev
      );
      setNewDeviceForm((prev) =>
        !prev.busId || !state.buses.some((b) => b.id === prev.busId)
          ? { ...prev, busId: firstBusId }
          : prev
      );
    }

    if (firstRouteId) {
      setStuForm((prev) =>
        !prev.assignedRouteId || !state.routes.some((r) => r.id === prev.assignedRouteId)
          ? { ...prev, assignedRouteId: firstRouteId }
          : prev
      );
      setBusForm((prev) =>
        !prev.routeId || !state.routes.some((r) => r.id === prev.routeId)
          ? { ...prev, routeId: firstRouteId }
          : prev
      );
      setTripForm((prev) =>
        !prev.routeId || !state.routes.some((r) => r.id === prev.routeId)
          ? { ...prev, routeId: firstRouteId }
          : prev
      );
    }

    if (firstDeviceId) {
      setRegDeviceId((prev) => (!prev || !state.devices.some((d) => d.id === prev) ? firstDeviceId : prev));
    }
  }, [state.buses, state.routes, state.devices]);

  // Apply captured physical RFID UID into student form when admin is in registration mode
  React.useEffect(() => {
    if (capturedRfidUid) {
      setStuForm((prev) => ({ ...prev, rfidUid: capturedRfidUid }));
      setFeedback({ type: 'ok', text: `Physical RFID card captured: ${capturedRfidUid}` });
      onClearCapturedRfid();
    }
  }, [capturedRfidUid, onClearCapturedRfid]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
  };

  // KPI computations
  const kpis = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const activeBuses = state.buses.filter((b) => b.status === 'active').length;
    const connectedScanners = state.devices.filter((d) => d.connectionStatus === 'SCANNER CONNECTED').length;
    const disconnectedScanners = state.devices.filter((d) => d.connectionStatus === 'SCANNER DISCONNECTED').length;
    const todayTrips = state.trips.filter((t) => t.tripDate === today);

    const verifiedStudentIds = new Set<string>();
    for (const trip of state.trips.filter((t) => t.status === 'in_progress')) {
      for (const rec of state.boardingRecords) {
        if (rec.tripId === trip.id && rec.verificationStatus === 'VERIFIED') {
          verifiedStudentIds.add(rec.studentId);
        }
      }
    }

    const studentsBoarded = verifiedStudentIds.size;
    const studentsNotYetVerified = Math.max(0, state.students.length - studentsBoarded);
    const unresolvedAlerts = state.notifications.filter((n) => n.resolvedStatus === 'unresolved').length;

    return {
      totalStudents: state.students.length,
      totalBuses: state.buses.length,
      activeBuses,
      connectedScanners,
      disconnectedScanners,
      studentsBoarded,
      studentsNotYetVerified,
      unresolvedAlerts,
      todayTripsCount: todayTrips.length,
    };
  }, [state]);

  const filteredStudents = useMemo(() => {
    return state.students.filter((s) => {
      if (filterBus !== 'all' && s.assignedBusId !== filterBus) return false;
      if (filterRoute !== 'all' && s.assignedRouteId !== filterRoute) return false;
      if (filterClass !== 'all' && s.studentClass !== filterClass) return false;
      if (filterSearch.trim()) {
        const q = filterSearch.toLowerCase();
        if (
          !s.name.toLowerCase().includes(q) &&
          !s.admissionNumber.toLowerCase().includes(q) &&
          !s.rfidUid.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [state.students, filterBus, filterRoute, filterClass, filterSearch]);

  const filteredBoardingRecords = useMemo(() => {
    return state.boardingRecords.filter((r) => {
      if (filterBus !== 'all' && r.busId !== filterBus) return false;
      if (filterDate && !r.scannedAt.startsWith(filterDate)) return false;
      const stu = state.students.find((s) => s.id === r.studentId);
      if (filterRoute !== 'all' && stu?.assignedRouteId !== filterRoute) return false;
      if (filterClass !== 'all' && stu?.studentClass !== filterClass) return false;
      if (filterSearch.trim()) {
        const q = filterSearch.toLowerCase();
        if (!stu?.name.toLowerCase().includes(q) && !r.rfidUid.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [state.boardingRecords, state.students, filterBus, filterRoute, filterClass, filterDate, filterSearch]);

  const filteredAlerts = useMemo(() => {
    return state.notifications.filter((n) => {
      const isDismissed = n.dismissedBy.includes(session.userId);
      if (alertFilter === 'resolved') return n.resolvedStatus === 'resolved';
      if (alertFilter === 'dismissed') return n.resolvedStatus === 'unresolved' && isDismissed;
      return n.resolvedStatus === 'unresolved' && !isDismissed;
    });
  }, [state.notifications, alertFilter, session.userId]);

  const uniqueClasses = useMemo(
    () => Array.from(new Set(state.students.map((s) => s.studentClass))).sort(),
    [state.students]
  );

  // Handlers
  const handleSubmitStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingStudentId) {
        await apiClient.updateStudent(session.token, editingStudentId, stuForm);
        showNotice('ok', 'Student record updated.');
        setEditingStudentId(null);
      } else {
        await apiClient.createStudent(session.token, stuForm);
        showNotice('ok', `Student ${stuForm.name} registered with RFID UID ${stuForm.rfidUid.toUpperCase()}.`);
      }
      setStuForm({
        name: '',
        admissionNumber: '',
        rollNumber: '',
        studentClass: '',
        section: '',
        parentName: '',
        parentContact: '',
        loginUsername: '',
        loginPassword: '',
        assignedBusId: state.buses[0]?.id || '',
        assignedRouteId: state.routes[0]?.id || '',
        boardingPoint: '',
        rfidUid: '',
        cardType: 'MIFARE_CLASSIC_1K',
        photoUrl: '',
      });
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to save student.');
    }
  };

  const startEditStudent = (s: Student) => {
    setEditingStudentId(s.id);
    setStuForm({
      name: s.name,
      admissionNumber: s.admissionNumber,
      rollNumber: s.rollNumber,
      studentClass: s.studentClass,
      section: s.section,
      parentName: s.parentName,
      parentContact: s.parentContact,
      loginUsername: s.loginUsername,
      loginPassword: '',
      assignedBusId: s.assignedBusId,
      assignedRouteId: s.assignedRouteId,
      boardingPoint: s.boardingPoint,
      rfidUid: s.rfidUid,
      cardType: 'MIFARE_CLASSIC_1K',
      photoUrl: s.photoUrl || '',
    });
  };

  const handleDeleteStudent = async (id: string, name: string) => {
    try {
      await apiClient.deleteStudent(session.token, id);
      showNotice('ok', `Removed student ${name}.`);
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to delete student.');
    }
  };

  const handleToggleRegistrationMode = async () => {
    const dev = state.devices.find((d) => d.id === regDeviceId);
    if (!dev) {
      showNotice('err', 'Select an ESP32 scanner first.');
      return;
    }
    try {
      const updated = await apiClient.setRegistrationMode(session.token, dev.id, !dev.registrationMode);
      showNotice(
        'ok',
        updated.registrationMode
          ? `RFID Registration Mode active on ${dev.label}. Tap physical 13.56 MHz card now.`
          : 'RFID Registration Mode disabled.'
      );
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to toggle registration mode.');
    }
  };

  const handleCreateBus = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.createBus(session.token, busForm);
      setBusForm({ busNumber: '', plateNumber: '', capacity: 40, routeId: state.routes[0]?.id || '', driverId: '' });
      showNotice('ok', 'Bus added to fleet.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to create bus.');
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.createDriver(session.token, driverForm);
      setDriverForm({ name: '', licenseNumber: '', phone: '', loginUsername: '', loginPassword: '', assignedBusId: state.buses[0]?.id || '' });
      showNotice('ok', 'Driver registered with login credentials.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to create driver.');
    }
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const stops = routeForm.stopsText
        .split(',')
        .map((part) => {
          const match = part.trim().match(/^(.*?)\s*\(([^)]+)\)$/);
          return match
            ? { name: match[1].trim(), scheduledTime: match[2].trim() }
            : { name: part.trim(), scheduledTime: '07:30' };
        })
        .filter((s) => s.name);
      await apiClient.createRoute(session.token, {
        name: routeForm.name,
        code: routeForm.code,
        origin: routeForm.origin,
        destination: routeForm.destination,
        stops,
      });
      setRouteForm({ name: '', code: '', origin: '', destination: '', stopsText: 'Stop 1 (07:20), Stop 2 (07:40)' });
      showNotice('ok', 'Route created.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to create route.');
    }
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const deadlineIso = new Date(Date.now() + Number(tripForm.boardingDeadlineMinutes) * 60 * 1000).toISOString();
      await apiClient.createTrip(session.token, {
        busId: tripForm.busId,
        routeId: tripForm.routeId,
        direction: tripForm.direction,
        boardingDeadline: deadlineIso,
        startImmediately: tripForm.startImmediately,
      });
      showNotice('ok', 'Bus trip scheduled and active boarding manifest loaded.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to create trip.');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!audioUnlocked) {
        await onUnlockAudio();
      }
      await apiClient.sendNotification(session.token, {
        ...notifForm,
        recipientId: notifForm.recipientType === 'all' ? 'all' : notifForm.recipientId,
      });
      setNotifForm((prev) => ({ ...prev, title: '', message: '' }));
      showNotice('ok', 'Notification dispatched and persisted.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to send notification.');
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiClient.registerDevice(session.token, newDeviceForm);
      setRevealedSecret({ deviceId: res.device.id, secret: res.oneTimeDeviceSecret });
      setNewDeviceForm({ id: '', label: '', busId: state.buses[0]?.id || '' });
      showNotice('ok', `ESP32 scanner ${res.device.id} registered. Copy the one-time device secret into secrets.h.`);
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to register hardware device.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await apiClient.updateSettings(session.token, settingsForm);
      setSettingsForm(updated);
      showNotice('ok', 'System settings updated.');
      await onRefreshState();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to update settings.');
    }
  };

  const handleDownloadCsv = async (type: 'attendance' | 'alerts' | 'devices') => {
    try {
      const resp = await fetch(`/api/reports/csv?type=${type}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (!resp.ok) throw new Error('CSV export failed');
      const csvText = await resp.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transitguard-${type}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const navItems: { id: AdminTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
    { id: 'scanner', label: 'RFID Scanner', Icon: ScanLine },
    { id: 'map', label: 'Live Tracking Map', Icon: MapPin },
    { id: 'students', label: 'Students & RFID', Icon: Users },
    { id: 'fleet', label: 'Buses, Drivers & Routes', Icon: RouteIcon },
    { id: 'trips', label: 'Trip Boarding', Icon: ClipboardList },
    { id: 'notifications', label: 'Alerts & Notifications', Icon: Bell },
    { id: 'hardware', label: 'Hardware & Firmware', Icon: Cpu },
    { id: 'reports', label: 'Reports & Export', Icon: FileSpreadsheet },
    { id: 'settings', label: 'System Settings', Icon: Settings },
  ];

  const selectedRegDevice = state.devices.find((d) => d.id === regDeviceId);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <BusIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <span className="text-lg font-bold tracking-tight font-display">TransitGuard</span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Admin sections">
          {navItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </span>
                {id === 'notifications' && kpis.unresolvedAlerts > 0 && (
                  <span className={`font-mono text-xs tabular-nums ${active ? 'text-white' : 'text-rose-600 dark:text-rose-400'}`}>
                    {kpis.unresolvedAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-700 dark:text-slate-200 truncate">{session.displayName}</p>
          <p>{state.isDevelopmentEnvironment ? 'Development Environment' : 'Production Environment'}</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold font-display">TransitGuard</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu" className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            {navItems.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg ${
                  activeTab === id ? 'bg-blue-600 text-white font-medium' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Dismiss menu backdrop"
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold font-display truncate">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          <SoundControlBar
            audioUnlocked={audioUnlocked}
            muted={muted}
            volume={volume}
            browserPushStatus={browserPushStatus}
            onUnlockAudio={onUnlockAudio}
            onToggleMute={onToggleMute}
            onVolumeChange={onVolumeChange}
            onEnableBrowserPush={onEnableBrowserPush}
          />

          {feedback && (
            <div
              role="status"
              className={`p-3.5 text-sm rounded-lg border flex items-center justify-between gap-4 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} aria-label="Close message" className="text-xs underline cursor-pointer">
                Close
              </button>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                {[
                  { label: 'Total Students', value: kpis.totalStudents, tone: 'text-slate-900 dark:text-slate-100' },
                  { label: 'Buses (Active / Total)', value: `${kpis.activeBuses} / ${kpis.totalBuses}`, tone: 'text-blue-600 dark:text-blue-400' },
                  { label: 'Scanners (Connected / Offline)', value: `${kpis.connectedScanners} / ${kpis.disconnectedScanners}`, tone: kpis.connectedScanners > 0 ? 'text-emerald-600' : 'text-amber-600' },
                  { label: 'Boarded / Not Yet Verified', value: `${kpis.studentsBoarded} / ${kpis.studentsNotYetVerified}`, tone: 'text-slate-900 dark:text-slate-100' },
                  { label: 'Unresolved Alerts · Today Trips', value: `${kpis.unresolvedAlerts} · ${kpis.todayTripsCount}`, tone: kpis.unresolvedAlerts > 0 ? 'text-rose-600' : 'text-emerald-600' },
                ].map((item) => (
                  <div key={item.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
                    <p className={`text-xl font-bold font-mono tabular-nums ${item.tone}`}>{item.value}</p>
                  </div>
                ))}
              </section>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7">
                  <AttendanceChart
                    buses={state.buses}
                    routes={state.routes}
                    students={state.students}
                    trips={state.trips}
                    boardingRecords={state.boardingRecords}
                  />
                </div>
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold font-display">Unresolved Alerts</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('notifications')}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Open Alert Centre
                    </button>
                  </div>
                  {state.notifications.filter((n) => n.resolvedStatus === 'unresolved').length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                      No unresolved safety alerts.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                      {state.notifications
                        .filter((n) => n.resolvedStatus === 'unresolved')
                        .slice(0, 5)
                        .map((n) => (
                          <div key={n.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                            <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">{n.title}</p>
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{n.message}</p>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              <InteractiveMap
                buses={state.buses}
                routes={state.routes}
                gpsLocations={state.gpsLocations}
                gpsTimeoutSeconds={state.settings.gpsTimeoutSeconds}
                authToken={session.token}
                currentUserId={session.userId}
                userRole={session.role}
                mobileLocations={state.mobileLocations}
              />

              {/* Live Scanner Simulation Results (Demo Mode) */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <ScanLine className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <h2 className="text-base font-semibold font-display">
                        Scanner Simulation Results (Demo)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Temporary hardware simulation log · Physical scanner hardware remains disconnected until paired.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(state.simulatedScans?.length || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => apiClient.clearSimulatedScans(session.token).then(onRefreshState)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        Clear Demo Log
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('scanner')}
                      className="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Open RFID Scanner
                    </button>
                  </div>
                </div>

                {(state.simulatedScans?.length || 0) === 0 ? (
                  <p className="p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                    No simulated scans recorded yet. Open the RFID Scanner section to run a hardware simulation scan.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Time</th>
                          <th className="px-4 py-2.5 font-medium">Mode</th>
                          <th className="px-4 py-2.5 font-medium">Result</th>
                          <th className="px-4 py-2.5 font-medium">Student / Credential</th>
                          <th className="px-4 py-2.5 font-medium">RFID UID</th>
                          <th className="px-4 py-2.5 font-medium">Boarding Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {state.simulatedScans.slice(0, 10).map((sim) => (
                          <tr key={sim.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {new Date(sim.scannedAt).toLocaleTimeString()}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-amber-700 dark:text-amber-400">
                              DEMO SIMULATION
                            </td>
                            <td className="px-4 py-2.5 font-semibold">
                              {sim.status === 'VERIFIED' ? (
                                <span className="text-emerald-600 dark:text-emerald-400">VERIFIED</span>
                              ) : (
                                <span className="text-rose-600 dark:text-rose-400">NOT VERIFIED</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              {sim.studentName ? (
                                <span>
                                  <span className="font-medium">{sim.studentName}</span>{' '}
                                  <span className="font-mono text-slate-500">({sim.admissionNumber})</span>
                                </span>
                              ) : (
                                <span className="text-slate-500">Unrecognized Credential</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono">{sim.rfidUid}</td>
                            <td className="px-4 py-2.5">
                              {sim.boardingConfirmed ? (
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                  Boarding Confirmed
                                </span>
                              ) : sim.status === 'VERIFIED' ? (
                                <span className="text-amber-600 dark:text-amber-400">
                                  Not Yet Confirmed
                                </span>
                              ) : (
                                <span className="text-slate-500">Denied</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* DEDICATED HARDWARE SCANNER SIMULATION SECTION */}
          {activeTab === 'scanner' && (
            <ScannerSection
              session={session}
              state={state}
              muted={muted}
              volume={volume}
              audioUnlocked={audioUnlocked}
              onUnlockAudio={onUnlockAudio}
              onRefreshState={onRefreshState}
            />
          )}

          {/* TAB 2: LIVE GPS MAP */}
          {activeTab === 'map' && (
            <InteractiveMap
              buses={state.buses}
              routes={state.routes}
              gpsLocations={state.gpsLocations}
              gpsTimeoutSeconds={state.settings.gpsTimeoutSeconds}
              authToken={session.token}
              currentUserId={session.userId}
              userRole={session.role}
              mobileLocations={state.mobileLocations}
            />
          )}

          {/* TAB 3: STUDENTS & RFID REGISTRATION */}
          {activeTab === 'students' && (
            <div className="space-y-6">
              {/* RFID Card Registration Mode Bar */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold font-display">Physical RFID Card Registration Mode</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enable registration mode on a connected ESP32-RC522 scanner, then tap a compatible 13.56 MHz card to capture its UID automatically.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select ESP32 scanner for registration mode"
                    value={regDeviceId}
                    onChange={(e) => setRegDeviceId(e.target.value)}
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {state.devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({d.connectionStatus})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleToggleRegistrationMode}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg text-white cursor-pointer whitespace-nowrap ${
                      selectedRegDevice?.registrationMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {selectedRegDevice?.registrationMode ? 'Listening for Card Tap (Cancel)' : 'Enable RFID Registration Scan'}
                  </button>
                </div>
              </section>

              {/* Complete Student Registration Form */}
              <form
                onSubmit={handleSubmitStudent}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold font-display">
                    {editingStudentId ? 'Edit Student Record' : 'Register New Student'}
                  </h2>
                  {editingStudentId && (
                    <button
                      type="button"
                      onClick={() => setEditingStudentId(null)}
                      className="text-xs text-slate-500 hover:underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  <div>
                    <label htmlFor="stu-name" className="block text-xs font-medium mb-1">Student Name</label>
                    <input id="stu-name" required value={stuForm.name} onChange={(e) => setStuForm({ ...stuForm, name: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="stu-adm" className="block text-xs font-medium mb-1">Admission Number</label>
                    <input id="stu-adm" required disabled={Boolean(editingStudentId)} value={stuForm.admissionNumber} onChange={(e) => setStuForm({ ...stuForm, admissionNumber: e.target.value })} placeholder="ADM-2026-104" className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-60" />
                  </div>
                  <div>
                    <label htmlFor="stu-roll" className="block text-xs font-medium mb-1">Roll Number</label>
                    <input id="stu-roll" required value={stuForm.rollNumber} onChange={(e) => setStuForm({ ...stuForm, rollNumber: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="stu-class" className="block text-xs font-medium mb-1">Class</label>
                      <input id="stu-class" required value={stuForm.studentClass} onChange={(e) => setStuForm({ ...stuForm, studentClass: e.target.value })} placeholder="9" className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    </div>
                    <div>
                      <label htmlFor="stu-section" className="block text-xs font-medium mb-1">Section</label>
                      <input id="stu-section" required value={stuForm.section} onChange={(e) => setStuForm({ ...stuForm, section: e.target.value })} placeholder="A" className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="stu-parent" className="block text-xs font-medium mb-1">Parent Name</label>
                    <input id="stu-parent" required value={stuForm.parentName} onChange={(e) => setStuForm({ ...stuForm, parentName: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="stu-contact" className="block text-xs font-medium mb-1">Parent Contact Number</label>
                    <input id="stu-contact" required value={stuForm.parentContact} onChange={(e) => setStuForm({ ...stuForm, parentContact: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="stu-user" className="block text-xs font-medium mb-1">Student Login Username</label>
                    <input id="stu-user" required disabled={Boolean(editingStudentId)} value={stuForm.loginUsername} onChange={(e) => setStuForm({ ...stuForm, loginUsername: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-60" />
                  </div>
                  <div>
                    <label htmlFor="stu-pass" className="block text-xs font-medium mb-1">{editingStudentId ? 'New Password (optional)' : 'Student Login Password'}</label>
                    <input id="stu-pass" type="password" required={!editingStudentId} value={stuForm.loginPassword} onChange={(e) => setStuForm({ ...stuForm, loginPassword: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>

                  <div>
                    <label htmlFor="stu-bus" className="block text-xs font-medium mb-1">Assigned Bus</label>
                    <select id="stu-bus" value={stuForm.assignedBusId} onChange={(e) => setStuForm({ ...stuForm, assignedBusId: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      {state.buses.map((b) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="stu-route" className="block text-xs font-medium mb-1">Assigned Route</label>
                    <select id="stu-route" value={stuForm.assignedRouteId} onChange={(e) => setStuForm({ ...stuForm, assignedRouteId: e.target.value })} className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      {state.routes.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="stu-stop" className="block text-xs font-medium mb-1">Boarding Point</label>
                    <input id="stu-stop" required value={stuForm.boardingPoint} onChange={(e) => setStuForm({ ...stuForm, boardingPoint: e.target.value })} placeholder="Maple Avenue Crossing" className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="stu-rfid" className="block text-xs font-medium mb-1">RFID Card UID (13.56 MHz RC522)</label>
                    <input id="stu-rfid" required value={stuForm.rfidUid} onChange={(e) => setStuForm({ ...stuForm, rfidUid: e.target.value })} placeholder="04:A3:2B:1C" className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="stu-photo" className="block text-xs font-medium mb-1">Profile Photo URL (Optional)</label>
                    <input id="stu-photo" type="url" value={stuForm.photoUrl} onChange={(e) => setStuForm({ ...stuForm, photoUrl: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Only ISO 14443-A 13.56 MHz cards (MIFARE Classic 1K / Ultralight / NTAG) are compatible with RC522. 125 kHz EM4100 cards will not read.
                  </p>
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer whitespace-nowrap">
                    <Plus className="w-3.5 h-3.5" />
                    {editingStudentId ? 'Save Student Changes' : 'Register Student'}
                  </button>
                </div>
              </form>

              {/* Student Roster with Filters */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold font-display">Registered Student Roster ({filteredStudents.length})</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      aria-label="Search students"
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      placeholder="Search name, admission, UID..."
                      className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <select aria-label="Filter by bus" value={filterBus} onChange={(e) => setFilterBus(e.target.value)} className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      <option value="all">All Buses</option>
                      {state.buses.map((b) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
                    </select>
                    <select aria-label="Filter by class" value={filterClass} onChange={(e) => setFilterClass(e.target.value)} className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      <option value="all">All Classes</option>
                      {uniqueClasses.map((c) => <option key={c} value={c}>Class {c}</option>)}
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-medium">Student</th>
                        <th className="px-4 py-3 font-medium">Class / Roll</th>
                        <th className="px-4 py-3 font-medium">Bus &amp; Route</th>
                        <th className="px-4 py-3 font-medium">Boarding Point</th>
                        <th className="px-4 py-3 font-medium">RFID UID</th>
                        <th className="px-4 py-3 font-medium">Parent Contact</th>
                        <th className="px-4 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredStudents.map((s) => {
                        const bus = state.buses.find((b) => b.id === s.assignedBusId);
                        const route = state.routes.find((r) => r.id === s.assignedRouteId);
                        return (
                          <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-sm">{s.name}</p>
                              <p className="font-mono text-slate-500 dark:text-slate-400">{s.admissionNumber} · {s.loginUsername}</p>
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums">{s.studentClass}-{s.section} · #{s.rollNumber}</td>
                            <td className="px-4 py-3">{bus?.busNumber || s.assignedBusId} · {route?.code || s.assignedRouteId}</td>
                            <td className="px-4 py-3">{s.boardingPoint}</td>
                            <td className="px-4 py-3 font-mono">{s.rfidUid}</td>
                            <td className="px-4 py-3">
                              <p>{s.parentName}</p>
                              <p className="font-mono text-slate-500 dark:text-slate-400">{s.parentContact}</p>
                            </td>
                            <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                              <button type="button" onClick={() => startEditStudent(s)} className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer">
                                Edit
                              </button>
                              <button type="button" onClick={() => handleDeleteStudent(s.id, s.name)} aria-label={`Delete ${s.name}`} className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer inline-flex items-center gap-0.5">
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: BUSES, DRIVERS & ROUTES */}
          {activeTab === 'fleet' && (
            <div className="grid lg:grid-cols-3 gap-6">
              {/* Buses */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold font-display">Buses ({state.buses.length})</h2>
                <form onSubmit={handleCreateBus} className="space-y-3 text-xs">
                  <input required placeholder="Bus Number (e.g. BUS-103)" value={busForm.busNumber} onChange={(e) => setBusForm({ ...busForm, busNumber: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="License Plate" value={busForm.plateNumber} onChange={(e) => setBusForm({ ...busForm, plateNumber: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min={1} max={120} placeholder="Capacity" value={busForm.capacity} onChange={(e) => setBusForm({ ...busForm, capacity: Number(e.target.value) })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <select value={busForm.routeId} onChange={(e) => setBusForm({ ...busForm, routeId: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      {state.routes.map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}
                    </select>
                  </div>
                  <button type="submit" className="w-full py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">Add Bus</button>
                </form>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {state.buses.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold">{b.busNumber}</p>
                        <p className="font-mono text-slate-500">{b.plateNumber} · Cap {b.capacity}</p>
                      </div>
                      <span className="font-mono uppercase">{b.status}</span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Drivers */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold font-display">Drivers ({state.drivers.length})</h2>
                <form onSubmit={handleCreateDriver} className="space-y-3 text-xs">
                  <input required placeholder="Driver Full Name" value={driverForm.name} onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="License Number" value={driverForm.licenseNumber} onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="Phone Number" value={driverForm.phone} onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Login Username" value={driverForm.loginUsername} onChange={(e) => setDriverForm({ ...driverForm, loginUsername: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required type="password" placeholder="Password" value={driverForm.loginPassword} onChange={(e) => setDriverForm({ ...driverForm, loginPassword: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <select value={driverForm.assignedBusId} onChange={(e) => setDriverForm({ ...driverForm, assignedBusId: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                    {state.buses.map((b) => <option key={b.id} value={b.id}>Assign to {b.busNumber}</option>)}
                  </select>
                  <button type="submit" className="w-full py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">Register Driver</button>
                </form>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {state.drivers.map((d) => (
                    <div key={d.id} className="py-2.5">
                      <p className="font-semibold">{d.name}</p>
                      <p className="font-mono text-slate-500">{d.licenseNumber} · {d.loginUsername}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Routes */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold font-display">Routes ({state.routes.length})</h2>
                <form onSubmit={handleCreateRoute} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Route Name" value={routeForm.name} onChange={(e) => setRouteForm({ ...routeForm, name: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required placeholder="Code (RT-03)" value={routeForm.code} onChange={(e) => setRouteForm({ ...routeForm, code: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Origin" value={routeForm.origin} onChange={(e) => setRouteForm({ ...routeForm, origin: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required placeholder="Destination" value={routeForm.destination} onChange={(e) => setRouteForm({ ...routeForm, destination: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <input placeholder="Stops: Name (HH:MM), ..." value={routeForm.stopsText} onChange={(e) => setRouteForm({ ...routeForm, stopsText: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <button type="submit" className="w-full py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">Create Route</button>
                </form>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {state.routes.map((r) => (
                    <div key={r.id} className="py-2.5 space-y-0.5">
                      <p className="font-semibold">{r.code} · {r.name}</p>
                      <p className="text-slate-500">{r.origin} → {r.destination} ({r.stops.length} stops)</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: TRIP BOARDING & MISSING DETECTION */}
          {activeTab === 'trips' && (
            <div className="space-y-6">
              <form onSubmit={handleCreateTrip} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-end gap-4 text-xs">
                <div>
                  <label htmlFor="trip-bus" className="block font-medium mb-1">Bus</label>
                  <select id="trip-bus" value={tripForm.busId} onChange={(e) => setTripForm({ ...tripForm, busId: e.target.value })} className="px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                    {state.buses.map((b) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="trip-route" className="block font-medium mb-1">Route</label>
                  <select id="trip-route" value={tripForm.routeId} onChange={(e) => setTripForm({ ...tripForm, routeId: e.target.value })} className="px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                    {state.routes.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="trip-dir" className="block font-medium mb-1">Direction</label>
                  <select id="trip-dir" value={tripForm.direction} onChange={(e) => setTripForm({ ...tripForm, direction: e.target.value as 'morning_pickup' | 'afternoon_drop' })} className="px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                    <option value="morning_pickup">Morning Pickup</option>
                    <option value="afternoon_drop">Afternoon Drop</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="trip-deadline" className="block font-medium mb-1">Deadline Window (min)</label>
                  <input id="trip-deadline" type="number" min={1} max={180} value={tripForm.boardingDeadlineMinutes} onChange={(e) => setTripForm({ ...tripForm, boardingDeadlineMinutes: Number(e.target.value) })} className="w-28 px-3 py-2 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                </div>
                <button type="submit" className="px-4 py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer whitespace-nowrap">
                  Start New Bus Trip
                </button>
              </form>

              {/* Trips & Per-Trip Evaluation */}
              <div className="space-y-4">
                {state.trips.map((trip) => {
                  const bus = state.buses.find((b) => b.id === trip.busId);
                  const device = state.devices.find((d) => d.busId === trip.busId);
                  const assigned = state.students.filter((s) => s.assignedBusId === trip.busId);
                  const summary = evaluateTripBoarding(trip, assigned, state.boardingRecords, device, Date.now(), state.settings.scannerTimeoutSeconds);
                  return (
                    <section key={trip.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <h3 className="text-base font-semibold font-display">
                            {bus?.busNumber || trip.busId} · {trip.tripDate} · {trip.direction === 'morning_pickup' ? 'Morning Pickup' : 'Afternoon Drop'}
                          </h3>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            Status: {trip.status.toUpperCase()} · Scanner: {summary.scannerStatus} · Verified: {summary.verifiedCount}/{summary.totalAssigned} · Deadline: {new Date(trip.boardingDeadline).toLocaleTimeString()}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {trip.status === 'scheduled' && (
                            <button type="button" onClick={() => apiClient.startTrip(session.token, trip.id).then(onRefreshState)} className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg cursor-pointer">
                              Start Trip
                            </button>
                          )}
                          {trip.status === 'in_progress' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!audioUnlocked) {
                                    await onUnlockAudio();
                                  }
                                  const res = await apiClient.checkTripDeadline(session.token, trip.id);
                                  showNotice('ok', `Deadline check complete: ${res.alerts.length} NOT YET VERIFIED alerts evaluated.`);
                                  await onRefreshState();
                                }}
                                className="px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer"
                              >
                                Run Missing-Student Deadline Check
                              </button>
                              <button type="button" onClick={() => apiClient.completeTrip(session.token, trip.id).then(onRefreshState)} className="px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
                                Complete Trip
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-950 border-y border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="px-4 py-2.5 font-medium">Student</th>
                              <th className="px-4 py-2.5 font-medium">RFID UID</th>
                              <th className="px-4 py-2.5 font-medium">Boarding Point</th>
                              <th className="px-4 py-2.5 font-medium">Verification Status</th>
                              <th className="px-4 py-2.5 font-medium">Scanned At</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {summary.evaluations.map(({ student, status, boardingRecord }) => (
                              <tr key={student.id}>
                                <td className="px-4 py-2.5 font-medium">{student.name} ({student.admissionNumber})</td>
                                <td className="px-4 py-2.5 font-mono">{student.rfidUid}</td>
                                <td className="px-4 py-2.5">{student.boardingPoint}</td>
                                <td className="px-4 py-2.5 font-semibold">
                                  {status === 'VERIFIED' ? (
                                    <span className="text-emerald-600">VERIFIED</span>
                                  ) : status === 'WAITING FOR RFID SCAN' ? (
                                    <span className="text-sky-600">WAITING FOR RFID SCAN</span>
                                  ) : status === 'SCANNER DISCONNECTED' ? (
                                    <span className="text-amber-600">SCANNER DISCONNECTED</span>
                                  ) : (
                                    <span className="text-rose-600">NOT YET VERIFIED</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono tabular-nums">
                                  {boardingRecord ? new Date(boardingRecord.scannedAt).toLocaleTimeString() : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 6: NOTIFICATIONS & PERSISTENT ALERT MANAGEMENT */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-12 gap-6">
                {/* Send Alert Form */}
                <form onSubmit={handleSendNotification} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                  <h2 className="text-base font-semibold font-display">Dispatch Safety Notification</h2>
                  <div>
                    <label htmlFor="notif-cat" className="block font-medium mb-1">Category</label>
                    <select id="notif-cat" value={notifForm.category} onChange={(e) => setNotifForm({ ...notifForm, category: e.target.value as NotificationCategory })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      <option value="emergency_announcement">Emergency Announcement</option>
                      <option value="missing_student">Missing Student (Not Yet Verified)</option>
                      <option value="bus_delay">Bus Delay</option>
                      <option value="route_change">Route Change</option>
                      <option value="rfid_hardware_problem">RFID Hardware Problem</option>
                      <option value="general_announcement">General Announcement</option>
                      <option value="boarding_confirmation">Boarding Confirmation</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="notif-prio" className="block font-medium mb-1">Priority</label>
                      <select id="notif-prio" value={notifForm.priority} onChange={(e) => setNotifForm({ ...notifForm, priority: e.target.value as NotificationPriority })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="normal">Normal</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="notif-rec-type" className="block font-medium mb-1">Recipient Scope</label>
                      <select
                        id="notif-rec-type"
                        value={notifForm.recipientType}
                        onChange={(e) => {
                          const t = e.target.value as 'all' | 'bus' | 'student' | 'driver';
                          setNotifForm({
                            ...notifForm,
                            recipientType: t,
                            recipientId: t === 'bus' ? (state.buses[0]?.id || 'all') : t === 'student' ? (state.students[0]?.id || 'all') : 'all',
                          });
                        }}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        <option value="all">All Students &amp; Drivers</option>
                        <option value="bus">Specific Bus</option>
                        <option value="student">Specific Student</option>
                        <option value="driver">All Drivers</option>
                      </select>
                    </div>
                  </div>

                  {notifForm.recipientType === 'bus' && (
                    <div>
                      <label htmlFor="notif-bus-id" className="block font-medium mb-1">Target Bus</label>
                      <select id="notif-bus-id" value={notifForm.recipientId} onChange={(e) => setNotifForm({ ...notifForm, recipientId: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                        {state.buses.map((b) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
                      </select>
                    </div>
                  )}

                  {notifForm.recipientType === 'student' && (
                    <div>
                      <label htmlFor="notif-stu-id" className="block font-medium mb-1">Target Student</label>
                      <select id="notif-stu-id" value={notifForm.recipientId} onChange={(e) => setNotifForm({ ...notifForm, recipientId: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                        {state.students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.admissionNumber})</option>)}
                      </select>
                    </div>
                  )}

                  <div>
                    <label htmlFor="notif-title" className="block font-medium mb-1">Alert Title</label>
                    <input id="notif-title" required value={notifForm.title} onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })} placeholder="e.g. Route RT-01 Weather Delay" className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="notif-msg" className="block font-medium mb-1">Message</label>
                    <textarea id="notif-msg" required rows={3} value={notifForm.message} onChange={(e) => setNotifForm({ ...notifForm, message: e.target.value })} placeholder="Clear instructions for students and drivers..." className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <button type="submit" className="w-full py-2.5 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">
                    Send Alert Immediately
                  </button>
                </form>

                {/* Alert Queue with Dismiss vs Resolve */}
                <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold font-display">Alert Queue &amp; Persistent Recovery</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Dismiss hides an alert temporarily while preserving it in database &amp; audit history. Only Resolve closes the alert.
                      </p>
                    </div>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs">
                      {(['active', 'dismissed', 'resolved'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setAlertFilter(tab)}
                          className={`px-3 py-1 rounded-md font-medium capitalize cursor-pointer ${
                            alertFilter === tab ? 'bg-white dark:bg-slate-800 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {tab === 'dismissed' ? 'Dismissed (Unresolved)' : tab}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredAlerts.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                      No notifications in the {alertFilter} view.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                      {filteredAlerts.map((n) => (
                        <article key={n.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold flex items-center gap-1.5">
                              <ShieldAlert className={`w-4 h-4 ${n.resolvedStatus === 'resolved' ? 'text-emerald-600' : 'text-rose-600'}`} />
                              {n.title}
                            </span>
                            <span className="text-xs font-mono text-slate-500">
                              {n.category} · {n.priority.toUpperCase()} · {n.resolvedStatus.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            ID: {n.id} · Scope: {n.recipientType}:{n.recipientId} · {new Date(n.createdAt).toLocaleString()}
                          </p>
                          {n.resolvedStatus === 'resolved' ? (
                            <p className="text-xs text-emerald-700 dark:text-emerald-400">
                              Resolved by {n.resolvedBy}: {n.resolutionNote}
                            </p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={resolveNoteMap[n.id] || ''}
                                onChange={(e) => setResolveNoteMap((prev) => ({ ...prev, [n.id]: e.target.value }))}
                                placeholder="Resolution note..."
                                className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  apiClient
                                    .resolveNotification(session.token, n.id, resolveNoteMap[n.id] || 'Resolved by transport admin.')
                                    .then(onRefreshState)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                              </button>
                              {alertFilter === 'dismissed' ? (
                                <button
                                  type="button"
                                  onClick={() => apiClient.undismissNotification(session.token, n.id).then(onRefreshState)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> Recover
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => apiClient.dismissNotification(session.token, n.id).then(onRefreshState)}
                                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Dismiss
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Immutable Audit History */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-base font-semibold font-display">Alert Audit History ({state.alertHistory.length})</h2>
                </div>
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Timestamp</th>
                        <th className="px-4 py-2.5 font-medium">Alert ID</th>
                        <th className="px-4 py-2.5 font-medium">Action</th>
                        <th className="px-4 py-2.5 font-medium">Actor</th>
                        <th className="px-4 py-2.5 font-medium">Audit Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {state.alertHistory.map((h) => (
                        <tr key={h.id}>
                          <td className="px-4 py-2 font-mono tabular-nums">{new Date(h.createdAt).toLocaleString()}</td>
                          <td className="px-4 py-2 font-mono">{h.notificationId}</td>
                          <td className="px-4 py-2 font-semibold uppercase">{h.action}</td>
                          <td className="px-4 py-2 font-mono">{h.actorRole}:{h.actorUid}</td>
                          <td className="px-4 py-2">{h.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 7: HARDWARE & FIRMWARE */}
          {activeTab === 'hardware' && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-12 gap-6">
                <form onSubmit={handleRegisterDevice} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
                  <h2 className="text-base font-semibold font-display">Register ESP32 Scanner</h2>
                  <input required placeholder="Device ID (e.g. esp32_bus_03)" value={newDeviceForm.id} onChange={(e) => setNewDeviceForm({ ...newDeviceForm, id: e.target.value })} className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="Scanner Label" value={newDeviceForm.label} onChange={(e) => setNewDeviceForm({ ...newDeviceForm, label: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <select value={newDeviceForm.busId} onChange={(e) => setNewDeviceForm({ ...newDeviceForm, busId: e.target.value })} className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                    {state.buses.map((b) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
                  </select>
                  <button type="submit" className="w-full py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">
                    Provision Device &amp; Generate Secret
                  </button>
                  {revealedSecret && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg space-y-1">
                      <p className="font-semibold text-amber-800 dark:text-amber-200">One-Time Device Secret ({revealedSecret.deviceId}):</p>
                      <p className="font-mono break-all select-all">{revealedSecret.secret}</p>
                    </div>
                  )}
                </form>

                <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-semibold font-display">Connected &amp; Disconnected Scanners</h2>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {state.devices.map((d) => {
                      const online = d.connectionStatus === 'SCANNER CONNECTED';
                      return (
                        <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-sm">{d.label}</p>
                            <p className="font-mono text-slate-500 dark:text-slate-400">
                              ID: {d.id} · Bus: {d.busId} · FW: {d.firmwareVersion || 'N/A'} {d.wifiRssi ? `· RSSI ${d.wifiRssi} dBm` : ''}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className={`font-semibold inline-flex items-center gap-1 ${online ? 'text-emerald-600' : 'text-amber-600'}`}>
                              <Radio className="w-3.5 h-3.5" /> {d.connectionStatus}
                            </p>
                            <p className="font-mono text-slate-500">
                              Last seen: {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleTimeString() : 'Never'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Hardware Error Logs */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h2 className="text-base font-semibold font-display">Hardware Event &amp; Error Logs ({state.deviceLogs.length})</h2>
                {state.deviceLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">No hardware warnings or unregistered card events logged yet.</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto text-xs font-mono">
                    {state.deviceLogs.map((log) => (
                      <div key={log.id} className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex justify-between gap-4">
                        <span>[{log.severity.toUpperCase()}] {log.deviceId} ({log.code}): {log.message}</span>
                        <span className="shrink-0 text-slate-500">{new Date(log.createdAt).toLocaleTimeString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <WiringDiagrams />
            </div>
          )}

          {/* TAB 8: REPORTS & CSV EXPORT */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold font-display flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-blue-600" />
                    Attendance, Scanner &amp; Safety Reports
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Filter boarding records and export verified datasets to CSV.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => handleDownloadCsv('attendance')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg cursor-pointer">
                    <Download className="w-3.5 h-3.5" /> Export Attendance CSV
                  </button>
                  <button type="button" onClick={() => handleDownloadCsv('alerts')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
                    <Download className="w-3.5 h-3.5" /> Export Alerts CSV
                  </button>
                  <button type="button" onClick={() => handleDownloadCsv('devices')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
                    <Download className="w-3.5 h-3.5" /> Export Scanners CSV
                  </button>
                </div>
              </section>

              <AttendanceChart
                buses={state.buses}
                routes={state.routes}
                students={state.students}
                trips={state.trips}
                boardingRecords={state.boardingRecords}
              />

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold font-display">Boarding Verification Log ({filteredBoardingRecords.length})</h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input type="date" aria-label="Filter by date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <select aria-label="Filter report by route" value={filterRoute} onChange={(e) => setFilterRoute(e.target.value)} className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg">
                      <option value="all">All Routes</option>
                      {state.routes.map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}
                    </select>
                  </div>
                </div>
                {filteredBoardingRecords.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 text-center">
                    No genuine hardware boarding records recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Scanned At</th>
                          <th className="px-4 py-2.5 font-medium">Student</th>
                          <th className="px-4 py-2.5 font-medium">Bus</th>
                          <th className="px-4 py-2.5 font-medium">RFID UID</th>
                          <th className="px-4 py-2.5 font-medium">Device</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredBoardingRecords.map((r) => {
                          const stu = state.students.find((s) => s.id === r.studentId);
                          return (
                            <tr key={r.id}>
                              <td className="px-4 py-2.5 font-mono tabular-nums">{new Date(r.scannedAt).toLocaleString()}</td>
                              <td className="px-4 py-2.5">{stu?.name || r.studentId}</td>
                              <td className="px-4 py-2.5 font-mono">{r.busId}</td>
                              <td className="px-4 py-2.5 font-mono">{r.rfidUid}</td>
                              <td className="px-4 py-2.5 font-mono">{r.deviceId}</td>
                              <td className="px-4 py-2.5 font-semibold text-emerald-600">{r.verificationStatus}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 9: SYSTEM SETTINGS */}
          {activeTab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-sm">
              <h2 className="text-base font-semibold font-display">System Timeout &amp; Audio Configuration</h2>
              <div>
                <label htmlFor="set-scanner" className="block text-xs font-medium mb-1">RFID Scanner Heartbeat Timeout (seconds)</label>
                <input id="set-scanner" type="number" min={5} max={600} value={settingsForm.scannerTimeoutSeconds} onChange={(e) => setSettingsForm({ ...settingsForm, scannerTimeoutSeconds: Number(e.target.value) })} className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
              </div>
              <div>
                <label htmlFor="set-gps" className="block text-xs font-medium mb-1">GPS Fix Timeout (seconds)</label>
                <input id="set-gps" type="number" min={5} max={600} value={settingsForm.gpsTimeoutSeconds} onChange={(e) => setSettingsForm({ ...settingsForm, gpsTimeoutSeconds: Number(e.target.value) })} className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
              </div>
              <div>
                <label htmlFor="set-sound" className="block text-xs font-medium mb-1">Minimum Website Alert Sound Duration (seconds)</label>
                <input id="set-sound" type="number" min={3} max={30} value={settingsForm.alertSoundMinSeconds} onChange={(e) => setSettingsForm({ ...settingsForm, alertSoundMinSeconds: Number(e.target.value) })} className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={settingsForm.autoMissingCheckEnabled} onChange={(e) => setSettingsForm({ ...settingsForm, autoMissingCheckEnabled: e.target.checked })} />
                <span>Automatically evaluate NOT YET VERIFIED students when trip boarding deadline passes</span>
              </label>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">
                Save System Settings
              </button>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
