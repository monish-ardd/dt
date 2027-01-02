import React, { useState } from 'react';
import { ArrowLeft, Bus, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun, Volume2 } from 'lucide-react';
import type { AuthSession } from '../types';
import { apiClient } from '../lib/api';
import { signInWithGooglePopup } from '../lib/firebase';
import { alertAudio } from '../utils/alertAudio';

interface AdminPortalLoginProps {
  darkMode: boolean;
  sessionNotice?: string | null;
  onToggleDarkMode: () => void;
  onBackToMain: () => void;
  onAuthenticated: (session: AuthSession, audioUnlockedNow: boolean) => void;
}

export function AdminPortalLogin({
  darkMode,
  sessionNotice,
  onToggleDarkMode,
  onBackToMain,
  onAuthenticated,
}: AdminPortalLoginProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enableSoundOnLogin, setEnableSoundOnLogin] = useState(true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!password) {
      setError('Please enter the administrator password.');
      return;
    }

    setLoading(true);
    try {
      let audioReady = false;
      if (enableSoundOnLogin) {
        const res = await alertAudio.unlock();
        audioReady = res.unlocked;
      }
      const session = await apiClient.loginAdminPortal(password);
      onAuthenticated(session, audioReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin sign-in failed.');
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
      if (session.role !== 'admin') {
        setError('This Google account is not authorized as an Administrator.');
        return;
      }
      onAuthenticated(session, audioReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Admin sign-in failed.');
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

          <div className="hidden md:flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400">
            <span>Administrator Portal</span>
          </div>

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
              onClick={onBackToMain}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Main Login
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <section className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Restricted Transport Control</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight font-display">Admin Portal</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Enter the administrator password to access fleet management, RFID scanner controls, and safety alerts.
            </p>
          </div>

          {(error || sessionNotice) && (
            <div
              role="alert"
              className="p-3 text-sm bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-lg"
            >
              {error || sessionNotice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-portal-password" className="block text-sm font-medium">
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="admin-portal-password"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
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
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              {loading ? 'Verifying Password...' : 'Sign In to Admin Portal'}
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="px-3 text-xs text-slate-400">or cloud sync</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Sign in with Google (Multi-Device Sync)
          </button>
        </section>
      </main>
    </div>
  );
}
