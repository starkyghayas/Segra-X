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
      className="mx-6 mt-6 mb-4 rounded-xl border border-base-300 bg-base-200 p-5 shadow-sm"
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
            <h2 className="text-lg font-semibold text-base-content">Live Streaming</h2>
            <p className="text-sm text-base-content/65">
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
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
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

      <div className="mt-4 space-y-3">
        {destinations.map((destination) => (
          <div
            key={destination.id}
            className="grid grid-cols-1 items-end gap-3 rounded-lg bg-base-300/60 p-3 md:grid-cols-[150px_minmax(180px,1fr)_minmax(180px,1fr)_40px]"
          >
            <label className="form-control">
              <span className="label-text mb-1 text-xs">Platform</span>
              <select
                className="select select-bordered select-sm w-full"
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
            </label>
            <label className="form-control">
              <span className="label-text mb-1 text-xs">RTMP server URL</span>
              <input
                className="input input-bordered input-sm w-full"
                value={destination.server}
                placeholder="rtmps://server/app"
                disabled={active || busy}
                onChange={(event) =>
                  updateDestination(destination.id, { server: event.target.value })
                }
              />
            </label>
            <label className="form-control">
              <span className="label-text mb-1 text-xs">Stream key</span>
              <input
                className="input input-bordered input-sm w-full"
                type="password"
                autoComplete="new-password"
                value={destination.key}
                placeholder="Paste stream key"
                disabled={active || busy}
                onChange={(event) => updateDestination(destination.id, { key: event.target.value })}
              />
            </label>
            <button
              className="btn btn-ghost btn-sm btn-square text-base-content/60"
              aria-label="Remove destination"
              disabled={active || busy || destinations.length === 1}
              onClick={() =>
                setDestinations((current) => current.filter((item) => item.id !== destination.id))
              }
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg bg-base-300/60 p-3 md:grid-cols-2">
        <label className="form-control">
          <span className="label-text mb-1 text-xs">Capture source</span>
          <select
            className="select select-bordered select-sm w-full"
            value={captureSource}
            disabled={active || busy}
            onChange={(event) => setCaptureSource(event.target.value as CaptureSource)}
          >
            <option value="Desktop">Desktop</option>
            <option value="Game" disabled={appState.platform === 'linux'}>
              Game window{appState.platform === 'linux' ? ' (Windows only)' : ''}
            </option>
          </select>
          <span className="label-text-alt mt-1 text-base-content/55">
            {captureSource === 'Game'
              ? 'Focus the game before starting.'
              : 'Desktop capture uses the selected display.'}
          </span>
        </label>

        {captureSource === 'Desktop' ? (
          <label className="form-control">
            <span className="label-text mb-1 text-xs">Display</span>
            <select
              className="select select-bordered select-sm w-full"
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
          </label>
        ) : (
          <div className="flex items-center gap-2 rounded-md border border-base-300 px-3 text-sm text-base-content/70">
            <Gamepad2 size={17} /> Focused game window
          </div>
        )}

        <label className="form-control">
          <span className="label-text mb-1 text-xs">Stream quality</span>
          <select
            className="select select-bordered select-sm w-full"
            value={qualityPreset}
            disabled={active || busy}
            onChange={(event) =>
              setQualityPreset(event.target.value as 'Recommended' | 'High quality')
            }
          >
            <option>Recommended</option>
            <option>High quality</option>
          </select>
          <span className="label-text-alt mt-1 text-base-content/55">
            Matches the capture resolution. High quality uses more upload bandwidth.
          </span>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <button
            className="btn btn-ghost btn-sm gap-2"
            disabled={active || busy || destinations.length >= 5}
            onClick={() =>
              setDestinations((current) => [
                ...current,
                { id: Date.now(), platform: 'Twitch', server: defaults.Twitch, key: '' },
              ])
            }
          >
            <Plus size={16} /> Add platform
          </button>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="toggle toggle-sm toggle-primary"
              checked={recordLocally}
              disabled={active || busy}
              onChange={(event) => setRecordLocally(event.target.checked)}
            />
            Record locally while streaming
          </label>
        </div>
        {active ? (
          <button
            className="btn btn-error btn-sm gap-2"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              sendMessageToBackend('StopLiveStreams');
            }}
          >
            <Square size={15} /> Stop live session
          </button>
        ) : (
          <button className="btn btn-primary btn-sm" disabled={!canStart} onClick={start}>
            {busy ? <span className="loading loading-spinner loading-xs" /> : <Radio size={16} />}
            Start live session
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-base-content/55">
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
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm"
        >
          <span className="flex items-center gap-2 font-medium text-success">
            <span className="h-2 w-2 animate-pulse rounded-full bg-success" />
            Live session is active
          </span>
          <span className="text-base-content/70">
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
