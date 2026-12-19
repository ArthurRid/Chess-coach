import { useState } from 'preact/hooks';
import { endpoint, randomId, resumeKey, useRoom } from '../../online/useRoom';
import { waiting, type Match } from '../../online/match';
import { myName } from '../store';
import { prepareSounds } from '../boardSounds';
import { Icon } from '../components/Icon';
import { NavBar } from '../components/NavBar';
import { LiveBoard } from './LiveBoard';
import './friend.css';

const presets = [
  ['Bullet', 60, 0],
  ['Bullet', 60, 1],
  ['Bullet', 120, 1],
  ['Blitz', 180, 0],
  ['Blitz', 180, 2],
  ['Blitz', 300, 0],
  ['Rapid', 600, 0],
  ['Rapid', 900, 10],
  ['Rapid', 1800, 0],
] as const;
const summary = (s: Match) =>
  s.base ? s.base / 60 + ' min' + (s.increment ? ' + ' + s.increment + ' sec' : '') : 'Unlimited';
function Header({ title = 'Play a friend', back = '#/new' }) {
  return (
    <NavBar
      title={title}
      left={
        <a class="icon-btn brass" href={back} aria-label="Back">
          <Icon name="back" />
        </a>
      }
    />
  );
}
function Name({ name, set }: { name: string; set: (v: string) => void }) {
  return (
    <label>
      Your name
      <input
        required
        maxLength={24}
        placeholder="Display name"
        value={name}
        onInput={(e) => set(e.currentTarget.value)}
      />
    </label>
  );
}
const valid = (s: string) => !!s.trim() && !/["\\]/.test(s);
function Setup() {
  const [name, set] = useState(myName() === 'Me' ? '' : myName());
  const [pick, choose] = useState(6);
  const [minutes, setMin] = useState(10),
    [seconds, setSec] = useState(5);
  const [side, colour] = useState('random');
  const last = localStorage.getItem(resumeKey);
  function create() {
    prepareSounds();
    const id = randomId();
    const base = pick === 10 ? minutes * 60 : (presets[pick]?.[1] ?? 0);
    const increment = pick === 10 ? seconds : (presets[pick]?.[2] ?? 0);
    sessionStorage.setItem('create.' + id, JSON.stringify({ name: name.trim(), side, base, increment }));
    location.hash = '/friend/' + id;
  }
  return (
    <>
      <Header />
      <div class="duel-form">
        {last && (
          <a class="btn tinted large" href={'#/friend/' + last}>
            Return to last room
          </a>
        )}
        <Name name={name} set={set} />
        <div>
          <b>Time control</b>
          {['Bullet', 'Blitz', 'Rapid'].map((group) => (
            <div class="duel-line" key={group}>
              <small>{group}</small>
              {presets.map(
                ([kind, base, inc], j) =>
                  kind === group && (
                    <button key={j} class="btn" aria-pressed={pick === j} onClick={() => choose(j)}>
                      {base / 60}
                      {inc ? ' + ' + inc : ' min'}
                    </button>
                  ),
              )}
            </div>
          ))}
          <div class="duel-actions">
            {['Unlimited', 'Custom'].map((v, i) => (
              <button class="btn" key={v} aria-pressed={pick === i + 9} onClick={() => choose(i + 9)}>
                {v}
              </button>
            ))}
          </div>
          {pick === 10 && (
            <div class="duel-actions">
              <label>
                Minutes
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={minutes}
                  onInput={(e) => setMin(e.currentTarget.valueAsNumber)}
                />
              </label>
              <label>
                Increment (sec)
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={seconds}
                  onInput={(e) => setSec(e.currentTarget.valueAsNumber)}
                />
              </label>
            </div>
          )}
        </div>
        <div>
          <b>Play as</b>
          <div class="duel-actions">
            {['white', 'random', 'black'].map((s, i) => (
              <button class="btn" key={s} onClick={() => colour(s)} aria-pressed={side === s}>
                {['White', 'Random', 'Black'][i]}
              </button>
            ))}
          </div>
        </div>
        <button
          class="btn primary large"
          onClick={create}
          disabled={
            !endpoint ||
            !valid(name) ||
            (pick === 10 &&
              (!Number.isInteger(minutes) ||
                minutes < 1 ||
                minutes > 180 ||
                !Number.isInteger(seconds) ||
                seconds < 0 ||
                seconds > 60))
          }
        >
          <Icon name="share" /> Create invite link
        </button>
        <small>
          {endpoint
            ? 'Anyone with the link can take the open seat. Names and moves are shared with the room server.'
            : 'Online play needs a configured room server.'}
        </small>
      </div>
    </>
  );
}
function Room({ id }: { id: string }) {
  const room = useRoom(id);
  const { state, preview, closed, online, send, pending } = room;
  const [name, set] = useState(myName() === 'Me' ? '' : myName());
  const [copied, copy] = useState(false);
  const url = location.href;
  const s = state?.game ?? preview;
  if (closed || !s)
    return (
      <>
        <Header back="#/friend" />
        <div class="duel-form">
          <h2>{closed || 'Connecting…'}</h2>
          <a href="#/friend">Back to challenges</a>
        </div>
      </>
    );
  if (state && !waiting(s)) return <LiveBoard id={id} room={room} />;
  async function share(native: boolean) {
    try {
      if (native && navigator.share) {
        await navigator.share({ title: 'Play me on Chess Coach', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      copy(true);
      setTimeout(() => copy(false), 2400);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') window.prompt('Copy this invitation', url);
    }
  }
  const host = s.names.white || s.names.black;
  return (
    <>
      <Header back="#/friend" />
      <div class="duel-form duel-invite">
        <div class="duel-emblem">
          <Icon name="friends" size={40} />
        </div>
        <div>
          <small>PRIVATE MATCH</small>
          <h1>{preview ? host + ' invited you' : 'Waiting for a friend'}</h1>
          <p>
            {summary(s)} · You play {preview ? (s.names.white ? 'Black' : 'White') : s.names.white ? 'White' : 'Black'}
          </p>
        </div>
        {!online && <p role="status">Reconnecting…</p>}
        {preview ? (
          <>
            <Name name={name} set={set} />
            <button
              class="btn primary large"
              disabled={!valid(name) || !online || pending}
              onClick={() => {
                prepareSounds();
                send('join', { name: name.trim() });
              }}
            >
              Join game
            </button>
            <small>The clock starts when you join. Your name and moves are shared with the room server.</small>
          </>
        ) : (
          <>
            <div class="duel-seats">
              <strong>{host}</strong>
              <small>vs</small>
              <span>Open seat</span>
            </div>
            <div>
              <button class="btn primary large" onClick={() => share(true)}>
                <Icon name="share" />{' '}
                {navigator.canShare?.({ url }) ? 'Share invitation' : copied ? 'Link copied' : 'Copy invite link'}
              </button>
              {navigator.canShare?.({ url }) && (
                <button class="text-btn" onClick={() => share(false)}>
                  {copied ? 'Link copied' : 'Copy link'}
                </button>
              )}
            </div>
            <small>
              Invite expires in 15 minutes from creation.
              <br />
              The game starts when your friend joins.
            </small>
            <button class="text-btn" disabled={!online || pending} onClick={() => send('cancel')}>
              Cancel invitation
            </button>
          </>
        )}
      </div>
    </>
  );
}
export function FriendPage({ id }: { id?: string }) {
  return <div class="screen duel">{id ? <Room id={id} /> : <Setup />}</div>;
}
