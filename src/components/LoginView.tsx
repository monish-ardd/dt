import React, { useState } from 'react';
import { Bus, KeyRound, Lock, Moon, Sun, Volume2 } from 'lucide-react';
import type { AuthSession } from '../types';
import { apiClient } from '../lib/api';
import { signInWithGooglePopup } from '../lib/firebase';
import { alertAudio } from '../utils/alertAudio';

interface LoginViewProps {
  darkMode: boolean;
  sessionNotice?: string | null;
  onToggleDarkMode: () => void;
  onOpenAdminPortal: () => void;
  onAuthenticated: (session: AuthSession, audioUnlockedNow: boolean) => void;
}

export function LoginView({
  darkMode,
  sessionNotice,
  onToggleDarkMode,
  onOpenAdminPortal,
  onAuthenticated,
}: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enableSoundOnLogin, setEnableSoundOnLogin] = useState(true);

  const isDevHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.includes('run.app'));

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setLoading(true);
    try {
      let audioReady = false;
      if (enableSoundOnLogin) {
        const res = await alertAudio.unlock();
        audioReady = res.unlocked;
      }
      const session = await apiClient.loginWithCredentials(username.trim(), password);
      onAuthenticated(session, audioReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFillDev = async (devUser: string, devPass: string) => {
    setUsername(devUser);
    setPassword(devPass);
    setError(null);
    setLoading(true);
    try {
      let audioReady = false;
      if (enableSoundOnLogin) {
        const res = await alertAudio.unlock();
        audioReady = res.unlocked;
      }
      const session = await apiClient.loginWithCredentials(devUser, devPass);
      onAuthenticated(session, audioReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      let audioReady = false;
      if (enableSoundOnLogin) {
        const res = await alertAudio.unlock();
        audioReady = res.unlocked;
      }
      const cred = await signInWithGooglePopup();
      const idToken = await cred.user.getIdToken();
      const session = await apiClient.exchangeFirebaseToken(idToken);
      onAuthenticated(session, audioReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Bus className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="text-lg font-bold tracking-tight font-display">TransitGuard</span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600 dark:text-slate-300">
            <span className="whitespace-nowrap">ESP32 RC522 RFID Verification</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">NEO-6M GPS Telemetry</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Real-Time Safety Alerts</span>
          </nav>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenAdminPortal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Admin Portal
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 grid lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Smart School Bus Tracking &amp; Student Safety System
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight font-display text-balance">
              Hardware-verified boarding and live fleet safety monitoring.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Built for school transport administrators, bus drivers, and students. Every boarding confirmation requires a genuine 13.56 MHz RFID scan validated by the backend before triggering the bus buzzer or updating dashboard status.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hardware &amp; Verification Integrity
            </h2>
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li>1. Scanners report <span className="font-mono text-xs">SCANNER DISCONNECTED</span> until an ESP32 sends authenticated heartbeats.</li>
              <li>2. Students remain <span className="font-mono text-xs">NOT VERIFIED</span> or <span className="font-mono text-xs">WAITING FOR RFID SCAN</span> until a physical card UID matches.</li>
              <li>3. Bus maps display <span className="font-mono text-xs">GPS UNAVAILABLE</span> whenever NEO-6M coordinates are absent or stale.</li>
              <li>4. Website safety alerts play a 3-second synth alert separately from the physical ESP32 buzzer.</li>
            </ul>
          </div>

          {isDevHost && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Development Environment Quick Sign-In
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">Sample Dev Roster Only</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                For local academic testing. Sample students start unverified with scanners disconnected and GPS unavailable.
              </p>
              <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickFillDev('aarav101', 'student-101')}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Student (Aarav)
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickFillDev('driver.rajesh', 'driver-101')}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Driver (Rajesh)
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold font-display">Sign in to TransitGuard</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Use your assigned student or driver credentials. Administrators can access the Admin Portal from the top right corner.
            </p>
          </div>

          {(error || sessionNotice) && (
            <div role="alert" className="p-3 text-sm bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-lg">
              {error || sessionNotice}
            </div>
          )}

          <form onSubmit={handleCredentialSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-username" className="block text-sm font-medium">
                Username
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. aarav101 or driver.rajesh"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enableSoundOnLogin}
                onChange={(e) => setEnableSoundOnLogin(e.target.checked)}
                className="rounded border-slate-300"
              />
              <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Enable 3s emergency &amp; alert sound playback on sign-in</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {loading ? 'Signing in...' : 'Sign In with Credentials'}
            </button>
          </form>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="px-3 text-xs text-slate-400">or</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            Continue with Google
          </button>
        </section>
      </main>
    </div>
  );
}
