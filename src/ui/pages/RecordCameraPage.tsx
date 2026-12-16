/**
 * "Record with camera": the phone stands in one spot and records the game by
 * itself. During the game the screen shows only the move number and the last
 * move (no board, no evaluation). Every move is saved at once.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { CameraRecorder, findStartingPosition, type RecorderStatus } from '../../input/camera/cameraRecorder';
import type { Point } from '../../input/camera/geometry';
import { savePhoto } from '../../input/camera/photoStore';
import type { SavedGame } from '../../core/game/model';
import { Icon } from '../components/Icon';
import { NavBar } from '../components/NavBar';
import { analyseDuringGame, getStore } from '../store';
import { createEngine } from '../../engine';
import { BackgroundAnalyser } from '../../core/review/background';
import type { StoredAnalysis } from '../../core/review/analysis';
import { keepScreenAwake } from '../wakeLock';

const PHOTOS_KEY = 'chess-coach.camera.savePhotos';
/** Training photos are made smaller to save space on the phone. */
const PHOTO_W = 1280;

type Phase = 'aim' | 'starting' | 'recording';

function beeper() {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const ctx = Ctx ? new Ctx() : null;
  return () => {
    if (!ctx) return;
    void ctx.resume();
    for (const [at, freq] of [[0, 880], [0.25, 660]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.22);
    }
  };
}

function statusText(s: RecorderStatus | null): string {
  switch (s?.kind) {
    case 'moving':
      return 'Hand over the board…';
    case 'thinking':
      return 'Looking…';
    case 'unsure':
      return 'Not sure what was played yet. Make sure no hand or arm hides the board.';
    case 'stuck':
      return 'That does not look like a legal move. Put the pieces as they were, or play the move again.';
    case 'bumped':
      return 'The phone or the board seems to have moved. Put it back, or keep the whole board in view.';
    default:
      return 'Watching the board.';
  }
}

/** "12. Nf3" or "12… Nf6" for the last move. */
function lastMoveText(moves: string[]): string {
  if (moves.length === 0) return 'No moves yet';
  const ply = moves.length - 1;
  const n = Math.floor(ply / 2) + 1;
  return `${n}${ply % 2 === 0 ? '.' : '…'} ${moves[ply]}`;
}

export function RecordCameraPage({ id }: { id: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<CameraRecorder | null>(null);
  const beep = useRef<(() => void) | null>(null);
  const release = useRef<(() => void) | null>(null);
  const [game, setGame] = useState<SavedGame | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<Phase>('aim');
  const [step, setStep] = useState('');
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [moves, setMoves] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState(() => localStorage.getItem(PHOTOS_KEY) !== 'off');
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const gameRef = useRef<SavedGame | null>(null);
  const saving = useRef(Promise.resolve());
  // Quiet analysis during the game, as when moves are tapped in, so the review is ready soon after
  // the game. Nothing is shown here. The engine runs in its own thread, next to the camera's.
  const analyser = useRef<BackgroundAnalyser | null>(null);

  useEffect(() => {
    void getStore()
      .then((s) => s.get(id))
      .then((g) => {
        if (!g) setError('This game was not found.');
        else {
          gameRef.current = g;
          setGame(g);
          setMoves(g.moves);
        }
      });
  }, [id]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot use the camera here. Open the app in Safari.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current;
        if (!v) return;
        v.srcObject = stream;
        v.onloadedmetadata = () => setSize({ w: v.videoWidth, h: v.videoHeight });
        await v.play().catch(() => undefined);
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        setError(
          name === 'NotAllowedError'
            ? 'Camera access was refused. In Settings, go to Apps, Safari, Camera, and choose Ask or Allow. Then reload this page.'
            : 'The camera could not be started. Close other apps that use the camera and reload this page.',
        );
      }
    }
    void start();
    return () => {
      stopped = true;
      recorder.current?.stop();
      analyser.current?.close();
      release.current?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  /** Saves the move list straight away; saves run one after another so none is lost. */
  function saveMoves(list: string[]) {
    const g = gameRef.current;
    if (!g) return;
    const next = { ...g, moves: [...list] };
    gameRef.current = next;
    setMoves(next.moves);
    saving.current = saving.current.then(async () => {
      try {
        const stored = await (await getStore()).save(gameRef.current!);
        gameRef.current = { ...stored, moves: gameRef.current!.moves };
        analyse(stored.moves);
      } catch {
        setNote('Could not save the last move. Keep the app open; it will try again with the next move.');
      }
    });
  }

  function analyse(list: string[]) {
    const g = gameRef.current;
    if (!g || list.length === 0 || !analyseDuringGame()) return;
    analyser.current ??= new BackgroundAnalyser({
      createEngine: () => createEngine(),
      load: async () => (await (await getStore()).getAnalysis(g.id)) as StoredAnalysis | undefined,
      save: async (a) => (await getStore()).saveAnalysis(g.id, a),
      onError: () => undefined, // the review screen analyses again if needed
    });
    analyser.current.update(list, false);
  }

  function savePhotoOf(frame: HTMLCanvasElement, corners: Point[], fen: string) {
    if (!photosRef.current) return;
    const k = Math.min(1, PHOTO_W / frame.width);
    const c = document.createElement('canvas');
    c.width = Math.round(frame.width * k);
    c.height = Math.round(frame.height * k);
    c.getContext('2d')!.drawImage(frame, 0, 0, c.width, c.height);
    c.toBlob(
      (image) => {
        if (!image) return;
        void savePhoto({
          image,
          width: c.width,
          height: c.height,
          corners: corners.map((p) => ({ x: p.x / frame.width, y: p.y / frame.height })),
          fen,
          note: 'camera recording',
        }).catch(() => undefined);
      },
      'image/jpeg',
      0.85,
    );
  }

  async function begin() {
    const v = video.current;
    const g = gameRef.current;
    if (!v || !size || !g) return;
    // Sound can only be switched on by a tap, so prepare it now.
    beep.current = beeper();
    setPhase('starting');
    setNote('');
    try {
      const frame = document.createElement('canvas');
      frame.width = size.w;
      frame.height = size.h;
      frame.getContext('2d')!.drawImage(v, 0, 0, size.w, size.h);
      const found = await findStartingPosition(frame, (text) => setStep(`${text} The first time, the camera models are loaded, which can take a little while.`));
      if (!found?.corners) {
        setPhase('aim');
        setNote(
          found?.tooSmall
            ? 'The board is too small or too flat in the picture to read the far squares. Move the phone closer, or a bit higher, so the board fills more of the picture.'
            : found && found.matched > 0
            ? `I can't see the starting position clearly (${found.matched} of 64 squares look right). Check that the whole board is in view and well lit, and that all pieces are on their starting squares.`
            : "I can't find the board. Check that the whole board is in view and well lit.",
        );
        return;
      }
      release.current = await keepScreenAwake();
      const r = new CameraRecorder(v, found.corners, g.moves, {
        onMoves: (list, event) => {
          saveMoves(list);
          if (event.type === 'takeback') setNote(`Take-back seen: ${event.count === 1 ? 'one move' : `${event.count} moves`} removed.`);
          else if (event.type === 'corrected') setNote(`Corrected: ${event.removed.join(' ')} was really ${event.added.join(' ')}.`);
          else setNote('');
        },
        onStatus: setStatus,
        onBeep: () => beep.current?.(),
        onPhoto: savePhotoOf,
      });
      recorder.current = r;
      r.start();
      setPhase('recording');
    } catch {
      setPhase('aim');
      setNote('Something went wrong while starting. Check your internet connection the first time (the camera models are downloaded once), then try again.');
    }
  }

  function undoLast() {
    const r = recorder.current;
    if (!r || r.tracker.moves.length === 0) return;
    r.undo();
    saveMoves(r.tracker.moves);
    setNote('Last move removed. Put the pieces back to match, or the camera will see the move again.');
  }

  async function finish() {
    recorder.current?.stop();
    await saving.current;
    // The game screen carries on with the analysis.
    analyser.current?.close();
    release.current?.();
    window.location.hash = `#/game/${id}`;
  }

  function togglePhotos() {
    const next = !photos;
    setPhotos(next);
    localStorage.setItem(PHOTOS_KEY, next ? 'on' : 'off');
  }

  const aspect = size ? `${size.w} / ${size.h}` : '4 / 3';
  const nextMove = Math.floor(moves.length / 2) + 1;

  return (
    <div class="screen with-cta">
      <NavBar
        left={
          <a class="icon-btn" href={phase === 'recording' ? undefined : `#/game/${id}`} onClick={phase === 'recording' ? () => void finish() : undefined} aria-label="Close">
            <Icon name="close" size={22} />
          </a>
        }
        title="Record with camera"
        subtitle={game ? `${game.white} – ${game.black}` : undefined}
      />
      <div class="pad">
        {error && <p class="notice warn">{error}</p>}
        {/* The camera keeps running during recording, but is hidden: the screen shows only the status. */}
        <div class={`cam-frame${phase === 'recording' ? ' rec-hidden' : ''}`} style={{ aspectRatio: aspect }}>
          <video ref={video} playsInline muted autoPlay />
        </div>
        {phase === 'aim' && (
          <>
            <p class="muted">
              Put the phone where it will stay for the whole game (above the board or at the side), with the whole board in view. Set up the
              starting position, then tap Start. From then on, just play: moves are recorded by themselves.
            </p>
            <label class="rec-switch">
              <input type="checkbox" checked={photos} onChange={togglePhotos} />
              <span>Save photos of this game on this phone to improve the recogniser</span>
            </label>
          </>
        )}
        {phase === 'starting' && <p class="notice">{step}</p>}
        {phase === 'recording' && (
          <div class="rec-status">
            <div class="rec-title serif">Recording · move {nextMove}</div>
            <div class="rec-last serif">{lastMoveText(moves)}</div>
            <p class={`notice${status?.kind === 'stuck' || status?.kind === 'bumped' ? ' warn' : ''}`}>{statusText(status)}</p>
          </div>
        )}
        {note && <p class="notice">{note}</p>}
      </div>
      <div class="sticky-cta no-tabs">
        {phase === 'recording' ? (
          <div class="cam-actions">
            <button class="btn" onClick={undoLast} disabled={moves.length === 0}>
              Undo last move
            </button>
            <button class="btn primary" onClick={() => void finish()}>
              Stop
            </button>
          </div>
        ) : (
          <button class="btn primary large" onClick={() => void begin()} disabled={!size || !game || phase === 'starting'}>
            {phase === 'starting' ? 'Starting…' : 'Start'}
          </button>
        )}
      </div>
    </div>
  );
}
