import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bus,
  CheckCircle2,
  CreditCard,
  MapPin,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppStateSnapshot, AuthSession, SimulatedScanRecord } from '../types';
import { activeScannerDriver, type ScanOutcome } from '../services/scannerSimulation';
import { scannerAudio } from '../utils/scannerAudio';

type ScanPhase = 'idle' | 'scanning' | 'result';

interface ScannerSectionProps {
  session: AuthSession;
  state: AppStateSnapshot;
  muted: boolean;
  volume: number;
  audioUnlocked: boolean;
  onUnlockAudio: () => Promise<void>;
  onRefreshState: () => Promise<void>;
}

const SCAN_DURATION_MS = activeScannerDriver.scanDurationMs; // 3000ms

export function ScannerSection({
  session,
  state,
  muted,
  volume,
  audioUnlocked,
  onUnlockAudio,
  onRefreshState,
}: ScannerSectionProps) {
  const [phase, setPhase] = useState<ScanPhase>('idle');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(state.students[0]?.id || '');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(state.devices[0]?.id || '');
  const [progress, setProgress] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(3.0);
  const [activeResult, setActiveResult] = useState<SimulatedScanRecord | null>(null);
  const [confirmingBoarding, setConfirmingBoarding] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [localAudioReady, setLocalAudioReady] = useState<boolean>(audioUnlocked || scannerAudio.isUnlocked());

  const phaseRef = useRef<ScanPhase>('idle');
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanSessionRef = useRef<number>(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!selectedStudentId && state.students.length > 0) {
      setSelectedStudentId(state.students[0].id);
    }
  }, [state.students, selectedStudentId]);

  useEffect(() => {
    if (!selectedDeviceId && state.devices.length > 0) {
      setSelectedDeviceId(state.devices[0].id);
    }
  }, [state.devices, selectedDeviceId]);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const ensureAudioReady = useCallback(async () => {
    const unlocked = await scannerAudio.unlock();
    if (unlocked) {
      setLocalAudioReady(true);
    }
    if (!audioUnlocked) {
      await onUnlockAudio().catch(() => {});
    }
  }, [audioUnlocked, onUnlockAudio]);

  const selectedDevice = useMemo(
    () => state.devices.find((d) => d.id === selectedDeviceId) || state.devices[0],
    [state.devices, selectedDeviceId]
  );

  const selectedStudent = useMemo(
    () => state.students.find((s) => s.id === selectedStudentId) || state.students[0],
    [state.students, selectedStudentId]
  );

  const activeTripForStudent = useMemo(() => {
    if (!activeResult?.busId) return undefined;
    return state.trips.find((t) => t.busId === activeResult.busId && t.status === 'in_progress');
  }, [state.trips, activeResult?.busId]);

  // Keep activeResult synchronized with state updates (e.g., if boarding is confirmed)
  useEffect(() => {
    if (!activeResult) return;
    const latest = state.simulatedScans?.find((s) => s.id === activeResult.id);
    if (latest && (latest.boardingConfirmed !== activeResult.boardingConfirmed || latest.boardingConfirmedAt !== activeResult.boardingConfirmedAt)) {
      setActiveResult(latest);
    }
  }, [state.simulatedScans, activeResult]);

  const triggerDemoScan = useCallback(
    async (outcome: ScanOutcome) => {
      if (phaseRef.current === 'scanning') {
        return;
      }

      clearTimers();
      scanSessionRef.current += 1;
      const currentRunId = scanSessionRef.current;

      setErrorMessage(null);
      setPhase('scanning');
      phaseRef.current = 'scanning';
      setProgress(0);
      setRemainingSeconds(3.0);

      await ensureAudioReady();
      void scannerAudio.playScanStart({ muted, volume });

      const startedAt = performance.now();

      const updateFrame = () => {
        if (scanSessionRef.current !== currentRunId) return;
        const elapsed = performance.now() - startedAt;
        const pct = Math.min(1, elapsed / SCAN_DURATION_MS);
        const rem = Math.max(0, (SCAN_DURATION_MS - elapsed) / 1000);
        setProgress(pct);
        setRemainingSeconds(rem);
        if (pct < 1) {
          rafRef.current = window.requestAnimationFrame(updateFrame);
        }
      };
      rafRef.current = window.requestAnimationFrame(updateFrame);

      const waitExact3Seconds = new Promise<void>((resolve) => {
        timerRef.current = window.setTimeout(() => {
          resolve();
        }, SCAN_DURATION_MS);
      });

      const scanRequest = activeScannerDriver.executeScan({
        token: session.token,
        outcome,
        studentId: outcome === 'VERIFIED' ? selectedStudent?.id : undefined,
        deviceId: selectedDevice?.id,
      });

      try {
        const [, record] = await Promise.all([waitExact3Seconds, scanRequest]);
        if (scanSessionRef.current !== currentRunId) return;

        clearTimers();
        setProgress(1);
        setRemainingSeconds(0);
        setActiveResult(record);
        setPhase('result');
        phaseRef.current = 'result';

        if (record.status === 'VERIFIED') {
          void scannerAudio.playVerifiedBeep({ muted, volume });
        } else {
          void scannerAudio.playErrorBeep({ muted, volume });
        }

        await onRefreshState();
      } catch (err) {
        if (scanSessionRef.current !== currentRunId) return;
        clearTimers();
        setPhase('idle');
        phaseRef.current = 'idle';
        setErrorMessage(err instanceof Error ? err.message : 'Unable to complete simulated scan.');
        void scannerAudio.playErrorBeep({ muted, volume });
      }
    },
    [
      clearTimers,
      ensureAudioReady,
      muted,
      volume,
      session.token,
      selectedStudent?.id,
      selectedDevice?.id,
      onRefreshState,
    ]
  );

  // Silent background keyboard triggers: 1 -> verified, 2 -> not verified
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (event.key === '1' || event.code === 'Digit1' || event.code === 'Numpad1') {
        event.preventDefault();
        void triggerDemoScan('VERIFIED');
      } else if (event.key === '2' || event.code === 'Digit2' || event.code === 'Numpad2') {
        event.preventDefault();
        void triggerDemoScan('NOT VERIFIED');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [triggerDemoScan]);

  const handleReset = useCallback(() => {
    clearTimers();
    scanSessionRef.current += 1;
    setPhase('idle');
    phaseRef.current = 'idle';
    setActiveResult(null);
    setProgress(0);
    setRemainingSeconds(3.0);
    setErrorMessage(null);
    void ensureAudioReady();
  }, [clearTimers, ensureAudioReady]);

  const handleConfirmBoarding = async () => {
    if (!activeResult || activeResult.status !== 'VERIFIED' || confirmingBoarding) return;
    setConfirmingBoarding(true);
    setErrorMessage(null);
    try {
      await ensureAudioReady();
      const res = await activeScannerDriver.confirmBoarding(session.token, activeResult.id);
      setActiveResult(res.scan);
      void scannerAudio.playBoardingConfirmed({ muted, volume });
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to confirm boarding.');
      void scannerAudio.playErrorBeep({ muted, volume });
    } finally {
      setConfirmingBoarding(false);
    }
  };

  // Circle stroke math for 3-second SVG ring
  const ringRadius = 86;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress);

  return (
    <div
      onPointerDown={() => void ensureAudioReady()}
      className="space-y-6"
    >
      {/* Hardware Simulation Indicator & Reader Configuration */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>HARDWARE SIMULATION · TEMPORARY DEMO MODE</span>
          </div>
          <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
            13.56 MHz RFID Boarding Terminal
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Physical scanner hardware is offline. Simulated reads sync to the Admin Dashboard and clearly remain marked as demo results.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {state.students.length > 0 && (
            <select
              aria-label="Target student credential for hardware simulation"
              value={selectedStudentId}
              disabled={phase === 'scanning'}
              onChange={(e) => {
                setSelectedStudentId(e.target.value);
                e.currentTarget.blur();
              }}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg max-w-[230px] disabled:opacity-60"
            >
              {state.students.map((stu) => (
                <option key={stu.id} value={stu.id}>
                  {stu.name} ({stu.rfidUid})
                </option>
              ))}
            </select>
          )}

          {state.devices.length > 0 && (
            <select
              aria-label="Target reader unit"
              value={selectedDeviceId}
              disabled={phase === 'scanning'}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                e.currentTarget.blur();
              }}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg max-w-[220px] disabled:opacity-60"
            >
              {state.devices.map((dev) => (
                <option key={dev.id} value={dev.id}>
                  {dev.label}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void ensureAudioReady()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            ) : (
              <Volume2 className={`w-3.5 h-3.5 ${localAudioReady ? 'text-emerald-600' : 'text-amber-600'}`} />
            )}
            <span>{muted ? 'Audio Muted' : localAudioReady ? 'Scanner Audio Ready' : 'Enable Scanner Audio'}</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 text-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-lg flex items-center justify-between gap-4"
        >
          <span>{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-xs underline cursor-pointer">
            Close
          </button>
        </div>
      )}

      {/* Hardware Scanner Enclosure */}
      <section className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl overflow-hidden">
        {/* Top Metallic Bezel Strip */}
        <div className="px-6 py-4 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3 font-mono">
            <span className="text-slate-400">READER UNIT</span>
            <span className="text-slate-100 font-semibold">{selectedDevice?.id || 'sim_rfid_reader_01'}</span>
            <span aria-hidden="true" className="text-slate-600">/</span>
            <span className="text-slate-400">ISO 14443-A · 13.56 MHz</span>
          </div>

          <div className="flex items-center gap-3 font-mono text-amber-400">
            <span>DEMO SIMULATION</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-400">
              PHYSICAL LINK: {selectedDevice?.connectionStatus || 'SCANNER DISCONNECTED'}
            </span>
          </div>
        </div>

        {/* Main Terminal Viewport */}
        <div className="p-6 sm:p-10 min-h-[420px] flex flex-col items-center justify-center transition-all duration-300">
          {phase === 'idle' && (
            <div className="w-full max-w-2xl flex flex-col items-center text-center space-y-6 animate-[fadeIn_220ms_ease-out]">
              {/* Physical RF Sensor Pad Graphic */}
              <div className="relative w-44 h-44 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border border-slate-700/80 bg-slate-900/80" />
                <div className="absolute inset-4 rounded-full border border-dashed border-sky-500/35" />
                <div className="absolute inset-9 rounded-full border border-sky-400/25" />
                <div className="relative z-10 w-16 h-16 rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center">
                  <CreditCard className="w-7 h-7 text-sky-400" />
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-xs tracking-wider text-sky-400">
                  HARDWARE SIMULATION STANDBY
                </p>
                <h3 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-white">
                  Reader Ready for Credential Scan
                </h3>
                <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
                  Awaiting RFID card presentation on the terminal sensor pad. All simulated reads are tagged as demo results.
                </p>
              </div>

              <div className="w-full max-w-md grid grid-cols-2 gap-4 pt-2 border-t border-slate-800/90 text-left text-xs">
                <div className="py-2">
                  <p className="text-slate-500">Queued Profile</p>
                  <p className="font-medium text-slate-200 truncate">
                    {selectedStudent ? selectedStudent.name : 'No student selected'}
                  </p>
                </div>
                <div className="py-2">
                  <p className="text-slate-500">Assigned RFID UID</p>
                  <p className="font-mono text-slate-200 tabular-nums">
                    {selectedStudent ? selectedStudent.rfidUid : '—'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {phase === 'result' && activeResult && (
            <div className="w-full max-w-3xl space-y-6 animate-[fadeIn_260ms_ease-out]">
              {/* Result Status Banner */}
              <div
                className={`rounded-xl border p-6 flex flex-wrap items-center justify-between gap-4 transition-colors duration-300 ${
                  activeResult.status === 'VERIFIED'
                    ? 'bg-emerald-950/45 border-emerald-500/60 text-emerald-100'
                    : 'bg-rose-950/45 border-rose-500/60 text-rose-100'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div
                    className={`w-14 h-14 rounded-xl flex items-center justify-center shrink-0 border ${
                      activeResult.status === 'VERIFIED'
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-400'
                        : 'bg-rose-500/15 border-rose-400/50 text-rose-400'
                    }`}
                  >
                    {activeResult.status === 'VERIFIED' ? (
                      <CheckCircle2 className="w-8 h-8" />
                    ) : (
                      <AlertOctagon className="w-8 h-8" />
                    )}
                  </div>

                  <div className="space-y-1">
                    <p className="font-mono text-xs tracking-wider text-amber-300">
                      DEMO SIMULATION RESULT · HARDWARE EMULATION
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-bold font-display tracking-tight">
                      STATUS: {activeResult.status}
                    </h3>
                    <p className="text-xs opacity-80 font-mono tabular-nums">
                      UID {activeResult.rfidUid} · {new Date(activeResult.scannedAt).toLocaleTimeString()} · Reader {activeResult.deviceId}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900/80 hover:bg-slate-800 text-slate-100 border border-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Scanner
                </button>
              </div>

              {/* Verified Student Information + Boarding Confirmation State */}
              {activeResult.status === 'VERIFIED' ? (
                <div className="grid md:grid-cols-12 gap-5">
                  {/* Registered Student Details */}
                  <div className="md:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <UserCheck className="w-4 h-4 text-emerald-400" />
                        <span>Registered Student Record</span>
                      </div>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {activeResult.admissionNumber}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <p className="text-slate-500">Full Name</p>
                        <p className="text-sm font-semibold text-white mt-0.5">{activeResult.studentName}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Class &amp; Roll</p>
                        <p className="font-mono text-slate-200 mt-0.5 tabular-nums">
                          Class {activeResult.studentClass}-{activeResult.section} · Roll #{activeResult.rollNumber}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Assigned Bus</p>
                        <p className="font-medium text-slate-200 mt-0.5 inline-flex items-center gap-1.5">
                          <Bus className="w-3.5 h-3.5 text-sky-400" />
                          {activeResult.busNumber || activeResult.busId}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Assigned Route</p>
                        <p className="font-medium text-slate-200 mt-0.5">
                          {activeResult.routeCode ? `${activeResult.routeCode} · ${activeResult.routeName || ''}` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Boarding Point</p>
                        <p className="font-medium text-slate-200 mt-0.5 inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {activeResult.boardingPoint}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Parent / Guardian</p>
                        <p className="font-medium text-slate-200 mt-0.5">{activeResult.parentName || '—'}</p>
                        <p className="font-mono text-slate-400 tabular-nums">{activeResult.parentContact}</p>
                      </div>
                    </div>
                  </div>

                  {/* Boarding Confirmation Panel (Shown ONLY when actual boarding is confirmed) */}
                  <div className="md:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
                    {activeResult.boardingConfirmed ? (
                      <div className="space-y-3">
                        <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-400">
                          <ShieldCheck className="w-4 h-4" />
                          <span>Boarding Confirmed</span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          Actual boarding has been confirmed and recorded on trip{' '}
                          <span className="font-mono text-slate-100">{activeResult.tripId || 'active'}</span>.
                        </p>
                        <p className="font-mono text-xs text-slate-400 tabular-nums">
                          Confirmed at:{' '}
                          {activeResult.boardingConfirmedAt
                            ? new Date(activeResult.boardingConfirmedAt).toLocaleTimeString()
                            : new Date(activeResult.scannedAt).toLocaleTimeString()}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="inline-flex items-center gap-2 text-sm font-semibold text-amber-400">
                          <ShieldAlert className="w-4 h-4" />
                          <span>Boarding Not Yet Confirmed</span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          Identity verification succeeded in hardware simulation mode. Boarding confirmation is withheld until actual boarding is confirmed on an active trip.
                        </p>
                        {activeTripForStudent ? (
                          <button
                            type="button"
                            disabled={confirmingBoarding}
                            onClick={() => void handleConfirmBoarding()}
                            className="w-full py-2.5 px-4 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {confirmingBoarding ? 'Confirming Boarding...' : 'Confirm Actual Boarding'}
                          </button>
                        ) : (
                          <p className="text-xs font-mono text-slate-500">
                            No active in-progress trip found for {activeResult.busNumber || activeResult.busId}.
                          </p>
                        )}
                      </div>
                    )}

                    <p className="text-[11px] font-mono text-slate-500 border-t border-slate-800 pt-3">
                      Admin Dashboard updated with scan log.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-rose-300">
                      Credential Rejection (Demo Simulation)
                    </p>
                    <p className="text-xs text-slate-400">
                      The presented RFID UID <span className="font-mono text-slate-200">{activeResult.rfidUid}</span> did not match an active registered student credential. No boarding record was created.
                    </p>
                  </div>
                  <p className="text-xs font-mono text-slate-500">
                    Admin Dashboard alert log updated.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Full-Screen 3-Second Scanning Animation Overlay */}
      {phase === 'scanning' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="RFID Hardware Scanning in Progress"
          className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md text-slate-100 flex flex-col items-center justify-between p-6 sm:p-10"
        >
          {/* Top Simulation Telemetry Bar */}
          <div className="w-full max-w-4xl flex items-center justify-between gap-4 text-xs font-mono border-b border-slate-800 pb-4">
            <span className="text-amber-400">HARDWARE SIMULATION · DEMO MODE</span>
            <span className="text-slate-400 tabular-nums">
              READER: {selectedDevice?.id || 'sim_rfid_reader_01'}
            </span>
          </div>

          {/* Center Rotating Scanner Beam & 3-Second Countdown */}
          <div className="flex flex-col items-center text-center space-y-8 my-auto">
            <div className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
              {/* Outer 3-second progress SVG ring */}
              <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 200 200">
                <circle
                  cx="100"
                  cy="100"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(51, 65, 85, 0.55)"
                  strokeWidth="4"
                />
                <circle
                  cx="100"
                  cy="100"
                  r={ringRadius}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>

              {/* Rotating Conic Scanner Beam */}
              <div
                className="absolute inset-6 rounded-full animate-spin"
                style={{
                  animationDuration: '1.4s',
                  background:
                    'conic-gradient(from 0deg, rgba(56, 189, 248, 0.52) 0deg, rgba(56, 189, 248, 0.14) 55deg, transparent 120deg, transparent 360deg)',
                }}
              />

              {/* Inner RF Antenna Concentric Reticle */}
              <div className="absolute inset-8 rounded-full bg-slate-950/90 border border-sky-400/35 flex flex-col items-center justify-center">
                <div className="w-24 h-24 rounded-full border border-dashed border-sky-400/40 flex flex-col items-center justify-center space-y-1">
                  <span className="font-mono text-3xl font-bold tabular-nums text-sky-300">
                    {remainingSeconds.toFixed(1)}s
                  </span>
                  <span className="font-mono text-[10px] tracking-widest text-slate-400">
                    13.56 MHz
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <p className="font-mono text-sm tracking-widest text-sky-400">
                Scanning...
              </p>
              <h2 className="text-2xl sm:text-4xl font-bold font-display tracking-tight text-white flex items-center justify-center gap-2">
                <span>READING STUDENT ID...</span>
              </h2>

              {/* Animated Loading Dots */}
              <div className="flex items-center justify-center gap-2 pt-1" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-bounce [animation-delay:-0.3s]" />
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-bounce [animation-delay:-0.15s]" />
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-bounce" />
              </div>

              <div className="w-64 sm:w-80 h-1.5 bg-slate-800 rounded-full overflow-hidden mx-auto mt-3">
                <div
                  className="h-full bg-sky-400 transition-none"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="w-full max-w-4xl flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-800 pt-4">
            <span>DO NOT REMOVE CREDENTIAL DURING READ</span>
            <span>TIMEOUT: 3.0s</span>
          </div>
        </div>
      )}
    </div>
  );
}
