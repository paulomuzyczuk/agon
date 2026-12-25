import { getBleTransport } from '@/lib/ble';
import { isStale, sensorContactLabel, type HeartRateState } from './heartRate';

// The heart-rate strap's cards for app/record, one per connection state —
// split out of page.tsx (file-size budget, MZY-515). Presentational only: the
// state machine is ./heartRateLink.ts, the page holds the state.

interface Props {
  heartRate: HeartRateState;
  nowTick: number;
  onPair: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  onTryAgain: () => void;
}

type Kind<K extends HeartRateState['kind']> = Extract<
  HeartRateState,
  { kind: K }
>;

export function HeartRatePanel({
  heartRate,
  nowTick,
  onPair,
  onDisconnect,
  onReconnect,
  onTryAgain,
}: Props) {
  switch (heartRate.kind) {
    case 'unsupported':
      return <Unsupported />;
    case 'idle':
      return <Idle onPair={onPair} />;
    case 'requesting':
      return <Requesting />;
    case 'connecting':
      return <Connecting heartRate={heartRate} />;
    case 'connected':
      return (
        <Connected
          heartRate={heartRate}
          nowTick={nowTick}
          onDisconnect={onDisconnect}
        />
      );
    case 'disconnected':
      return (
        <Disconnected
          heartRate={heartRate}
          nowTick={nowTick}
          onReconnect={onReconnect}
          onPair={onPair}
        />
      );
    case 'error':
      return <ErrorCard heartRate={heartRate} onTryAgain={onTryAgain} />;
  }
}

const Unsupported = () => (
  <p className="muted" style={{ marginTop: '1rem' }}>
    Web Bluetooth isn’t supported in this browser. Try Chrome or Edge on
    Android, Windows, macOS, or Linux — it’s never available on iOS (Apple
    blocks it for every browser engine there).
  </p>
);

const Idle = ({ onPair: handlePair }: { onPair: () => void }) => (
  <div className="card" style={{ marginTop: '1rem' }}>
    <p className="muted small">
      Tap Connect, then pick your heart-rate strap from the device list.
    </p>
    <div className="hr-actions">
      <button className="nt-btn" onClick={handlePair}>
        Connect HR strap
      </button>
    </div>
  </div>
);

const Requesting = () => (
  <p className="muted" style={{ marginTop: '1rem' }}>
    Waiting for a device to be selected…
  </p>
);

const Connecting = ({ heartRate }: { heartRate: Kind<'connecting'> }) => (
  <p className="muted" style={{ marginTop: '1rem' }}>
    Connecting to {heartRate.deviceName}…
  </p>
);

const Connected = ({
  heartRate,
  nowTick,
  onDisconnect: handleDisconnect,
}: {
  heartRate: Kind<'connected'>;
  nowTick: number;
  onDisconnect: () => void;
}) => (
  <div className="card" style={{ marginTop: '1rem' }}>
    <p
      className={`hr-status${isStale(heartRate, nowTick) ? ' hr-status-stale' : ''}`}
    >
      {heartRate.deviceName} ·{' '}
      {heartRate.lastUpdatedAt == null
        ? 'waiting for first reading…'
        : isStale(heartRate, nowTick)
          ? `no update in ${Math.round((nowTick - heartRate.lastUpdatedAt) / 1000)}s — check contact`
          : `updated ${Math.round((nowTick - heartRate.lastUpdatedAt) / 1000)}s ago`}
    </p>
    <p className="hr-status">{sensorContactLabel(heartRate.sensorContact)}</p>
    <div className="hr-actions">
      <button className="nt-btn-ghost" onClick={handleDisconnect}>
        Disconnect HR strap
      </button>
    </div>
  </div>
);

const Disconnected = ({
  heartRate,
  nowTick,
  onReconnect: handleReconnect,
  onPair: handlePair,
}: {
  heartRate: Kind<'disconnected'>;
  nowTick: number;
  onReconnect: () => void;
  onPair: () => void;
}) => (
  <div className="card" style={{ marginTop: '1rem' }}>
    <p className="muted">
      Disconnected from {heartRate.deviceName}.
      {heartRate.lastBpm != null && (
        <>
          {' '}
          Last reading {heartRate.lastBpm} bpm
          {heartRate.lastUpdatedAt != null &&
            ` (${Math.round((nowTick - heartRate.lastUpdatedAt) / 1000)}s ago)`}
          .
        </>
      )}
    </p>
    <div className="hr-actions">
      <button className="nt-btn" onClick={handleReconnect}>
        Reconnect
      </button>
      <button className="nt-btn-ghost" onClick={handlePair}>
        Pair a different strap
      </button>
    </div>
  </div>
);

const ErrorCard = ({
  heartRate,
  onTryAgain: handleTryAgain,
}: {
  heartRate: Kind<'error'>;
  onTryAgain: () => void;
}) => (
  <div className="card" style={{ marginTop: '1rem' }}>
    <p className="hr-error">{heartRate.message}</p>
    <div className="hr-actions">
      <button className="nt-btn" onClick={handleTryAgain}>
        Try again
      </button>
      {heartRate.permissionDenied && getBleTransport().openSettings && (
        <button
          className="nt-btn-ghost"
          onClick={() => getBleTransport().openSettings?.()}
        >
          Open settings
        </button>
      )}
    </div>
  </div>
);
