/**
 * "Label a game video": the person picks a video of a game filmed from the
 * starting position. The app jumps to each moment where the board changed and
 * is still again, shows that picture with a flat board under it and its guess
 * at the move. The person taps Yes, or plays the right move on the flat board.
 * The result (moves + times + grid) is saved as a small file that can be sent
 * with the video, to test and train the camera recogniser.
 * Everything runs on this device; the video is never uploaded.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { SubPage } from '../components/SubPage';
import { ChessBoard } from '../../board/ChessBoard';
import { boardStateFor } from '../../board/legal';
import type { BoardState } from '../../board/types';
import { boardCorners, boardToImage, gridLines, project, squaresInFront, type Point } from '../../input/camera/geometry';
import { readBoard, setUpSet, setupSamples } from '../../input/camera/recognizer';
import { bestTurn, polishCorners } from '../../input/camera/cameraRecorder';
import { biggestChange, changedCount, rankMoves, squareLooks, touchedBy, type Candidate, type VideoLabels } from '../../input/camera/labelVideo';

type Phase = 'pick' | 'setup' | 'scan' | 'ask' | 'done';

/** Seconds between the pictures looked at while searching for the next still moment. */
const STEP = 0.25;
/** Below this change (brightness) from the picture before, the board counts as still. */
const STILL = 7;
/** A square counts as changed since the last confirmed position above this. */
const CHANGED = 16;
/**
 * A move changes a handful of squares. More than this usually means a hand or arm is still over the
 * board, so wait for it to go (unless the picture stays like that for LONG_STILL looks).
 */
const MAX_CHANGED = 12;
const LONG_STILL = 12;
/** Width of the small picture used while searching. */
const SMALL_W = 480;

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener('seeked', done);
      resolve();
    };
    v.addEventListener('seeked', done);
    v.currentTime = Math.min(t, Math.max(0, v.duration - 0.05));
  });
}

function grab(v: HTMLVideoElement, w = v.videoWidth, h = v.videoHeight): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0, w, h);
  return c;
}

function looksOf(v: HTMLVideoElement, corners: Point[]): Float32Array {
  const k = Math.min(1, SMALL_W / v.videoWidth);
  const c = grab(v, Math.round(v.videoWidth * k), Math.round(v.videoHeight * k));
  const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  return squareLooks(data, c.width, c.height, corners.map((p) => ({ x: p.x * k, y: p.y * k })));
}

export function LabelVideoPage() {
  const video = useRef<HTMLVideoElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [phase, setPhase] = useState<Phase>('pick');
  const [message, setMessage] = useState('');
  const [setupAt, setSetupAt] = useState(0.5);
  const [still, setStill] = useState<{ url: string; w: number; h: number } | null>(null);
  const [taps, setTaps] = useState<Point[]>([]);
  const [turn, setTurn] = useState(0);
  /** The grid used for labelling (a1, h1, h8, a8), fixed once labelling starts. */
  const [grid, setGrid] = useState<Point[] | null>(null);
  const [progress, setProgress] = useState(0);
  // The game so far, and what the app thinks happened at the current still moment.
  const chess = useRef(new Chess());
  const [moves, setMoves] = useState<VideoLabels['moves']>([]);
  const [noMove, setNoMove] = useState<number[]>([]);
  const [guess, setGuess] = useState<Candidate[]>([]);
  const [correcting, setCorrecting] = useState(false);
  const at = useRef(0);
  const reference = useRef<Float32Array | null>(null);
  const belief = useRef<number[][]>([]);
  const looksHere = useRef<Float32Array | null>(null);
  const stopped = useRef(false);
  /** When the last confirmed position was seen: the clip of a move starts from there. */
  const refAt = useRef(0);
  const clip = useRef<HTMLVideoElement>(null);
  const [slow, setSlow] = useState(true);
  /** A still picture the person said shows no move: wait until the board looks different from it. */
  const skipped = useRef<Float32Array | null>(null);
  /** Squares that changed at this still moment, and those already explained by moves confirmed here. */
  const changed = useRef<boolean[]>([]);
  const explained = useRef<Set<number>>(new Set());
  const inFront = useRef<number[]>([]);

  const urlRef = useRef<string | null>(null);
  urlRef.current = url;
  useEffect(() => () => {
    stopped.current = true;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  // The board's place on screen moves when the question text changes; the board caches where it is,
  // so tell it to measure again (otherwise a tapped move can land on the wrong square).
  useEffect(() => {
    window.dispatchEvent(new Event('resize'));
  }, [correcting, phase, still, moves.length]);

  const corners = grid ?? (taps.length === 4 ? boardCorners(taps, turn) : null);

  async function choose(f: File) {
    if (url) URL.revokeObjectURL(url);
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setPhase('setup');
    setTaps([]);
    setTurn(0);
    setGrid(null);
    setMoves([]);
    setNoMove([]);
    chess.current = new Chess();
    setMessage('');
  }

  async function showSetupFrame(t: number) {
    const v = video.current;
    if (!v) return;
    await seek(v, t);
    const c = grab(v);
    setStill({ url: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height });
  }

  function onLoaded() {
    void showSetupFrame(setupAt);
  }

  function tap(e: PointerEvent) {
    const s = svg.current;
    if (!s || phase !== 'setup' || taps.length >= 4) return;
    const m = s.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    setTaps([...taps, { x: p.x, y: p.y }]);
  }

  /** Learns the set from the starting position, then looks for the first move. */
  async function startLabelling() {
    const v = video.current;
    if (!v || !corners) return;
    setMessage('Learning your set from the starting position…');
    await seek(v, setupAt);
    const frame = grab(v);
    let c = corners;
    try {
      c = polishCorners(frame, corners);
    } catch {
      // keep the taps
    }
    // Which corner is a1 follows from the starting position (the Turn button is only a fallback).
    try {
      c = (await bestTurn(frame, c)).corners;
    } catch {
      // keep the chosen turn
    }
    setGrid(c);
    inFront.current = squaresInFront(c);
    await setUpSet(await setupSamples(frame, frame.width, frame.height, c));
    reference.current = looksOf(v, c);
    at.current = setupAt;
    refAt.current = setupAt;
    setMessage('');
    void scan(c);
  }

  /** Steps through the video until the board has changed and is still again. */
  async function scan(c: Point[]) {
    const v = video.current;
    if (!v || !reference.current) return;
    setPhase('scan');
    let prev: Float32Array | null = null;
    let stillFor = 0;
    for (let t = at.current + STEP; t < v.duration; t += STEP) {
      if (stopped.current) return;
      await seek(v, t);
      const looks = looksOf(v, c);
      setProgress(t / v.duration);
      if (prev && biggestChange(looks, prev) < STILL) stillFor++;
      else stillFor = 0;
      prev = looks;
      const n = changedCount(looks, reference.current, CHANGED);
      const fresh = !skipped.current || biggestChange(looks, skipped.current) > CHANGED;
      if (fresh && n >= 2 && ((stillFor >= 2 && n <= MAX_CHANGED) || stillFor >= LONG_STILL)) {
        at.current = t;
        looksHere.current = looks;
        skipped.current = null;
        const ref = reference.current;
        changed.current = Array.from({ length: 64 }, (_, s) => Math.abs(looks[s] - ref[s]) > CHANGED);
        explained.current = new Set();
        const frame = grab(v);
        setStill({ url: frame.toDataURL('image/jpeg', 0.85), w: frame.width, h: frame.height });
        const reading = await readBoard(frame, frame.width, frame.height, c);
        belief.current = reading.squares.map((s) => [...s.colour]);
        propose();
        return;
      }
    }
    setPhase('done');
  }

  function rank(): Candidate[] {
    return rankMoves(chess.current, belief.current, changed.current, explained.current, inFront.current);
  }

  /** Ranks the moves for the current still picture from the current position. */
  function propose() {
    const ranked = rank();
    setGuess(ranked);
    setCorrecting(false);
    setPhase('ask');
  }

  function accept(san: string, guessed: boolean) {
    const m = chess.current.move(san);
    for (const sq of touchedBy(m)) explained.current.add(sq);
    const next = [...moves, { san, t: +at.current.toFixed(2), guessed }];
    setMoves(next);
    // Several moves can happen between two still moments (fast play): keep proposing until
    // "no new move" fits best.
    const ranked = rank();
    if (ranked[0].san !== null && !chess.current.isGameOver()) {
      setGuess(ranked);
      setCorrecting(false);
      return;
    }
    nextMoment();
  }

  function nextMoment() {
    if (looksHere.current) reference.current = looksHere.current;
    refAt.current = at.current;
    if (grid) void scan(grid);
  }

  function noMoveHere() {
    setNoMove([...noMove, +at.current.toFixed(2)]);
    // Keep comparing with the last confirmed position (a hand in the way is not the new normal).
    skipped.current = looksHere.current;
    if (grid) void scan(grid);
  }

  function undoLast() {
    if (!moves.length) return;
    chess.current.undo();
    setMoves(moves.slice(0, -1));
    // Rebuild which squares the moves kept at this moment explain.
    explained.current = new Set();
    const here = moves.slice(0, -1).filter((m) => m.t === +at.current.toFixed(2)).length;
    if (here) {
      const hist = chess.current.history({ verbose: true }).slice(-here);
      for (const h of hist) for (const sq of touchedBy(h)) explained.current.add(sq);
    }
    setGuess(rank());
  }

  function labels(): VideoLabels {
    const v = video.current!;
    return {
      version: 1,
      video: file?.name ?? 'video',
      width: v.videoWidth,
      height: v.videoHeight,
      duration: +v.duration.toFixed(2),
      setupAt,
      corners: (grid ?? []).map((p) => ({ x: p.x / v.videoWidth, y: p.y / v.videoHeight })),
      moves,
      noMove,
    };
  }

  function save() {
    const blob = new Blob([JSON.stringify(labels(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(file?.name ?? 'video').replace(/\.[^.]+$/, '')}-moves.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---- drawing ----
  /** The clip shown for a move: from the last confirmed position (at most 4 s back) to just after the board went still. */
  function clipStart() {
    return Math.max(refAt.current, at.current - 4);
  }
  function clipEnd() {
    return at.current + 0.4;
  }

  // Restart the clip at each new moment, and follow the speed button.
  useEffect(() => {
    const v = clip.current;
    if (!v || phase !== 'ask') return;
    v.playbackRate = slow ? 0.5 : 1;
    if (v.readyState >= 1 && (v.currentTime < clipStart() || v.currentTime > clipEnd())) v.currentTime = clipStart();
    void v.play().catch(() => undefined);
  }, [phase, slow, still]);

  function picture() {
    if (!still) return null;
    const { w, h } = still;
    const H = corners ? boardToImage(corners) : null;
    const stroke = w / 500;
    const a1 = H ? project(H, { x: 0.5, y: 0.5 }) : null;
    return (
      <div class="label-pic">
        {phase === 'ask' && url ? (
          <video
            ref={clip}
            src={url}
            muted
            playsInline
            autoPlay
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              v.playbackRate = slow ? 0.5 : 1;
              v.currentTime = clipStart();
              void v.play().catch(() => undefined);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.currentTime >= clipEnd()) v.currentTime = clipStart();
            }}
          />
        ) : (
          <img src={still.url} alt="" />
        )}
        <svg ref={svg} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" onPointerDown={(e) => tap(e as unknown as PointerEvent)}>
          {H && gridLines(H).map(([a, b], i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="rec-grid" stroke-width={stroke} />)}
          {phase === 'setup' && a1 && (
            <text x={a1.x} y={a1.y} class="label-a1" font-size={w / 30} text-anchor="middle" dominant-baseline="middle">
              a1
            </text>
          )}
          {!corners && taps.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={w / 90} class="rec-handle" stroke-width={stroke * 2} />)}
        </svg>
      </div>
    );
  }

  const top = guess[0];
  const shown = new Chess(chess.current.fen());
  let state: BoardState;
  if (phase === 'ask' && !correcting && top?.san) {
    const m = shown.move(top.san);
    state = { ...boardStateFor(shown, 'white', false), arrows: [{ from: m.from, to: m.to, kind: 'best' }] };
  } else state = boardStateFor(shown, 'white', phase === 'ask' && correcting);

  const pgn = moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m.san}` : m.san)).join(' ');

  return (
    <SubPage title="Label a game video">
      {phase === 'pick' && (
        <>
          <p class="muted">
            Pick a video of a game filmed from the starting position, with the phone standing still. The app finds each move and asks you to
            confirm it. The video stays on this phone.
          </p>
          <label class="btn primary" style={{ marginTop: '14px', display: 'inline-flex' }}>
            Choose video
            <input type="file" accept="video/*" style={{ display: 'none' }} onChange={(e) => {
              const f = (e.currentTarget as HTMLInputElement).files?.[0];
              if (f) void choose(f);
            }} />
          </label>
        </>
      )}

      {url && <video ref={video} src={url} muted playsInline preload="auto" style={{ display: 'none' }} onLoadedData={onLoaded} />}

      {phase === 'setup' && (
        <>
          <p class="muted">
            {taps.length < 4
              ? `Move the slider to a moment where the starting position is clear and no hands are over the board. Then tap the 4 corners of the playing squares. ${taps.length ? `${4 - taps.length} to go.` : ''}`
              : 'Check that "a1" sits on White’s left corner square. If not, tap Turn until it does.'}
          </p>
          <input
            type="range"
            min={0}
            max={Math.max(1, (video.current?.duration ?? 10) - 0.1)}
            step={0.1}
            value={setupAt}
            style={{ width: '100%' }}
            onInput={(e) => {
              const t = Number((e.currentTarget as HTMLInputElement).value);
              setSetupAt(t);
              void showSetupFrame(t);
            }}
          />
          {picture()}
          <div class="label-actions">
            <button class="btn" onClick={() => { setTaps([]); setTurn(0); }} disabled={!taps.length}>Redo</button>
            <button class="btn" onClick={() => setTurn((turn + 1) % 4)} disabled={!corners}>Turn</button>
            <button class="btn primary" onClick={() => void startLabelling()} disabled={!corners}>Start</button>
          </div>
        </>
      )}

      {phase === 'scan' && (
        <>
          <p class="muted">Looking for the next move… {Math.round(progress * 100)}%</p>
          {picture()}
        </>
      )}

      {phase === 'ask' && (
        <>
          <p class="label-q">
            {correcting
              ? 'Play the move that was really made on the flat board.'
              : top?.san
                ? <>Move {Math.floor(moves.length / 2) + 1}{moves.length % 2 ? '…' : '.'} <b>{top.san}</b> ?</>
                : 'I see no new move here.'}
            <span class="muted"> at {at.current.toFixed(1)} s</span>
          </p>
          {picture()}
          <div class="label-board">
            <ChessBoard state={state} onMove={(from, to) => {
              const m = new Chess(chess.current.fen()).moves({ verbose: true }).find((x) => x.from === from && x.to === to && (!x.promotion || x.promotion === 'q'));
              if (m) accept(m.san, false);
            }} />
          </div>
          <div class="label-actions">
            {!correcting && top?.san && <button class="btn primary" onClick={() => accept(top.san!, true)}>Yes</button>}
            {!correcting && <button class="btn" onClick={() => setCorrecting(true)}>{top?.san ? 'No, other move' : 'A move was made'}</button>}
            {correcting && <button class="btn" onClick={() => setCorrecting(false)}>Back</button>}
            <button class="btn" onClick={() => setSlow(!slow)}>{slow ? 'Normal speed' : 'Slow motion'}</button>
            <button class="btn" onClick={noMoveHere}>No move here</button>
            {moves.length > 0 && <button class="btn" onClick={undoLast}>Undo last</button>}
          </div>
        </>
      )}

      {(phase === 'ask' || phase === 'scan' || phase === 'done') && (
        <>
          {phase === 'done' && <p class="label-q">End of the video. {moves.length} moves labelled.</p>}
          <p class="muted label-pgn">{pgn || 'No moves yet.'}</p>
          <div class="label-actions">
            {phase !== 'done' && <button class="btn" onClick={() => { stopped.current = true; setPhase('done'); setTimeout(() => (stopped.current = false), 500); }}>Finish here</button>}
            <button class="btn primary" onClick={save} disabled={!moves.length}>Save labels</button>
          </div>
          {phase === 'done' && <p class="muted">Send the saved file together with the video.</p>}
        </>
      )}
      {message && <p class="notice">{message}</p>}
    </SubPage>
  );
}
