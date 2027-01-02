import { BellRing, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { alertAudio } from '../utils/alertAudio';

interface SoundControlBarProps {
  audioUnlocked: boolean;
  muted: boolean;
  volume: number;
  browserPushStatus: string;
  onUnlockAudio: () => Promise<void>;
  onToggleMute: () => void;
  onVolumeChange: (vol: number) => void;
  onEnableBrowserPush: () => Promise<void>;
}

export function SoundControlBar({
  audioUnlocked,
  muted,
  volume,
  browserPushStatus,
  onUnlockAudio,
  onToggleMute,
  onVolumeChange,
  onEnableBrowserPush,
}: SoundControlBarProps) {
  const [testStatus, setTestStatus] = useState<string | null>(null);

  const handleTestSound = async () => {
    setTestStatus(null);
    if (!audioUnlocked) {
      await onUnlockAudio();
    }
    const res = await alertAudio.playAlert({
      notificationId: `test_${Date.now()}`,
      priority: 'high',
      volume,
      muted: false,
      forceReplay: true,
    });
    if (res.played) {
      setTestStatus(`Playing ${(res.durationMs / 1000).toFixed(1)}s alert sound`);
      window.setTimeout(() => setTestStatus(null), res.durationMs + 400);
    } else {
      setTestStatus(res.reason || 'Audio playback blocked by browser.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {!audioUnlocked ? (
          <button
            type="button"
            onClick={onUnlockAudio}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            ENABLE ALERT SOUND
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Volume2 className="w-4 h-4" />
            Alert Audio Active (3s Alert Ready)
          </span>
        )}

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute alert sound' : 'Mute alert sound'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-600" /> : <Volume2 className="w-3.5 h-3.5" />}
          {muted ? 'Unmute' : 'Mute'}
        </button>

        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="whitespace-nowrap">Volume</span>
          <input
            type="range"
            min={10}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            className="w-24 accent-slate-900 dark:accent-slate-100 cursor-pointer"
            aria-label="Alert sound volume"
          />
          <span className="font-mono tabular-nums w-9 text-right">{Math.round(volume * 100)}%</span>
        </label>

        <button
          type="button"
          onClick={handleTestSound}
          className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Test 3s Alert Sound
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
        {testStatus && <span className="text-slate-700 dark:text-slate-200 font-medium">{testStatus}</span>}
        <button
          type="button"
          onClick={onEnableBrowserPush}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BellRing className="w-3.5 h-3.5" />
          Browser Push: {browserPushStatus}
        </button>
      </div>
    </div>
  );
}
