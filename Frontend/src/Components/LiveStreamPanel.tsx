import { useEffect, useState } from 'react';
import { Radio, Plus, Trash2, Square } from 'lucide-react';
import { sendMessageToBackend } from '../Utils/MessageUtils';
import { useAppState } from '../Context/AppStateContext';

type Platform = 'YouTube' | 'Twitch' | 'Facebook' | 'Custom RTMP';
type Destination = { id: number; platform: Platform; server: string; key: string };

const defaults: Record<Platform, string> = {
  YouTube: 'rtmps://a.rtmps.youtube.com/live2',
  Twitch: 'rtmp://live.twitch.tv/app',
  Facebook: 'rtmps://live-api-s.facebook.com:443/rtmp',
  'Custom RTMP': '',
};

export default function LiveStreamPanel() {
  const { hasLoadedObs } = useAppState();
  const [destinations, setDestinations] = useState<Destination[]>([
    { id: 1, platform: 'YouTube', server: defaults.YouTube, key: '' },
  ]);
  const [recordLocally, setRecordLocally] = useState(false);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleMessage = (event: CustomEvent) => {
      if (event.detail?.method !== 'LiveStreamState') return;
      setActive(!!event.detail.content?.active);
      setError(event.detail.content?.error ?? '');
      setBusy(false);
    };
    window.addEventListener('websocket-message', handleMessage as EventListener);
    return () => window.removeEventListener('websocket-message', handleMessage as EventListener);
  }, []);

  const updateDestination = (id: number, update: Partial<Destination>) => {
    setDestinations((current) =>
      current.map((destination) =>
        destination.id === id ? { ...destination, ...update } : destination,
      ),
    );
  };

  const start = () => {
    setError('');
    setBusy(true);
    sendMessageToBackend('StartLiveStreams', {
      destinations: destinations.map(({ platform, server, key }) => ({
        name: platform,
        server: server.trim(),
        key: key.trim(),
      })),
      recordLocally,
    });
  };

  return (
    <section
      className="mx-6 mt-6 mb-4 rounded-xl border border-base-300 bg-base-200 p-5 shadow-sm"
      aria-label="Live stream session"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`flex h-10 w-10 items-center justify-center rounded-full ${active ? 'bg-red-500/15 text-red-400' : 'bg-primary/10 text-primary'}`}
          >
            <Radio size={20} />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-base-content">Live stream session</h2>
            <p className="text-sm text-base-content/65">
              Ek session se multiple RTMP platforms par stream karein.
            </p>
          </div>
        </div>
        {active && (
          <span className="badge badge-error gap-2">
            <span className="h-2 w-2 rounded-full bg-white" /> LIVE
          </span>
        )}
      </div>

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
            <Plus size={16} /> Platform add karein
          </button>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="toggle toggle-sm toggle-primary"
              checked={recordLocally}
              disabled={active || busy}
              onChange={(event) => setRecordLocally(event.target.checked)}
            />
            Stream ke saath recording bhi karein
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
            <Square size={15} /> Live stream band karein
          </button>
        ) : (
          <button
            className="btn btn-primary btn-sm"
            disabled={!hasLoadedObs || busy}
            onClick={start}
          >
            {busy ? <span className="loading loading-spinner loading-xs" /> : <Radio size={16} />}
            Live session shuru karein
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-base-content/55">
        Custom RTMP se un platforms par bhi connect karein jo RTMP/RTMPS ingest dete hain. Har
        destination apna encoder chalata hai.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-error/10 px-3 py-2 text-sm text-error">
          {error}
        </p>
      )}
    </section>
  );
}
