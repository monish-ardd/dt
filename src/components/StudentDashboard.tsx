import { useMemo } from 'react';
import {
  AlertCircle,
  Bell,
  Bus as BusIcon,
  CheckCircle2,
  Clock,
  LogOut,
  MapPin,
  Moon,
  Radio,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type { AppStateSnapshot, AuthSession, StudentBoardingStatus } from '../types';
import { evaluateTripBoarding, filterNotificationsForUser } from '../utils/safetyRules';
import { InteractiveMap } from './InteractiveMap';
import { SoundControlBar } from './SoundControlBar';

interface StudentDashboardProps {
  session: AuthSession;
  state: AppStateSnapshot;
  darkMode: boolean;
  audioUnlocked: boolean;
  muted: boolean;
  volume: number;
  browserPushStatus: string;
  onToggleDarkMode: () => void;
  onUnlockAudio: () => Promise<void>;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onEnableBrowserPush: () => Promise<void>;
  onMarkRead: (id: string) => Promise<void>;
  onDismissNotification: (id: string) => Promise<void>;
  onLogout: () => void;
}

function getStatusVisual(status: StudentBoardingStatus) {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'VERIFIED',
        description: 'Physical RFID card scan confirmed on board.',
        cardClass: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100',
        badgeClass: 'text-emerald-700 dark:text-emerald-400',
        Icon: CheckCircle2,
      };
    case 'SCANNER DISCONNECTED':
      return {
        label: 'SCANNER DISCONNECTED',
        description: 'Bus ESP32 RFID scanner has not sent a recent heartbeat.',
        cardClass: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100',
        badgeClass: 'text-amber-700 dark:text-amber-400',
        Icon: Radio,
      };
    case 'WAITING FOR RFID SCAN':
      return {
        label: 'WAITING FOR RFID SCAN',
        description: 'Scanner is online and trip is active. Tap your RFID card when boarding.',
        cardClass: 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-100',
        badgeClass: 'text-sky-700 dark:text-sky-400',
        Icon: Clock,
      };
    default:
      return {
        label: 'NOT VERIFIED',
        description: 'No verified RFID boarding scan recorded for today’s trip.',
        cardClass: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100',
        badgeClass: 'text-rose-700 dark:text-rose-400',
        Icon: AlertCircle,
      };
  }
}

export function StudentDashboard({
  session,
  state,
  darkMode,
  audioUnlocked,
  muted,
  volume,
  browserPushStatus,
  onToggleDarkMode,
  onUnlockAudio,
  onToggleMute,
  onVolumeChange,
  onEnableBrowserPush,
  onMarkRead,
  onDismissNotification,
  onLogout,
}: StudentDashboardProps) {
  const student = state.students[0];
  const bus = state.buses.find((b) => b.id === student?.assignedBusId);
  const route = state.routes.find((r) => r.id === student?.assignedRouteId);
  const device = state.devices.find((d) => d.busId === student?.assignedBusId);

  const activeTrip = useMemo(() => {
    return (
      state.trips.find((t) => t.busId === student?.assignedBusId && t.status === 'in_progress') ||
      state.trips.find((t) => t.busId === student?.assignedBusId)
    );
  }, [state.trips, student?.assignedBusId]);

  const currentStatus: StudentBoardingStatus = useMemo(() => {
    if (!student) return 'NOT VERIFIED';
    if (!activeTrip) {
      return device?.connectionStatus === 'SCANNER CONNECTED'
        ? 'WAITING FOR RFID SCAN'
        : 'SCANNER DISCONNECTED';
    }
    const summary = evaluateTripBoarding(
      activeTrip,
      [student],
      state.boardingRecords,
      device,
      Date.now(),
      state.settings.scannerTimeoutSeconds
    );
    return summary.evaluations[0]?.status || 'NOT VERIFIED';
  }, [student, activeTrip, state.boardingRecords, device, state.settings.scannerTimeoutSeconds]);

  const lastVerifiedRecord = state.boardingRecords.find((r) => r.verificationStatus === 'VERIFIED');

  const visibleNotifications = useMemo(
    () =>
      filterNotificationsForUser(state.notifications, {
        userId: session.userId,
        role: 'student',
        studentId: student?.id,
        assignedBusId: student?.assignedBusId,
        includeDismissed: false,
      }),
    [state.notifications, session.userId, student]
  );

  const visual = getStatusVisual(currentStatus);
  const StatusIcon = visual.Icon;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <BusIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="text-lg font-bold tracking-tight font-display">TransitGuard Student</span>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span>{student ? student.name : session.displayName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{student?.admissionNumber || 'Student Portal'}</span>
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
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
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

        {!student ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-600 dark:text-slate-300">
            No student transport profile is linked to this account yet. Please contact your school transport administrator.
          </div>
        ) : (
          <>
            {/* Today's Boarding Status Card (Color + Icon + Explicit Text) */}
            <section className={`border rounded-xl p-6 flex flex-wrap items-center justify-between gap-6 ${visual.cardClass}`}>
              <div className="flex items-start gap-4">
                {student.photoUrl ? (
                  <img
                    src={student.photoUrl}
                    alt={`${student.name} profile`}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-slate-900/10 dark:bg-white/10 flex items-center justify-center font-display font-bold text-lg shrink-0">
                    {student.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className={`inline-flex items-center gap-2 text-sm font-bold ${visual.badgeClass}`}>
                    <StatusIcon className="w-5 h-5" />
                    <span>Today’s Status: {visual.label}</span>
                  </div>
                  <h1 className="text-2xl font-bold font-display">
                    {student.name}
                  </h1>
                  <p className="text-sm opacity-90">{visual.description}</p>
                  <p className="text-xs opacity-75 font-mono tabular-nums">
                    Admission {student.admissionNumber} · Class {student.studentClass}-{student.section} · RFID Card {student.rfidUid}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs pt-3 lg:pt-0 lg:pl-6 border-t lg:border-t-0 lg:border-l border-current/15 min-w-[260px]">
                <div>
                  <p className="opacity-70">Assigned Bus</p>
                  <p className="font-semibold text-sm">{bus?.busNumber || student.assignedBusId}</p>
                </div>
                <div>
                  <p className="opacity-70">Route</p>
                  <p className="font-semibold text-sm">{route ? `${route.code} · ${route.name}` : student.assignedRouteId}</p>
                </div>
                <div>
                  <p className="opacity-70">Boarding Point</p>
                  <p className="font-medium">{student.boardingPoint}</p>
                </div>
                <div>
                  <p className="opacity-70">Last Verified Scan</p>
                  <p className="font-mono tabular-nums">
                    {lastVerifiedRecord ? new Date(lastVerifiedRecord.scannedAt).toLocaleTimeString() : 'None recorded'}
                  </p>
                </div>
              </div>
            </section>

            <div className="grid lg:grid-cols-12 gap-6">
              {/* Notifications Panel */}
              <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h2 className="text-base font-semibold font-display">Alerts &amp; Notifications</h2>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {visibleNotifications.length} active
                  </span>
                </div>

                {visibleNotifications.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                    No active notifications for your bus or profile.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                    {visibleNotifications.map((n) => {
                      const isRead = n.readBy.includes(session.userId);
                      const isUrgent = n.priority === 'critical' || n.priority === 'high';
                      return (
                        <article
                          key={n.id}
                          className="py-3.5 first:pt-1 last:pb-1 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              <ShieldAlert className={`w-3.5 h-3.5 shrink-0 ${isUrgent ? 'text-rose-600' : 'text-blue-600'}`} />
                              <span>{n.title}</span>
                            </div>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {n.resolvedStatus === 'resolved' ? 'Resolved' : 'Active'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {n.message}
                          </p>
                          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono tabular-nums">
                              {n.sender} · {new Date(n.createdAt).toLocaleTimeString()}
                            </span>
                            <div className="flex items-center gap-3">
                              {!isRead && (
                                <button
                                  type="button"
                                  onClick={() => onMarkRead(n.id)}
                                  className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  Mark read
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDismissNotification(n.id)}
                                className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                              >
                                Dismiss
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Bus GPS Tracking */}
              <section className="lg:col-span-7">
                <InteractiveMap
                  buses={state.buses}
                  routes={state.routes}
                  gpsLocations={state.gpsLocations}
                  gpsTimeoutSeconds={state.settings.gpsTimeoutSeconds}
                  selectedBusId={student.assignedBusId}
                  authToken={session.token}
                  currentUserId={session.userId}
                  userRole={session.role}
                  mobileLocations={state.mobileLocations}
                />
              </section>
            </div>

            {/* Personal Boarding History */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-slate-500" />
                  <h2 className="text-base font-semibold font-display">My Boarding History</h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {state.boardingRecords.length} records
                </span>
              </div>

              {state.boardingRecords.length === 0 ? (
                <div className="p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                  No RFID boarding scans recorded yet. Scans appear here only after physical RC522 hardware verification.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-5 py-3 font-medium">Scanned Time</th>
                        <th className="px-5 py-3 font-medium">Trip ID</th>
                        <th className="px-5 py-3 font-medium">RFID UID</th>
                        <th className="px-5 py-3 font-medium">Scanner</th>
                        <th className="px-5 py-3 font-medium">Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {state.boardingRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3 font-mono tabular-nums text-xs">
                            {new Date(rec.scannedAt).toLocaleString()}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs">{rec.tripId}</td>
                          <td className="px-5 py-3 font-mono text-xs">{rec.rfidUid}</td>
                          <td className="px-5 py-3 font-mono text-xs">{rec.deviceId}</td>
                          <td className="px-5 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            {rec.verificationStatus}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
