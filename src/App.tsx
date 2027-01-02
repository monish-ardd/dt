import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppNotification, AppStateSnapshot, AuthSession } from './types';
import { apiClient, setUnauthorizedHandler } from './lib/api';
import { registerMessagingServiceWorker, signOutFirebase } from './lib/firebase';
import { mirrorSnapshotToFirestoreAsAdmin, subscribeFirestoreSync, syncFirebaseUserProfile } from './lib/firestoreSync';
import { alertAudio } from './utils/alertAudio';
import { filterNotificationsForUser } from './utils/safetyRules';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminPortalLogin } from './components/AdminPortalLogin';
import { DriverDashboard } from './components/DriverDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { StudentDashboard } from './components/StudentDashboard';

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [portalView, setPortalView] = useState<'main' | 'admin_portal'>(() =>
    typeof window !== 'undefined' && (window.location.hash === '#admin' || window.location.pathname === '/admin')
      ? 'admin_portal'
      : 'main'
  );
  const [state, setState] = useState<AppStateSnapshot | null>(null);
  const [loadingState, setLoadingState] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  // Audio & Browser Notification State
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [browserPushStatus, setBrowserPushStatus] = useState<string>('Not enabled');
  const [capturedRfidUid, setCapturedRfidUid] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const initialNotificationsSeeded = useRef(false);
  const knownNotificationsRef = useRef<Map<string, { resolvedStatus: string; dismissedLen: number; updatedAt: string }>>(new Map());
  const pendingAlertRef = useRef<{ notif: AppNotification; forceReplay?: boolean } | null>(null);
  const sessionRef = useRef<AuthSession | null>(null);
  const stateRef = useRef<AppStateSnapshot | null>(null);
  const sessionStartedAtRef = useRef<number>(Date.now());
  const audioSettingsRef = useRef({ audioUnlocked: false, muted: false, volume: 0.85 });

  useEffect(() => {
    audioSettingsRef.current = { audioUnlocked, muted, volume };
  }, [audioUnlocked, muted, volume]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const isNotificationRelevantToCurrentUser = useCallback((notif: AppNotification): boolean => {
    const activeSession = sessionRef.current;
    if (!activeSession) return false;
    if (activeSession.role === 'admin') return true;

    const currentState = stateRef.current;
    let studentId = activeSession.studentId;
    let assignedBusId = activeSession.assignedBusId;

    if (activeSession.role === 'student' && currentState) {
      const stu = currentState.students.find((s) => s.id === activeSession.studentId || s.userId === activeSession.userId);
      if (stu) {
        studentId = stu.id;
        assignedBusId = stu.assignedBusId;
      }
    } else if (activeSession.role === 'driver' && currentState) {
      const drv = currentState.drivers.find((d) => d.id === activeSession.driverId || d.userId === activeSession.userId);
      if (drv?.assignedBusId) {
        assignedBusId = drv.assignedBusId;
      }
    }

    return (
      filterNotificationsForUser([notif], {
        userId: activeSession.userId,
        role: activeSession.role,
        studentId,
        assignedBusId,
        includeDismissed: true,
      }).length > 0
    );
  }, []);

  const triggerIncomingNotificationFeedback = useCallback(
    async (notif: AppNotification, forceReplay = false) => {
      if (!isNotificationRelevantToCurrentUser(notif)) {
        return;
      }

      const { muted: isMuted, volume: currentVol } = audioSettingsRef.current;
      if (forceReplay || !alertAudio.hasPlayed(notif.id)) {
        const res = await alertAudio.playAlert({
          notificationId: notif.id,
          priority: notif.priority,
          volume: currentVol,
          muted: isMuted,
          forceReplay,
        });
        if (res.played) {
          setAudioUnlocked(true);
          if (pendingAlertRef.current?.notif.id === notif.id) {
            pendingAlertRef.current = null;
          }
        } else if (!isMuted && currentVol > 0 && (forceReplay || !alertAudio.hasPlayed(notif.id))) {
          pendingAlertRef.current = { notif, forceReplay };
        }
      }

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(notif.title, {
            body: notif.message,
            tag: notif.id,
          });
        } catch {
          // Service worker handles background display if window constructor is restricted
        }
      }
    },
    [isNotificationRelevantToCurrentUser]
  );

  const flushPendingAlert = useCallback(() => {
    const pending = pendingAlertRef.current;
    if (!pending) return;
    pendingAlertRef.current = null;
    void triggerIncomingNotificationFeedback(pending.notif, Boolean(pending.forceReplay));
  }, [triggerIncomingNotificationFeedback]);

  const applySnapshot = useCallback(
    (snapshot: AppStateSnapshot, activeSession: AuthSession, skipMirror = false) => {
      stateRef.current = snapshot;
      setState(snapshot);

      // Mark existing notifications at login so historical alerts don't suddenly blare
      if (!initialNotificationsSeeded.current) {
        knownNotificationsRef.current.clear();
        for (const n of snapshot.notifications) {
          knownNotificationsRef.current.set(n.id, {
            resolvedStatus: n.resolvedStatus,
            dismissedLen: n.dismissedBy.length,
            updatedAt: n.updatedAt,
          });
        }
        alertAudio.markAlreadySeen(snapshot.notifications.map((n) => n.id));
        initialNotificationsSeeded.current = true;
      } else {
        // Play incoming or resurfaced alerts discovered via SSE, polling, or Firestore sync
        for (const notif of snapshot.notifications) {
          const prev = knownNotificationsRef.current.get(notif.id);
          const isNew = !prev;
          const isResurfaced = Boolean(
            prev &&
              prev.dismissedLen > 0 &&
              notif.dismissedBy.length === 0 &&
              notif.resolvedStatus === 'unresolved' &&
              prev.updatedAt !== notif.updatedAt
          );
          knownNotificationsRef.current.set(notif.id, {
            resolvedStatus: notif.resolvedStatus,
            dismissedLen: notif.dismissedBy.length,
            updatedAt: notif.updatedAt,
          });

          if (isNew || isResurfaced) {
            void triggerIncomingNotificationFeedback(notif, isResurfaced);
          }
        }
      }

      if (!skipMirror && activeSession.role === 'admin' && activeSession.authProvider === 'firebase_google') {
        void mirrorSnapshotToFirestoreAsAdmin(snapshot);
      }
    },
    [triggerIncomingNotificationFeedback]
  );

  const fetchState = useCallback(
    async (activeSession: AuthSession) => {
      setLoadingState(true);
      try {
        const snapshot = await apiClient.getState(activeSession.token);
        applySnapshot(snapshot, activeSession);
      } finally {
        setLoadingState(false);
      }
    },
    [applySnapshot]
  );

  // Connect real-time SSE + visibility/focus/polling fallback + Firestore listener when authenticated
  useEffect(() => {
    if (!session) return;

    sessionStartedAtRef.current = Date.now();
    void fetchState(session);

    let disposed = false;
    let refreshInFlight = false;
    let sseHasConnectedOnce = false;

    const refresh = (skipMirror = false) => {
      if (disposed || refreshInFlight) return;
      refreshInFlight = true;
      apiClient
        .getState(session.token)
        .then((snap) => {
          if (!disposed) {
            applySnapshot(snap, session, skipMirror);
          }
        })
        .catch(() => {})
        .finally(() => {
          refreshInFlight = false;
        });
    };

    const es = new EventSource(`/api/events/stream?token=${encodeURIComponent(session.token)}`);

    es.addEventListener('connected', () => {
      if (!sseHasConnectedOnce) {
        sseHasConnectedOnce = true;
        return;
      }
      // Catch up on any updates missed while disconnected/sleeping
      refresh();
    });

    es.addEventListener('notification', (ev) => {
      try {
        const notif = JSON.parse((ev as MessageEvent).data) as AppNotification;
        const prev = knownNotificationsRef.current.get(notif.id);
        const isResurfaced = Boolean(
          prev &&
            prev.dismissedLen > 0 &&
            notif.dismissedBy.length === 0 &&
            notif.resolvedStatus === 'unresolved'
        );
        knownNotificationsRef.current.set(notif.id, {
          resolvedStatus: notif.resolvedStatus,
          dismissedLen: notif.dismissedBy.length,
          updatedAt: notif.updatedAt,
        });
        void triggerIncomingNotificationFeedback(notif, isResurfaced);
      } catch {
        // ignore malformed event
      }
      refresh();
    });

    es.addEventListener('rfid_captured', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { rfidUid: string };
        if (data.rfidUid) {
          setCapturedRfidUid(data.rfidUid);
        }
      } catch {
        // ignore
      }
      refresh();
    });

    const refreshOnEvent = () => refresh();
    es.addEventListener('hardware_update', refreshOnEvent);
    es.addEventListener('boarding_verified', refreshOnEvent);
    es.addEventListener('simulation_scan', refreshOnEvent);
    es.addEventListener('gps_update', refreshOnEvent);
    es.addEventListener('mobile_location_update', refreshOnEvent);
    es.addEventListener('trip_update', refreshOnEvent);
    es.addEventListener('notification_updated', refreshOnEvent);
    es.addEventListener('state_sync', refreshOnEvent);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    };
    const handleFocus = () => refresh();
    const handleOnline = () => refresh();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    // Lightweight periodic sync ensures mobile browsers & proxied networks stay synchronized
    const pollIntervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    }, 4000);

    const unsubFirestore = subscribeFirestoreSync(
      session,
      (patch) => {
        if (disposed || session.role !== 'admin') return;
        apiClient
          .importFirestoreState(session.token, patch as unknown as Record<string, unknown>)
          .then((res) => {
            if (res.changed && !disposed) {
              refresh(true);
            }
          })
          .catch(() => {});
      },
      () => refresh()
    );

    return () => {
      disposed = true;
      es.close();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(pollIntervalId);
      if (unsubFirestore) unsubFirestore();
    };
  }, [session, fetchState, applySnapshot, triggerIncomingNotificationFeedback]);

  // Auto-unlock browser AudioContext on the user's first tap/click/keypress so real incoming alerts always play
  useEffect(() => {
    if (!session) return;

    const unlockFromGesture = () => {
      if (alertAudio.isUnlocked() && !pendingAlertRef.current) return;
      void alertAudio.unlock().then((res) => {
        if (res.unlocked) {
          setAudioUnlocked(true);
          flushPendingAlert();
        }
      });
    };

    window.addEventListener('pointerdown', unlockFromGesture, { passive: true });
    window.addEventListener('keydown', unlockFromGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockFromGesture);
      window.removeEventListener('keydown', unlockFromGesture);
    };
  }, [session, flushPendingAlert]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      setState(null);
      initialNotificationsSeeded.current = false;
      knownNotificationsRef.current.clear();
      pendingAlertRef.current = null;
      setSessionNotice('Your session expired or the server restarted. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const handleAuthenticated = async (newSession: AuthSession, audioUnlockedNow: boolean) => {
    initialNotificationsSeeded.current = false;
    knownNotificationsRef.current.clear();
    pendingAlertRef.current = null;
    sessionStartedAtRef.current = Date.now();
    setSessionNotice(null);
    setAudioUnlocked(audioUnlockedNow || alertAudio.isUnlocked());
    setSession(newSession);
    await syncFirebaseUserProfile(newSession);
  };

  const handleUnlockAudio = async () => {
    const res = await alertAudio.unlock();
    setAudioUnlocked(res.unlocked);
    if (res.unlocked) {
      flushPendingAlert();
    }
  };

  const handleEnableBrowserPush = async () => {
    const res = await registerMessagingServiceWorker((payload) => {
      if (payload.title) {
        alertAudio.playAlert({
          notificationId: `fcm_${Date.now()}`,
          priority: 'high',
          volume,
          muted,
        });
      }
    });
    if (res.token) {
      setBrowserPushStatus('Enabled (FCM Ready)');
    } else if (res.supported && Notification.permission === 'granted') {
      setBrowserPushStatus('Granted');
    } else {
      setBrowserPushStatus(res.reason || 'Blocked');
    }
  };

  const handleOpenAdminPortal = () => {
    setSessionNotice(null);
    setPortalView('admin_portal');
    if (typeof window !== 'undefined') {
      window.location.hash = 'admin';
    }
  };

  const handleBackToMainPortal = () => {
    setSessionNotice(null);
    setPortalView('main');
    if (typeof window !== 'undefined' && window.location.hash === '#admin') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const handleLogout = async () => {
    if (session?.authProvider === 'firebase_google') {
      await signOutFirebase().catch(() => {});
    }
    setSession(null);
    setState(null);
    initialNotificationsSeeded.current = false;
    knownNotificationsRef.current.clear();
    pendingAlertRef.current = null;
    setPortalView('main');
    if (typeof window !== 'undefined' && window.location.hash === '#admin') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {!session ? (
        portalView === 'admin_portal' ? (
          <AdminPortalLogin
            darkMode={darkMode}
            sessionNotice={sessionNotice}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onBackToMain={handleBackToMainPortal}
            onAuthenticated={handleAuthenticated}
          />
        ) : (
          <LoginView
            darkMode={darkMode}
            sessionNotice={sessionNotice}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onOpenAdminPortal={handleOpenAdminPortal}
            onAuthenticated={handleAuthenticated}
          />
        )
      ) : !state ? (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
          {loadingState ? 'Loading real-time transport state...' : 'Initializing dashboard...'}
        </div>
      ) : session.role === 'admin' ? (
        <AdminDashboard
          session={session}
          state={state}
          darkMode={darkMode}
          audioUnlocked={audioUnlocked}
          muted={muted}
          volume={volume}
          browserPushStatus={browserPushStatus}
          capturedRfidUid={capturedRfidUid}
          onClearCapturedRfid={() => setCapturedRfidUid(null)}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onUnlockAudio={handleUnlockAudio}
          onToggleMute={() => setMuted((m) => !m)}
          onVolumeChange={setVolume}
          onEnableBrowserPush={handleEnableBrowserPush}
          onRefreshState={() => fetchState(session)}
          onLogout={handleLogout}
        />
      ) : session.role === 'driver' ? (
        <DriverDashboard
          session={session}
          state={state}
          darkMode={darkMode}
          audioUnlocked={audioUnlocked}
          muted={muted}
          volume={volume}
          browserPushStatus={browserPushStatus}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onUnlockAudio={handleUnlockAudio}
          onToggleMute={() => setMuted((m) => !m)}
          onVolumeChange={setVolume}
          onEnableBrowserPush={handleEnableBrowserPush}
          onRefreshState={() => fetchState(session)}
          onStartTrip={async (id) => {
            await apiClient.startTrip(session.token, id);
            await fetchState(session);
          }}
          onCompleteTrip={async (id) => {
            await apiClient.completeTrip(session.token, id);
            await fetchState(session);
          }}
          onCheckDeadline={async (id) => {
            await apiClient.checkTripDeadline(session.token, id);
            await fetchState(session);
          }}
          onResolveAlert={async (id, note) => {
            await apiClient.resolveNotification(session.token, id, note);
            await fetchState(session);
          }}
          onLogout={handleLogout}
        />
      ) : (
        <StudentDashboard
          session={session}
          state={state}
          darkMode={darkMode}
          audioUnlocked={audioUnlocked}
          muted={muted}
          volume={volume}
          browserPushStatus={browserPushStatus}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onUnlockAudio={handleUnlockAudio}
          onToggleMute={() => setMuted((m) => !m)}
          onVolumeChange={setVolume}
          onEnableBrowserPush={handleEnableBrowserPush}
          onMarkRead={async (id) => {
            await apiClient.markNotificationRead(session.token, id);
            await fetchState(session);
          }}
          onDismissNotification={async (id) => {
            await apiClient.dismissNotification(session.token, id);
            await fetchState(session);
          }}
          onLogout={handleLogout}
        />
      )}
    </ErrorBoundary>
  );
}
