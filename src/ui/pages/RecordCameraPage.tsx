import { Recording } from '../../storage/recording';
import { SaveConflict, readReview } from '../../storage/types';
import { exportMoves } from '../components/Recovery';
/**
 * "Record with camera": the phone stands in one spot and records the game by
 * itself. During the game the screen shows only the move number and the last
 * move (no board, no evaluation). Every move is saved at once.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { CameraRecorder, locateBoard, patternOn, polishCorners, START_NEEDED, startFrom, type RecorderStatus } from '../../input/camera/cameraRecorder';
import { boardCorners, boardToImage, gridLines, project, type Point } from '../../input/camera/geometry';
import { advice, checkGeometry, MIN_ANGLE, MIN_PATTERN, type SetupCheck } from '../../input/camera/gridCheck';
import { colours } from '../../input/camera/moveTracker';
import { Chess } from 'chess.js';
import { savePhoto } from '../../input/camera/photoStore';
import type { SavedGame } from '../../core/game/model';
import { Icon } from '../components/Icon';
import { analyseDuringGame, getStore } from '../store';
import { createEngine } from '../../engine';
import { BackgroundAnalyser } from '../../core/review/background';
import { keepScreenAwake } from '../wakeLock';

const PHOTOS_KEY = 'chess-coach.camera.savePhotos';
/** Training photos are made smaller to save space on the phone. */
const PHOTO_W = 1280;

type Phase = 'aim' | 'starting' | 'check' | 'recording';

/**
 * The still picture the person sets the grid on before the game starts. The
 * person taps the four corners; the app never starts from a grid it guessed.
 */
/**
 * How the app's grid guess compared with the grid that passed the check, for the training note:
 * "auto ok" (within a quarter square), "auto fixed" (you moved it), or "tapped" (no guess).
 */
function gridNote(guess: Point[] | undefined, final: Point[], frame: HTMLCanvasElement): string {
  if (!guess) return 'tapped';
  const side = Math.hypot(final[0].x - final[2].x, final[0].y - final[2].y) / (8 * Math.SQRT2);
  const off = Math.max(...final.map((p) => Math.min(...guess.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
  return `${off <= side / 4 ? 'auto ok' : 'auto fixed'} (off ${(off / side).toFixed(2)} sq, ${frame.width}x${frame.height})`;
}

interface GridCheck {
  frame: HTMLCanvasElement;
  url: string;
  /** Points tapped so far (fewer than 4), or the 4 corners a1, h1, h8, a8 up to a turn. */
  corners: Point[];
  moved: boolean;
  /** Result of the last "Check setup". */
  result?: SetupCheck;
  /** Pieces seen right at the start (out of 64), and the squares that looked wrong. */
  matched?: number;
  wrong?: number[];
  /** The app's own guess at the grid (shown first; your fixes to it are saved to train it). */
  guess?: Point[];
  /** Still looking for the board. */
  finding?: boolean;
  /** You chose Redo and tapped the corners yourself. */
  tapped?: boolean;
}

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
  const writer = useRef<Recording | null>(null);
  const [stopping, setStopping] = useState(false);
  const [paused, setPaused] = useState(false);
  const [saveError, setSaveError] = useState('');
  // Quiet analysis during the game, as when moves are tapped in, so the review is ready soon after
  // the game. Nothing is shown here. The engine runs in its own thread, next to the camera's.
  const analyser = useRef<BackgroundAnalyser | null>(null);
  const closed = useRef(false);

  useEffect(() => {
    void getStore()
      .then((s) => s.get(id))
      .then((g) => {
        if (!g) setError('This game was not found.');
        else {
          if (g.finished || g.moves.length || g.deletedAt !== undefined) {
            window.location.replace('#/game/' + g.id);
            return;
          }
          writer.current = new Recording(g, async next => (await getStore()).save(next));
          gameRef.current = g;
          setGame(g);
          setMoves(g.moves);
        }
      });
  }, [id]);

  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [corners, setCorners] = useState<Point[] | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());

  async function openCamera(mode: 'environment' | 'user'): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot use the camera here. Open the app in Safari.');
      return false;
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      });
      stream.current = s;
      const v = video.current;
      if (!v) { s.getTracks().forEach(t => t.stop()); return false; }
      v.srcObject = s;
      await new Promise<void>((resolve) => {
        if (v.readyState >= 1) resolve();
        else v.onloadedmetadata = () => resolve();
      });
      setSize({ w: v.videoWidth, h: v.videoHeight });
      await v.play().catch(() => undefined);
      setError('');
      return true;
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Camera access was refused. In Settings, go to Apps, Safari, Camera, and choose Ask or Allow. Then reload this page.'
          : 'The camera could not be started. Close other apps that use the camera and reload this page.',
      );
      return false;
    }
  }

  useEffect(() => {
    void openCamera('environment');
    return () => {
      closed.current = true;
      recorder.current?.stop();
      analyser.current?.close();
      release.current?.();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  /** Front or back camera. While recording, the board is found again in the new picture. */
  async function switchCamera() {
    const next = facing === 'environment' ? 'user' : 'environment';
    const r = recorder.current;
    r?.stop();
    if (!(await openCamera(next))) {
      await openCamera(facing);
      r?.start();
      return;
    }
    setFacing(next);
    if (r) {
      setNote('Finding the board in the new camera picture…');
      const ok = await r.findAgain();
      setCorners(r.boardCorners);
      setNote(ok ? '' : "Can't find the board in this camera's picture. Point it at the whole board, or switch back.");
      r.start();
    }
  }

  function saveMoves(list: string[]) {
    const w = writer.current!;
    const task = w.moves(list);
    const current = w.latest;
    gameRef.current = current;
    setMoves(current.moves);
    void task.then(stored => {
      if (w.latest !== stored) return;
      gameRef.current = stored;
      setSaveError('');
      if (!closed.current) analyse(stored.moves);
    }, () => {
      if (w.latest === current) setSaveError('Moves not saved. Stop to retry or export a PGN.');
    });
  }

  function analyse(list: string[]) {
    const g = gameRef.current;
    if (!g || list.length === 0 || !analyseDuringGame()) return;
    analyser.current ??= new BackgroundAnalyser({
      createEngine: () => createEngine(),
      load: async () => readReview(await getStore(), g.id),
      save: async (a) => (await getStore()).saveAnalysis(g.id, a),
      onError: () => undefined, // the review screen analyses again if needed
    });
    analyser.current.update(list, false);
  }

  function savePhotoOf(frame: HTMLCanvasElement, corners: Point[], fen: string, note = 'camera recording') {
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
          note,
        }).catch(() => undefined);
      },
      'image/jpeg',
      0.85,
    );
  }

  const [check, setCheck] = useState<GridCheck | null>(null);
  const dragging = useRef<number | null>(null);
  const checkSvg = useRef<SVGSVGElement>(null);

  /** Start: take a still picture and let the person tap the board's four corners on it. */
  function begin() {
    const v = video.current;
    if (!v || !size || !gameRef.current) return;
    // Sound can only be switched on by a tap, so prepare it now.
    beep.current = beeper();
    setNote('');
    const frame = document.createElement('canvas');
    frame.width = size.w;
    frame.height = size.h;
    frame.getContext('2d')!.drawImage(v, 0, 0, size.w, size.h);
    setCheck({ frame, url: frame.toDataURL('image/jpeg', 0.85), corners: [], moved: false, finding: true });
    setPhase('check');
    // The app's own guess at the grid comes first; you fix it if it's off. Only a grid that then
    // passes the check is kept (with the photo) to train the board finder.
    void locateBoard(frame)
      .then((g) => g.corners && !checkGeometry(g.corners, frame.width, frame.height).problems.includes('grid-off') ? g.corners : null)
      .catch(() => null)
      .then((guess) =>
        setCheck((prev) =>
          !prev || prev.frame !== frame
            ? prev
            : prev.corners.length === 0 && guess
              ? { ...prev, corners: guess, guess, finding: false }
              : { ...prev, finding: false },
        ),
      );
  }

  /** A tap on the still picture adds a corner until there are four. */
  function tapCorner(e: PointerEvent) {
    const svg = checkSvg.current;
    if (!svg || !check || check.corners.length >= 4 || dragging.current !== null) return;
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const taps = [...check.corners, { x: p.x, y: p.y }];
    if (taps.length < 4) {
      setCheck({ ...check, corners: taps, result: undefined });
      return;
    }
    let corners = boardCorners(taps, 0);
    try {
      corners = polishCorners(check.frame, corners);
    } catch {
      // keep the taps as they are
    }
    setCheck({ ...check, corners, moved: false, result: undefined });
  }

  function dragTo(e: PointerEvent) {
    const i = dragging.current;
    const svg = checkSvg.current;
    if (i === null || !svg || !check) return;
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const next = check.corners.map((c, k) => (k === i ? { x: p.x, y: p.y } : c));
    setCheck({ ...check, corners: next, moved: true, result: undefined, wrong: undefined });
  }

  /**
   * Checks the setup on the still picture: grid shape, grid on the squares,
   * camera height, board size, then every square of the starting position.
   * Recording starts only when all of it passes; otherwise the panel says what to change.
   */
  async function checkSetup() {
    const v = video.current;
    const g = gameRef.current;
    const c = check;
    if (!v || !g || !c || c.corners.length < 4) return;
    setPhase('starting');
    setNote('');
    try {
      const corners = c.moved ? polishCorners(c.frame, c.corners) : c.corners;
      const result = checkGeometry(corners, c.frame.width, c.frame.height);
      if (!result.problems.includes('grid-off')) {
        result.pattern = patternOn(c.frame, corners);
        if (result.pattern < MIN_PATTERN) result.problems.unshift('grid-pattern');
      }
      if (result.problems.length) {
        setCheck({ ...c, corners, moved: false, result, wrong: undefined, matched: undefined });
        setPhase('check');
        return;
      }
      const found = await startFrom(c.frame, corners, true, (text) => setStep(text));
      if (!found.corners) {
        setCheck({ ...c, corners, moved: false, result, matched: found.matched, wrong: found.wrong ?? [] });
        setPhase('check');
        return;
      }
      savePhotoOf(c.frame, found.corners, new Chess().fen(), `setup check; grid ${gridNote(c.guess, found.corners, c.frame)}`);
      release.current = await keepScreenAwake();
      const r = new CameraRecorder(v, found.corners, g.moves, {
        onMoves: (list, event) => {
          saveMoves(list);
          if (event.type === 'takeback') setNote(`Take-back seen: ${event.count === 1 ? 'one move' : `${event.count} moves`} removed.`);
          else if (event.type === 'corrected') setNote(`Corrected: ${event.removed.join(' ')} was really ${event.added.join(' ')}.`);
          else setNote('');
        },
        onStatus: (st) => {
          setStatus(st);
          if (st.kind === 'watching') setCorners(r.boardCorners);
        },
        onBeep: () => beep.current?.(),
        onPhoto: savePhotoOf,
      });
      recorder.current = r;
      r.start();
      setCorners(found.corners);
      setCheck(null);
      setNote('');
      setStartedAt(Date.now());
      setPhase('recording');
    } catch {
      setPhase('check');
      setNote('Something went wrong while checking. The first time, the camera models are downloaded, so check your internet connection and try again.');
    }
  }

  function undoLast() {
    const r = recorder.current;
    if (!r || r.tracker.moves.length === 0) return;
    r.undo();
    saveMoves(r.tracker.moves);
    setNote('Last move removed. Put the pieces back to match, or the camera will see the move again.');
  }

  async function finish(copy = false) {
    if (stopping) return;
    setStopping(true);
    setPaused(true);
    try {
      await recorder.current?.drain();
      const saved = copy ? await writer.current!.saveCopy() : await writer.current!.finish();
      window.location.replace('#/game/' + saved.id);
    } catch (e) {
      setSaveError(e instanceof SaveConflict
        ? 'This game changed elsewhere. Save a copy to keep both versions.'
        : 'Could not finish saving. Retry or export these moves before leaving.');
    } finally {
      analyser.current?.close();
      release.current?.();
      setStopping(false);
    }
  }

  function togglePhotos() {
    const next = !photos;
    setPhotos(next);
    localStorage.setItem(PHOTOS_KEY, next ? 'on' : 'off');
  }

  // What the app believes is on the board, drawn on the camera picture.
  const chess = new Chess();
  for (const m of moves) chess.move(m);
  const last = chess.history({ verbose: true }).at(-1);
  const recorded = colours(chess);
  const index = (sq: string) => (Number(sq[1]) - 1) * 8 + sq.charCodeAt(0) - 97;
  const unclear = status?.kind === 'stuck' ? status.squares : [];
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const bars = status?.kind === 'stuck' || status?.kind === 'bumped' ? 1 : status?.kind === 'unsure' ? 2 : 3;
  const signal =
    status?.kind === 'stuck'
      ? `Not clear: ${unclear.map((q) => String.fromCharCode(97 + (q % 8)) + (Math.floor(q / 8) + 1)).join(', ')}`
      : status?.kind === 'bumped'
        ? 'Board out of place'
        : status?.kind === 'moving'
          ? 'Hand over the board'
          : status?.kind === 'unsure'
            ? 'Looking closely…'
            : 'Board seen clearly';
  const rows: Array<[number, string, string | undefined]> = [];
  for (let i = 0; i < moves.length; i += 2) rows.push([i / 2 + 1, moves[i], moves[i + 1]]);
  const toMove = chess.isCheckmate()
    ? 'Checkmate'
    : chess.isDraw() || chess.isStalemate()
      ? 'Draw'
      : moves.length % 2 === 0
        ? 'White to move'
        : 'Black to move';
  const over = chess.isGameOver();
  const recording = phase === 'recording';
  const trouble = status?.kind === 'stuck' || status?.kind === 'bumped';

  /** The still picture with the grid and four handles to drag onto the board's corners. */
  function checkOverlay(c: GridCheck) {
    const { width: w, height: h } = c.frame;
    const full = c.corners.length === 4;
    const H = full ? boardToImage(c.corners) : null;
    const stroke = w / 600;
    const quad = (q: number) => {
      const f = q % 8, r = Math.floor(q / 8);
      return [project(H!, { x: f, y: r }), project(H!, { x: f + 1, y: r }), project(H!, { x: f + 1, y: r + 1 }), project(H!, { x: f, y: r + 1 })].map((p) => `${p.x},${p.y}`).join(' ');
    };
    return (
      <>
        <img class="rec-still" src={c.url} alt="" />
        <svg
          ref={checkSvg}
          class="rec-overlay rec-check"
          viewBox={`0 0 ${w} ${h}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={(e) => tapCorner(e as unknown as PointerEvent)}
          onPointerMove={(e) => dragTo(e as unknown as PointerEvent)}
          onPointerUp={() => (dragging.current = null)}
          onPointerCancel={() => (dragging.current = null)}
        >
          {H && (c.wrong ?? []).map((q) => <polygon key={`w${q}`} points={quad(q)} class="rec-wrong-sq" />)}
          {H && gridLines(H).map(([a, b], i) => (
            <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="rec-grid" stroke-width={stroke * 1.4} />
          ))}
          {!full && c.corners.map((p, i) => <circle key={`t${i}`} cx={p.x} cy={p.y} r={w / 90} class="rec-handle" stroke-width={stroke * 2.5} />)}
          {full && c.corners.map((p, i) => (
            <g key={`h${i}`}>
              <circle cx={p.x} cy={p.y} r={w / 22} class="rec-handle-hit" onPointerDown={(e) => {
                e.stopPropagation();
                dragging.current = i;
                checkSvg.current?.setPointerCapture((e as unknown as PointerEvent).pointerId);
              }} />
              <circle cx={p.x} cy={p.y} r={w / 60} class="rec-handle" stroke-width={stroke * 2.5} />
            </g>
          ))}
        </svg>
      </>
    );
  }

  function overlay() {
    if (!corners || !size || !showGrid) return null;
    const h = boardToImage(corners);
    const quad = (q: number) => {
      const f = q % 8, r = Math.floor(q / 8);
      return [project(h, { x: f, y: r }), project(h, { x: f + 1, y: r }), project(h, { x: f + 1, y: r + 1 }), project(h, { x: f, y: r + 1 })].map((p) => `${p.x},${p.y}`).join(' ');
    };
    const width = (q: number) => {
      const f = q % 8, r = Math.floor(q / 8);
      const a = project(h, { x: f, y: r + 0.5 }), b = project(h, { x: f + 1, y: r + 0.5 });
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const stroke = size.w / 600;
    return (
      <svg class="rec-overlay" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid meet">
        {last && !trouble && [index(last.from), index(last.to)].map((q) => <polygon key={`l${q}`} points={quad(q)} class="rec-last-sq" />)}
        {gridLines(h).map(([a, b], i) => (
          <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="rec-grid" stroke-width={stroke} />
        ))}
        {recorded.map((c, q) => {
          if (c === 0) return null;
          const p = project(h, { x: (q % 8) + 0.5, y: Math.floor(q / 8) + 0.5 });
          return <circle key={`d${q}`} cx={p.x} cy={p.y} r={Math.max(stroke * 5, width(q) * 0.13)} class={c === 1 ? 'rec-dot w' : 'rec-dot b'} stroke-width={stroke * 1.6} />;
        })}
        {unclear.map((q) => {
          const p = project(h, { x: (q % 8) + 0.5, y: Math.floor(q / 8) + 0.5 });
          return <circle key={`u${q}`} cx={p.x} cy={p.y} r={Math.max(stroke * 9, width(q) * 0.26)} class="rec-unclear" stroke-width={stroke * 3} />;
        })}
      </svg>
    );
  }

  /** What the person sees while setting up: what to tap, and after a check what passed and what to change. */
  function setupPanel(c: GridCheck) {
    const r = c.result;
    const lines: Array<[boolean, string]> = [];
    if (r) {
      const p = new Set(r.problems);
      lines.push([!p.has('grid-off') && !p.has('grid-pattern'), 'Grid on the squares']);
      if (!p.has('grid-off')) {
        lines.push([!p.has('too-low'), `Camera height: about ${Math.round(r.angle)}° (needs ${MIN_ANGLE}° or more)`]);
        lines.push([!p.has('too-small'), `Board size: ${Math.round(r.boardShare * 100)}% of the picture`]);
      }
      if (c.matched !== undefined) lines.push([c.matched >= START_NEEDED, `Pieces seen: ${c.matched} of 64 squares right (needs ${START_NEEDED})`]);
    }
    const tips = r ? advice(r) : [];
    if (r && !r.problems.length && c.wrong?.length && (c.matched ?? 0) < START_NEEDED)
      tips.push(
        'The red squares don’t look like the starting position. Check those pieces are on their squares, make the light brighter and even, and keep hands and other things off the board. Then check again.',
      );
    return (
      <div class="rec-body">
        <div class="rec-title serif">{c.corners.length < 4 ? 'Tap the 4 corners' : r ? 'Not ready yet' : 'Check the grid'}</div>
        {c.finding && c.corners.length === 0 ? (
          <p class="rec-text">Looking for the board… You can also tap the four corners yourself.</p>
        ) : c.corners.length < 4 ? (
          <p class="rec-text">
            Tap the four corners of the playing squares (inside the border), in any order. {c.corners.length > 0 && `${4 - c.corners.length} to go.`}
          </p>
        ) : !r ? (
          <p class="rec-text">
            {c.guess && !c.tapped ? 'This is my guess at the grid. ' : ''}The lines should sit on the edges of the squares. Drag a round handle if a corner is off
            {c.guess && !c.tapped ? ', or tap Redo to tap the corners yourself' : ''}, then tap Check.{c.guess && !c.tapped ? ' Your fixes help teach the app to find the board.' : ''}
          </p>
        ) : null}
        {lines.length > 0 && (
          <ul class="rec-checks">
            {lines.map(([ok, text]) => (
              <li key={text} class={ok ? 'ok' : 'bad'}>
                <span>{ok ? '✓' : '✗'}</span> {text}
              </li>
            ))}
          </ul>
        )}
        {tips.map((t) => (
          <p key={t} class="rec-text">{t}</p>
        ))}
        {r && (r.problems.includes('too-low') || r.problems.includes('too-small')) && (
          <p class="rec-text">After moving the phone, tap New photo.</p>
        )}
      </div>
    );
  }

  return (
    <div class="rec-screen">
      <div class={`rec-cam${facing === 'user' && !check ? ' mirror' : ''}`}>
        <video ref={video} playsInline muted autoPlay />
        {check && phase !== 'recording' && checkOverlay(check)}
        {recording && overlay()}
        {recording && (
          <div class="rec-signal glass-dark">
            {trouble ? <span class="rec-led bad" /> : (
              <span class="rec-bars">
                {[0, 1, 2].map((i) => <i key={i} class={i < bars ? 'on' : ''} />)}
              </span>
            )}
            {signal}
          </div>
        )}
        <div class="rec-tools">
          {recording && (
            <button class="rec-tool glass-dark" onClick={() => setShowGrid(!showGrid)} aria-label={showGrid ? 'Hide grid' : 'Show grid'}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" /></svg>
            </button>
          )}
          {!check && (
            <button class="rec-tool glass-dark" onClick={() => void switchCamera()} aria-label="Switch between front and back camera">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5V7a2 2 0 0 1 2-2h2.2l1.3-1.6h5l1.3 1.6H18a2 2 0 0 1 2 2v1.5" /><path d="M20 15.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.5" /><path d="M8 12a4 4 0 0 1 7-2.6M16 12a4 4 0 0 1-7 2.6" /><path d="M15.5 7v2.6H13M8.5 17v-2.6H11" /></svg>
            </button>
          )}
        </div>
      </div>

      <aside class="rec-panel">
        <div class="rec-head">
          <div class="rec-state">
            <span class={`rec-led${trouble ? ' bad' : recording ? '' : ' idle'}`} />
            {paused ? 'Stopped' : recording ? (trouble ? 'Waiting' : 'Recording') : 'Set up'}
            {recording && <span class="rec-clock">· {clock}</span>}
          </div>
          <button class="rec-close" onClick={() => (recording ? void finish() : (window.location.hash = `#/game/${id}`))} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        {saveError && <div role="alert" class="notice warn">
          {saveError}
          <div><button class="text-btn" onClick={() => exportMoves(writer.current!.latest)}>Export PGN</button>
          {paused && <button class="text-btn" disabled={stopping} onClick={() => finish(true)}>Save a copy</button>}</div>
        </div>}
        {error && <p class="notice warn">{error}</p>}

        {phase === 'check' && check && setupPanel(check)}

        {phase !== 'recording' && phase !== 'check' && (
          <div class="rec-body">
            <div class="rec-title serif">Record with camera</div>
            {game && <div class="rec-sub">{game.white} – {game.black}</div>}
            {phase === 'aim' ? (
              <>
                <p class="rec-text">
                  Put the phone where it will stay for the whole game, looking down at the board from above or from the side: the higher
                  the better (at least {MIN_ANGLE}°, for example on a stack of books), with the whole board filling about half the picture. Set up
                  the starting position and tap Start. The app checks the setup before the game and tells you what to change.
                </p>
                <label class="rec-switch">
                  <input type="checkbox" checked={photos} onChange={togglePhotos} />
                  <span>Save photos of this game on this phone to improve the recogniser</span>
                </label>
              </>
            ) : (
              <p class="rec-text">{step}</p>
            )}
          </div>
        )}

        {recording && trouble && (
          <div class="rec-body">
            <div class="rec-title serif bad">{status?.kind === 'bumped' ? 'Board out of place' : 'Move not clear'}</div>
            <p class="rec-text">
              {status?.kind === 'bumped'
                ? 'The phone or the board seems to have moved. Put it back, or keep the whole board in view.'
                : 'The circled squares don’t fit a legal move. Put the pieces back as they were, or play the move again.'}
            </p>
          </div>
        )}

        {recording && !trouble && (
          <div class="rec-body">
            <div class="rec-label">Last move</div>
            <div class="rec-lastline">
              <span class="rec-last serif">{lastMoveText(moves)}</span>
              <span class="rec-tomove">{toMove}</span>
            </div>
            <div class="rec-book">
              {rows.slice(-6).map(([n, w, b], i, all) => (
                <div key={n} class="rec-row">
                  <span class="n">{n}</span>
                  <span class={i === all.length - 1 && !b ? 'cur' : ''}>{w}</span>
                  <span class={b ? (i === all.length - 1 ? 'cur' : '') : 'empty'}>{b ?? (over ? '' : '…')}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {note && <p class="rec-note">{note}</p>}

        <div class="rec-actions">
          {recording ? (
            <>
              <button class="btn" onClick={undoLast} disabled={paused || moves.length === 0}>
                <Icon name="undo" size={18} /> Undo
              </button>
              <button class="btn primary" disabled={stopping} onClick={() => void finish()}>
                {stopping ? 'Saving…' : paused ? 'Retry save' : 'Stop'}
              </button>
            </>
          ) : phase === 'check' ? (
            <>
              <button
                class="btn"
                onClick={() => {
                  setCheck(null);
                  setNote('');
                  setPhase('aim');
                }}
              >
                New photo
              </button>
              {check && check.corners.length > 0 && (
                <button class="btn" onClick={() => setCheck({ ...check, corners: [], moved: false, result: undefined, wrong: undefined, matched: undefined, tapped: true })}>
                  Redo
                </button>
              )}
              <button class="btn primary" onClick={() => void checkSetup()} disabled={!check || check.corners.length < 4}>
                Check
              </button>
            </>
          ) : (
            <button class="btn primary" onClick={() => begin()} disabled={!size || !game || phase === 'starting'}>
              {phase === 'starting' ? 'Checking…' : 'Start'}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
