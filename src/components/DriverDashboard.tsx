import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus as BusIcon,
  CheckCircle2,
  Clock,
  LogOut,
  Moon,
  Play,
  Radio,
  ScanLine,
  ShieldAlert,
  Square,
  Sun,
} from 'lucide-react';
import type { AppStateSnapshot, AuthSession } from '../types';
import { evaluateTripBoarding, filterNotificationsForUser } from '../utils/safetyRules';
import { InteractiveMap } from './InteractiveMap';
import { ScannerSection } from './ScannerSection';
import { SoundControlBar } from './SoundControlBar';

interface DriverDashboardProps {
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
  onRefreshState: () => Promise<void>;
  onStartTrip: (tripId: string) => Promise<void>;
  onCompleteTrip: (tripId: string) => Promise<void>;
  onCheckDeadline: (tripId: string) => Promise<void>;
  onResolveAlert: (id: string, note: string) => Promise<void>;
  onLogout: () => void;
}

export function DriverDashboard({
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
  onRefreshState,
  onStartTrip,
  onCompleteTrip,
  onCheckDeadline,
  onResolveAlert,
  onLogout,
}: DriverDashboardProps) {
  const [driverTab, setDriverTab] = useState<'operations' | 'scanner'>('operations');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const bus = state.buses[0];
  const route = state.routes.find((r) => r.id === bus?.routeId);
  const device = state.devices[0];
  const activeTrip = state.trips.find((t) => t.status === 'in_progress') || state.trips[0];

  const boardingSummary = useMemo(() => {
    if (!activeTrip) return null;
    return evaluateTripBoarding(
      activeTrip,
      state.students,
      state.boardingRecords,
      device,
      Date.now(),
      state.settings.scannerTimeoutSeconds
    );
  }, [activeTrip, state.students, state.boardingRecords, device, state.settings.scannerTimeoutSeconds]);

  const driverAlerts = useMemo(
    () =>
      filterNotificationsForUser(state.notifications, {
        userId: session.userId,
        role: 'driver',
        assignedBusId: bus?.id || session.assignedBusId,
        includeDismissed: false,
      }),
    [state.notifications, session.userId, bus?.id, session.assignedBusId]
  );

  const handleResolve = async (id: string) => {
    const note = resolutionNotes[id] || 'Driver verified student status physically.';
    await onResolveAlert(id, note);
    setActionMsg('Alert marked as resolved.');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <BusIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="text-lg font-bold tracking-tight font-display">TransitGuard Driver</span>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span>{session.displayName}</span>
            <span aria-hidden="true">·</span>
            <span>{bus ? `${bus.busNumber} (${bus.plateNumber})` : 'No Bus Assigned'}</span>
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

      <main className="max-w-6xl mx-auto px-6 py-6 space-y-6">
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

        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setDriverTab('operations')}
              className={`px-3.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                driverTab === 'operations'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Trip &amp; Boarding
            </button>
            <button
              type="button"
              onClick={() => setDriverTab('scanner')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                driverTab === 'scanner'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              RFID Scanner
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className="p-3 text-sm bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-lg">
            {actionMsg}
          </div>
        )}

        {driverTab === 'scanner' ? (
          <ScannerSection
            session={session}
            state={state}
            muted={muted}
            volume={volume}
            audioUnlocked={audioUnlocked}
            onUnlockAudio={onUnlockAudio}
            onRefreshState={onRefreshState}
          />
        ) : (
          <>

        {/* Driver Trip & Scanner Summary */}
        <section className="grid md:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">Assigned Bus &amp; Route</p>
            <p className="text-lg font-bold font-display">{bus?.busNumber || 'Unassigned'}</p>
            <p className="text-xs text-slate-600 dark:text-slate-300">{route ? `${route.code} · ${route.name}` : 'No route'}</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">RFID Scanner Hardware</p>
            <p className={`text-sm font-bold inline-flex items-center gap-1.5 ${device?.connectionStatus === 'SCANNER CONNECTED' ? 'text-emerald-600' : 'text-amber-600'}`}>
              <Radio className="w-4 h-4" />
              {device?.connectionStatus || 'SCANNER DISCONNECTED'}
            </p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {device?.lastSeenAt ? `Seen ${new Date(device.lastSeenAt).toLocaleTimeString()}` : 'No heartbeat yet'}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">Students Verified</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600">
              {boardingSummary ? boardingSummary.verifiedCount : 0} / {state.students.length}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Hardware RFID confirmed</p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">Not Yet Verified</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-rose-600">
              {boardingSummary ? boardingSummary.notYetVerifiedCount : state.students.length}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Awaiting scan or check</p>
          </div>
        </section>

        {/* Active Trip Controls */}
        {activeTrip && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold font-display">
                Trip {activeTrip.id} · {activeTrip.direction === 'morning_pickup' ? 'Morning Pickup' : 'Afternoon Drop'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Status: {activeTrip.status.toUpperCase()} · Boarding Deadline: {new Date(activeTrip.boardingDeadline).toLocaleTimeString()}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {activeTrip.status === 'scheduled' && (
                <button
                  type="button"
                  onClick={() => onStartTrip(activeTrip.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Start Trip
                </button>
              )}
              {activeTrip.status === 'in_progress' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!audioUnlocked) {
                        void onUnlockAudio();
                      }
                      void onCheckDeadline(activeTrip.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" /> Evaluate Missing / Deadline
                  </button>
                  <button
                    type="button"
                    onClick={() => onCompleteTrip(activeTrip.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" /> Complete Trip
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Student Boarding Manifest (Read-only identities) */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold font-display">Assigned Student Boarding Status</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Read-only manifest. Student identity records can only be modified by Administrators.</p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Student</th>
                    <th className="px-5 py-3 font-medium">Boarding Point</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Scan Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(boardingSummary?.evaluations || state.students.map((s) => ({ student: s, status: 'NOT VERIFIED' as const, boardingRecord: undefined }))).map(({ student, status, boardingRecord }) => (
                    <tr key={student.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3">
                        <p className="font-medium">{student.name}</p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{student.admissionNumber}</p>
                      </td>
                      <td className="px-5 py-3 text-xs">{student.boardingPoint}</td>
                      <td className="px-5 py-3 text-xs font-semibold">
                        {status === 'VERIFIED' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> VERIFIED
                          </span>
                        ) : status === 'WAITING FOR RFID SCAN' ? (
                          <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400">
                            <Clock className="w-3.5 h-3.5" /> WAITING FOR RFID SCAN
                          </span>
                        ) : status === 'SCANNER DISCONNECTED' ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                            <Radio className="w-3.5 h-3.5" /> SCANNER DISCONNECTED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                            <AlertTriangle className="w-3.5 h-3.5" /> NOT YET VERIFIED
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                        {boardingRecord ? new Date(boardingRecord.scannedAt).toLocaleTimeString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Driver Alerts & Investigation */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                <h2 className="text-base font-semibold font-display">Bus Alerts &amp; Investigation</h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">{driverAlerts.length}</span>
            </div>

            {driverAlerts.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">No active alerts for your bus.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {driverAlerts.map((alert) => (
                  <div key={alert.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{alert.title}</span>
                      <span className={`text-[11px] font-semibold ${alert.resolvedStatus === 'resolved' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {alert.resolvedStatus.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{alert.message}</p>
                    {alert.resolvedStatus === 'unresolved' && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={resolutionNotes[alert.id] || ''}
                          onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [alert.id]: e.target.value }))}
                          placeholder="Investigation note (e.g. Parent called, absent)"
                          className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                        />
                        <button
                          type="button"
                          onClick={() => handleResolve(alert.id)}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md cursor-pointer whitespace-nowrap"
                        >
                          Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <InteractiveMap
          buses={state.buses}
          routes={state.routes}
          gpsLocations={state.gpsLocations}
          gpsTimeoutSeconds={state.settings.gpsTimeoutSeconds}
          selectedBusId={bus?.id}
          authToken={session.token}
          currentUserId={session.userId}
          userRole={session.role}
          mobileLocations={state.mobileLocations}
        />
          </>
        )}
      </main>
    </div>
  );
}
