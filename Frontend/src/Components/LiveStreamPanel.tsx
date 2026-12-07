import { useEffect, useRef, useState } from 'react';
import { Activity, Check, Gamepad2, Radio, Plus, Square, Trash2, X } from 'lucide-react';
import { sendMessageToBackend } from '../Utils/MessageUtils';
import { useAppState } from '../Context/AppStateContext';
import { useSettings, useSettingsUpdater } from '../Context/SettingsContext';

type Platform = 'YouTube' | 'Twitch' | 'Facebook' | 'Custom RTMP';
type Destination = { id: number; platform: Platform; server: string; key: string };
type CaptureSource = 'Desktop' | 'Game';
type StreamStatus = {
  running: number;
  total: number;
  health: 'Idle' | 'Healthy' | 'Connecting' | 'Degraded';
  destinations: Array<{
    name: string;
    active: boolean;
    reconnecting: boolean;
    congestionPercent: number;
    droppedFrames: number;
    connectTimeMs: number;
  }>;
};

const defaults: Record<Platform, string> = {
  YouTube: 'rtmps://a.rtmps.youtube.com/live2',
  Twitch: 'rtmp://live.twitch.tv/app',
  Facebook: 'rtmps://live-api-s.facebook.com:443/rtmp',
  'Custom RTMP': '',
};

export default function LiveStreamPanel() {
  const appState = useAppState();
  const settings = useSettings();
  const updateSettings = useSettingsUpdater();
  const { hasLoadedObs } = appState;
  const [destinations, setDestinations] = useState<Destination[]>([
    { id: 1, platform: 'YouTube', server: defaults.YouTube, key: '' },
  ]);
  const [recordLocally, setRecordLocally] = useState(false);
  const [captureSource, setCaptureSource] = useState<CaptureSource>('Desktop');
  const [qualityPreset, setQualityPreset] = useState<'Recommended' | 'High quality'>('Recommended');
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notification, setNotification] = useState('');
  const waitingForStart = useRef(false);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>({
    running: 0,
    total: 0,
    health: 'Idle',
    destinations: [],
  });

  const selectedDisplayId =
    settings.selectedDisplay?.deviceId ??
    appState.displays.find((display) => display.isPrimary)?.deviceId ??
    appState.displays[0]?.deviceId ??
    '';

  useEffect(() => {
    const handleMessage = (event: CustomEvent) => {
      if (event.detail?.method !== 'LiveStreamState') return;
      const isActive = !!event.detail.content?.active;
      const nextError = event.detail.content?.error ?? '';
      setActive(isActive);
      setError(nextError);
      if (waitingForStart.current) {
        waitingForStart.current = false;
        if (isActive) setNotification('Live session started successfully.');
      }
      setBusy(false);
    };
    const handleStatus = (event: CustomEvent) => {
      if (event.detail?.method === 'LiveStreamStatus')
        setStreamStatus(event.detail.content as StreamStatus);
    };
    window.addEventListener('websocket-message', handleMessage as EventListener);
    window.addEventListener('websocket-message', handleStatus as EventListener);
    return () => {
      window.removeEventListener('websocket-message', handleMessage as EventListener);
      window.removeEventListener('websocket-message', handleStatus as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => setNotification(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    if (!active) return;
    sendMessageToBackend('GetLiveStreamStatus');
    const timer = window.setInterval(() => sendMessageToBackend('GetLiveStreamStatus'), 3000);
    return () => window.clearInterval(timer);
  }, [active]);

  const updateDestination = (id: number, update: Partial<Destination>) => {
    setDestinations((current) =>
      current.map((destination) =>
        destination.id === id ? { ...destination, ...update } : destination,
      ),
    );
  };

  const start = () => {
    setError('');
    setNotification('');
    waitingForStart.current = true;
    setBusy(true);
    sendMessageToBackend('StartLiveStreams', {
      destinations: destinations.map(({ platform, server, key }) => ({
        name: platform,
        server: server.trim(),
        key: key.trim(),
      })),
      recordLocally,
      captureSource,
      qualityPreset,
    });
  };

  const selectDisplay = (deviceId: string) => {
    const display = appState.displays.find((item) => item.deviceId === deviceId);
    if (display) updateSettings({ selectedDisplay: display });
  };

  const healthColor =
    streamStatus.health === 'Healthy'
      ? 'bg-success text-success-content'
      : streamStatus.health === 'Degraded'
        ? 'bg-warning text-warning-content'
        : 'bg-base-300 text-base-content';
  const canStart =
    hasLoadedObs &&
    !busy &&
    destinations.every((item) => item.server.trim() && item.key.trim()) &&
    (captureSource === 'Game' || appState.displays.length > 0);

  return (
    <section
      className="mx-6 mt-6 mb-4 rounded-lg border border-base-400 bg-base-300 p-4 shadow-md"
      aria-label="Live Streaming"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`flex h-10 w-10 items-center justify-center rounded-full ${active ? 'bg-red-500/15 text-red-400' : 'bg-primary/10 text-primary'}`}
          >
            <Radio size={20} />
          </span>
          <div>
            <h2 className="text-xl font-semibold text-base-content">Live Streaming</h2>
            <p className="text-sm text-base-content/70">
              Stream to multiple platforms from one session.
            </p>
          </div>
        </div>
        {active && (
          <span className="badge badge-error gap-2">
            <span className="h-2 w-2 rounded-full bg-white" /> LIVE
          </span>
        )}
      </div>

      {notification && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-base text-success"
        >
          <span className="flex items-center gap-2">
            <Check size={16} /> {notification}
          </span>
          <button
            className="btn btn-ghost btn-xs btn-square"
            aria-label="Dismiss live stream notification"
            onClick={() => setNotification('')}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="mt-4 space-y-4">
        {destinations.map((destination, index) => (
          <div key={destination.id} className="rounded-lg border border-base-400 bg-base-200 p-3">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="form-control w-full">
                <label
                  htmlFor={`live-platform-${destination.id}`}
                  className="label text-base-content px-0 !block"
                >
                  <span className="label-text">Platform</span>
                </label>
                <select
                  id={`live-platform-${destination.id}`}
                  className="select select-bordered bg-base-200 w-full outline-none focus:border-base-400"
                  value={destination.platform}
                  disabled={active || busy}
                  onChange={(event) => {
                    const platform = event.target.value as Platform;
                    updateDestination(destination.id, { platform, server: defaults[platform] });
                  }}
                >
                  {(['YouTube', 'Twitch', 'Facebook', 'Custom RTMP'] as Platform[]).map(
                    (platform) => (
                      <option key={platform}>{platform}</option>
                    ),
                  )}
                </select>
              </div>
              <div className="form-control w-full">
                <label
                  htmlFor={`live-server-${destination.id}`}
                  className="label text-base-content px-0 !block"
                >
                  <span className="label-text">RTMP server URL</span>
                </label>
                <input
                  id={`live-server-${destination.id}`}
                  className="input input-bordered bg-base-200 w-full outline-none focus:border-base-400"
                  value={destination.server}
                  placeholder="rtmps://server/app"
                  disabled={active || busy}
                  onChange={(event) =>
                    updateDestination(destination.id, { server: event.target.value })
                  }
                />
              </div>
              <div className="form-control w-full md:col-span-2">
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor={`live-key-${destination.id}`}
                    className="font-medium text-base-content"
                  >
                    Stream key
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-square text-base-content/60"
                    aria-label={`Remove platform ${index + 1}`}
                    disabled={active || busy || destinations.length === 1}
                    onClick={() =>
                      setDestinations((current) =>
                        current.filter((item) => item.id !== destination.id),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <input
                  id={`live-key-${destination.id}`}
                  className="input input-bordered bg-base-200 w-full outline-none focus:border-base-400"
                  type="password"
                  autoComplete="new-password"
                  value={destination.key}
                  placeholder="Paste stream key"
                  disabled={active || busy}
                  onChange={(event) =>
                    updateDestination(destination.id, { key: event.target.value })
                  }
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="form-control w-full">
          <label htmlFor="live-capture-source" className="label text-base-content px-0 !block">
            <span className="label-text">Capture source</span>
          </label>
          <select
            id="live-capture-source"
            className="select select-bordered bg-base-200 w-full outline-none focus:border-base-400"
            value={captureSource}
            disabled={active || busy}
            onChange={(event) => setCaptureSource(event.target.value as CaptureSource)}
          >
            <option value="Desktop">Desktop</option>
            <option value="Game" disabled={appState.platform === 'linux'}>
              Game window{appState.platform === 'linux' ? ' (Windows only)' : ''}
            </option>
          </select>
          <div className="mt-1 px-1 text-xs opacity-70 leading-snug">
            {captureSource === 'Game'
              ? 'Focus the game before starting.'
              : 'Desktop capture uses the selected display.'}
          </div>
        </div>

        {captureSource === 'Desktop' ? (
          <div className="form-control w-full">
            <label htmlFor="live-display" className="label text-base-content px-0 !block">
              <span className="label-text">Display</span>
            </label>
            <select
              id="live-display"
              className="select select-bordered bg-base-200 w-full outline-none focus:border-base-400"
              value={selectedDisplayId}
              disabled={active || busy || appState.displays.length === 0}
              onChange={(event) => selectDisplay(event.target.value)}
            >
              {appState.displays.map((display, index) => (
                <option key={display.deviceId} value={display.deviceId}>
                  {display.deviceName || `Display ${index + 1}`}
                  {display.isPrimary ? ' (Primary)' : ''} · {display.width} × {display.height}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="form-control w-full">
            <div className="label text-base-content px-0 !block">
              <span className="label-text">Game window</span>
            </div>
            <div className="input input-bordered bg-base-200 w-full flex items-center gap-2">
              <Gamepad2 size={18} className="opacity-70" /> Focused game window
            </div>
          </div>
        )}
      </div>

      <div className="mt-4">
        <div className="label text-base-content px-0 !block">
          <span className="label-text">Stream quality</span>
        </div>
        <div
          role="group"
          aria-label="Stream quality presets"
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          <button
            type="button"
            aria-pressed={qualityPreset === 'Recommended'}
            className={`rounded-lg border bg-base-200 p-3 text-left transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${qualityPreset === 'Recommended' ? 'border-primary' : 'border-base-400 hover:bg-base-300'}`}
            disabled={active || busy}
            onClick={() => setQualityPreset('Recommended')}
          >
            <span className="block font-semibold">Recommended</span>
            <span className="mt-1 block text-xs opacity-70">Balanced quality and bandwidth</span>
          </button>
          <button
            type="button"
            aria-pressed={qualityPreset === 'High quality'}
            className={`rounded-lg border bg-base-200 p-3 text-left transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${qualityPreset === 'High quality' ? 'border-primary' : 'border-base-400 hover:bg-base-300'}`}
            disabled={active || busy}
            onClick={() => setQualityPreset('High quality')}
          >
            <span className="block font-semibold">High quality</span>
            <span className="mt-1 block text-xs opacity-70">
              Higher bitrate, more upload bandwidth
            </span>
          </button>
        </div>
        <div className="mt-1 px-1 text-xs opacity-70 leading-snug">
          Matches the capture resolution. High quality uses more upload bandwidth.
        </div>
      </div>

      <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-base-400 bg-base-200 p-3">
        <input
          type="checkbox"
          className="checkbox checkbox-primary checkbox-sm"
          checked={recordLocally}
          disabled={active || busy}
          onChange={(event) => setRecordLocally(event.target.checked)}
        />
        <div>
          <div className="font-semibold">Record locally while streaming</div>
          <div className="text-sm opacity-70">Save a local copy during the live session.</div>
        </div>
      </label>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            className="btn btn-ghost gap-2"
            disabled={active || busy || destinations.length >= 5}
            onClick={() =>
              setDestinations((current) => [
                ...current,
                { id: Date.now(), platform: 'Twitch', server: defaults.Twitch, key: '' },
              ])
            }
          >
            <Plus size={18} /> Add platform
          </button>
        </div>
        {active ? (
          <button
            type="button"
            className="btn btn-error gap-2"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              sendMessageToBackend('StopLiveStreams');
            }}
          >
            <Square size={16} /> Stop live session
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!canStart} onClick={start}>
            {busy ? <span className="loading loading-spinner loading-xs" /> : <Radio size={16} />}
            Start live session
          </button>
        )}
      </div>
      <p className="mt-3 px-1 text-xs opacity-70 leading-snug">
        Custom RTMP works with platforms that provide an RTMP or RTMPS ingest server. Each
        destination uses a separate encoder.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-error/10 px-3 py-2 text-sm text-error">
          {error}
        </p>
      )}

      {active && (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2"
        >
          <span className="flex items-center gap-2 font-medium text-success">
            <span className="h-2 w-2 animate-pulse rounded-full bg-success" />
            Live session is active
          </span>
          <span className="text-sm text-base-content/70">
            {streamStatus.running} of {streamStatus.total} destinations live · {streamStatus.health}
          </span>
        </div>
      )}

      {active && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium shadow-lg ${healthColor}`}
          aria-label={`${streamStatus.running} streams running, health ${streamStatus.health}`}
        >
          <Activity size={14} />
          <span>
            {streamStatus.running}/{streamStatus.total} streams · {streamStatus.health}
          </span>
        </div>
      )}
    </section>
  );
}
