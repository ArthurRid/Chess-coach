/**
 * Camera test (Stage 2, step 1). Shows the live camera, lets the owner tap the
 * four board corners, draws the 64-square grid over the board, and saves
 * training photos on this device. Nothing leaves the phone unless the owner
 * exports the photos.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { boardCorners, boardToImage, gridLines, project, type Point } from '../../input/camera/geometry';
import { deleteAllPhotos, listPhotos, savePhoto } from '../../input/camera/photoStore';
import { findAndSnap } from '../../input/camera/findBoard';
import { snapOnImage } from '../../input/camera/snap';
import { forgetSet, readBoard, savedSetHead, setUpSet, setupSamples, type BoardReading } from '../../input/camera/recognizer';
import { colourOf, START_CLASSES } from '../../input/camera/squares';
import { makeZip } from '../../input/camera/zip';
import { SubPage } from '../components/SubPage';
import { shareOrDownload } from '../files';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

type Position = 'start' | 'empty' | 'other';
type Height = 'overhead' | 'high' | 'medium' | 'low';
type Side = 'white' | 'black' | 'left' | 'right' | 'corner';

const HEIGHTS: Array<[Height, string]> = [
  ['overhead', 'Overhead'],
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
];
const SIDES: Array<[Side, string]> = [
  ['white', 'White'],
  ['black', 'Black'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['corner', 'Corner'],
];
const POSITIONS: Array<[Position, string]> = [
  ['start', 'Starting position'],
  ['empty', 'Empty board'],
  ['other', 'Other'],
];

/** How close (in screen pixels) a touch must be to a corner to drag it. */
const GRAB = 34;

export function CameraPage() {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const [loupeAt, setLoupeAt] = useState<Point | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState('');
  const [corners, setCorners] = useState<Point[]>([]); // fractions of the frame
  const [turn, setTurn] = useState(0);
  const [dragging, setDragging] = useState<number | null>(null);
  const [height, setHeight] = useState<Height>('high');
  const [side, setSide] = useState<Side>('white');
  const [position, setPosition] = useState<Position | null>(null);
  const [note, setNote] = useState('');
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<BoardReading | null>(null);
  // The picture the corners are tapped on. Tapping freezes the camera, so moving the phone afterwards cannot shift the grid.
  const [frozen, setFrozen] = useState<{ canvas: HTMLCanvasElement; url: string } | null>(null);
  const [working, setWorking] = useState('');
  const [setupPhotos, setSetupPhotos] = useState<Float32Array[][]>([]);
  const [snapNote, setSnapNote] = useState('');
  const snapAfterTap = useRef(false);
  const [hasSet, setHasSet] = useState(() => savedSetHead() !== null);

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
    void listPhotos().then((p) => setCount(p.length));
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function toFraction(e: PointerEvent): Point | null {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
    };
  }

  function nearest(e: PointerEvent): number | null {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return null;
    let best: number | null = null;
    let bestD = GRAB;
    corners.forEach((c, i) => {
      const d = Math.hypot(c.x * box.width + box.left - e.clientX, c.y * box.height + box.top - e.clientY);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  function freeze(): HTMLCanvasElement | null {
    if (frozen) return frozen.canvas;
    const canvas = grabLive();
    if (!canvas) return null;
    setFrozen({ canvas, url: canvas.toDataURL('image/jpeg', 0.9) });
    return canvas;
  }

  function unfreeze() {
    setFrozen(null);
    setReading(null);
  }

  function onDown(e: PointerEvent) {
    const p = toFraction(e);
    if (!p) return;
    const still = freeze();
    const i = nearest(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setReading(null);
    if (i !== null) {
      setDragging(i);
    } else if (corners.length < 4) {
      setCorners([...corners, p]);
      snapAfterTap.current = corners.length === 3;
      setDragging(corners.length);
    } else {
      return;
    }
    setLoupeAt(p);
    requestAnimationFrame(() => drawLoupe(p, still));
  }

  /** Draws a magnified view of the camera around point p, so corners can be placed precisely under a finger. */
  function drawLoupe(p: Point, still: HTMLCanvasElement | null = frozen?.canvas ?? null) {
    const v = still ?? video.current;
    const c = loupe.current;
    if (!v || !c || !size) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const zoom = 4;
    const srcW = (size.w * (c.clientWidth / (frame.current?.getBoundingClientRect().width || c.clientWidth))) / zoom;
    ctx.drawImage(v, p.x * size.w - srcW / 2, p.y * size.h - srcW / 2, srcW, srcW, 0, 0, c.width, c.height);
    ctx.strokeStyle = '#CFA86A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c.width / 2, 0);
    ctx.lineTo(c.width / 2, c.height);
    ctx.moveTo(0, c.height / 2);
    ctx.lineTo(c.width, c.height / 2);
    ctx.stroke();
  }

  function onMove(e: PointerEvent) {
    if (dragging === null) return;
    const p = toFraction(e);
    if (!p) return;
    setCorners(corners.map((c, i) => (i === dragging ? p : c)));
    setLoupeAt(p);
    drawLoupe(p);
  }

  function onUp() {
    setDragging(null);
    setLoupeAt(null);
    if (snapAfterTap.current) {
      snapAfterTap.current = false;
      // Wait for the 4th corner to be stored before snapping.
      setTimeout(() => document.dispatchEvent(new Event('cam-snap')), 0);
    } else {
      setSnapNote('');
    }
  }

  /** Slides the grid onto the real squares. Runs once after the 4th corner, and when "Snap grid" is pressed. */
  function snapGrid() {
    const still = frozen?.canvas;
    if (!still || !size || corners.length !== 4) return;
    try {
      const raw = corners.map((c) => ({ x: c.x * size.w, y: c.y * size.h }));
      const tapped = boardCorners(raw, turn);
      const snapped = snapOnImage(still, size.w, size.h, tapped);
      const moved = Math.max(...snapped.map((p, i) => Math.hypot(p.x - tapped[i].x, p.y - tapped[i].y)));
      const square = Math.hypot(tapped[1].x - tapped[0].x, tapped[1].y - tapped[0].y) / 8;
      // Put each snapped corner back in the slot it was tapped in, so "Turn grid" keeps meaning the same.
      const next = [...corners];
      tapped.forEach((t, k) => {
        const slot = raw.findIndex((p) => p.x === t.x && p.y === t.y);
        if (slot >= 0) next[slot] = { x: Math.min(1, Math.max(0, snapped[k].x / size.w)), y: Math.min(1, Math.max(0, snapped[k].y / size.h)) };
      });
      setCorners(next);
      setReading(null);
      setSnapNote(
        moved < square * 0.1
          ? 'The grid already sat on the squares.'
          : 'The grid was moved onto the squares. Check it, and drag a corner if it is still off.',
      );
    } catch {
      setSnapNote('');
    }
  }

  /** Finds the board in the picture by itself, then snaps the grid onto the squares. */
  async function findBoardNow() {
    const still = freeze();
    if (!still || !size) return;
    setWorking('Looking for the board…');
    setSnapNote('');
    try {
      const found = await findAndSnap(still, size.w, size.h, (c) => boardCorners(c, 0));
      if (!found) {
        setSnapNote('No board found. Tap its four corners instead.');
        return;
      }
      setCorners(found.map((p) => ({ x: Math.min(1, Math.max(0, p.x / size.w)), y: Math.min(1, Math.max(0, p.y / size.h)) })));
      setReading(null);
      setSnapNote('Board found. Check that the grid sits on the squares.');
    } catch {
      setSnapNote('The board finder could not be loaded. Check your internet connection the first time, then try again.');
    } finally {
      setWorking('');
    }
  }

  const snapRef = useRef(snapGrid);
  snapRef.current = snapGrid;
  useEffect(() => {
    const run = () => snapRef.current();
    document.addEventListener('cam-snap', run);
    return () => document.removeEventListener('cam-snap', run);
  }, []);

  const ready = corners.length === 4 && size !== null;
  let ordered: Point[] | null = null;
  let lines: Array<[Point, Point]> = [];
  let labels: Array<[string, Point]> = [];
  if (ready && size) {
    try {
      ordered = boardCorners(
        corners.map((c) => ({ x: c.x * size.w, y: c.y * size.h })),
        turn,
      );
      const h = boardToImage(ordered);
      lines = gridLines(h);
      labels = (
        [
          ['a1', { x: 0.5, y: 0.5 }],
          ['h1', { x: 7.5, y: 0.5 }],
          ['h8', { x: 7.5, y: 7.5 }],
          ['a8', { x: 0.5, y: 7.5 }],
        ] as Array<[string, Point]>
      ).map(([name, p]) => [name, project(h, p)]);
    } catch {
      ordered = null;
    }
  }

  /** The frozen picture, or else the current camera picture, full size. */
  function grab(): HTMLCanvasElement | null {
    return frozen?.canvas ?? grabLive();
  }

  function grabLive(): HTMLCanvasElement | null {
    const v = video.current;
    if (!v || !size) return null;
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    canvas.getContext('2d')!.drawImage(v, 0, 0, size.w, size.h);
    return canvas;
  }

  const firstLoad = 'The first time, the recogniser (about 19 MB) is loaded, which can take a little while.';

  async function readNow() {
    const canvas = grab();
    if (!canvas || !size || !ordered) return;
    setWorking(`Reading the board… ${firstLoad}`);
    setMessage('');
    try {
      if (!frozen) setFrozen({ canvas, url: canvas.toDataURL('image/jpeg', 0.9) });
      setReading(await readBoard(canvas, size.w, size.h, ordered));
    } catch {
      setMessage('The board could not be read. Check your internet connection the first time, then try again.');
    } finally {
      setWorking('');
    }
  }

  async function addSetupPhoto() {
    const canvas = grab();
    if (!canvas || !size || !ordered) return;
    setWorking(`Learning from this photo… ${firstLoad}`);
    setMessage('');
    try {
      const samples = await setupSamples(canvas, size.w, size.h, ordered);
      const photos = [...setupPhotos, samples];
      if (photos.length < 2) {
        setSetupPhotos(photos);
        unfreeze();
        setMessage("Setup photo 1 saved. Now go to Black's side, tap the corners again, check a1, and take setup photo 2.");
      } else {
        setWorking('Adapting the recogniser to your set…');
        await new Promise((r) => setTimeout(r, 30));
        await setUpSet(photos.flat());
        setSetupPhotos([]);
        setHasSet(true);
        setReading(null);
        setMessage('Your chess set is set up on this phone. "Read board" now uses it.');
      }
    } catch {
      setMessage('The setup did not work. Please try again.');
    } finally {
      setWorking('');
    }
  }

  function removeSet() {
    if (!confirm('Forget the setup for your chess set? The recogniser goes back to how it was before. Your photos and games are not affected.')) return;
    forgetSet();
    setHasSet(false);
    setSetupPhotos([]);
    setReading(null);
    setMessage('The chess set setup was removed.');
  }

  let marks: Array<{ p: Point; text: string; colour: 0 | 1 | 2; unsure: boolean }> = [];
  let startColourRight = 0;
  let unsure = 0;
  let whites = 0;
  let blacks = 0;
  if (reading && ordered) {
    const h = boardToImage(ordered);
    reading.squares.forEach((sq, i) => {
      // Unsure means unsure whether the square is empty, white or black; the piece type matters less.
      // Only empty / white / black is shown: that is what game recording uses. Which piece is which
      // is known from the starting position and the moves, not read from the picture.
      const unsureHere = Math.max(...sq.colour) < 0.6;
      const [e, w, b] = sq.colour;
      const colour: 0 | 1 | 2 = e >= w && e >= b ? 0 : w >= b ? 1 : 2;
      if (unsureHere) unsure++;
      if (colour === 1) whites++;
      if (colour === 2) blacks++;
      if (colour === colourOf(START_CLASSES[i])) startColourRight++;
      if (colour === 0 && !unsureHere) return;
      marks.push({
        p: project(h, { x: (i % 8) + 0.5, y: Math.floor(i / 8) + 0.5 }),
        text: unsureHere ? '?' : '',
        colour,
        unsure: unsureHere,
      });
    });
  }

  async function save() {
    const v = video.current;
    if (!v || !size || !ordered || !position) return;
    setBusy(true);
    try {
      const canvas = grab()!;
      const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!image) throw new Error('no image');
      const sideText = { white: "White's side", black: "Black's side", left: 'left side', right: 'right side', corner: 'a corner' }[side];
      const heightText = HEIGHTS.find(([k]) => k === height)![1];
      await savePhoto({
        image,
        width: size.w,
        height: size.h,
        corners: ordered.map((p) => ({ x: p.x / size.w, y: p.y / size.h })),
        fen: position === 'start' ? START_FEN : position === 'empty' ? EMPTY_FEN : null,
        note: [`${heightText}, from ${sideText}`, note.trim()].filter(Boolean).join('; '),
      });
      setCount((n) => n + 1);
      setPosition(null);
      unfreeze();
      setMessage('Photo saved on this phone. The camera is live again. Choose what is on the board again before the next photo.');
    } catch {
      setMessage('The photo could not be saved. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function exportAll() {
    setBusy(true);
    setMessage('Preparing the file…');
    try {
      const photos = await listPhotos();
      if (photos.length === 0) {
        setMessage('There are no photos to export yet.');
        return;
      }
      const entries = await Promise.all(
        photos.map(async (p) => ({ name: `photos/${p.id}.jpg`, data: new Uint8Array(await p.image.arrayBuffer()) })),
      );
      const labels = photos.map(({ image: _image, ...rest }) => ({ ...rest, file: `photos/${rest.id}.jpg` }));
      entries.push({ name: 'labels.json', data: new TextEncoder().encode(JSON.stringify({ version: 1, photos: labels }, null, 2)) });
      const zip = makeZip(entries);
      const day = new Date().toISOString().slice(0, 10);
      const result = await shareOrDownload(`chess-coach-photos-${day}.zip`, new Blob([zip.buffer as ArrayBuffer]), 'application/zip');
      setMessage(result === 'cancelled' ? '' : `Exported ${photos.length} photo${photos.length === 1 ? '' : 's'}.`);
    } catch {
      setMessage('The export did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function removeAll() {
    if (!confirm(`Delete all ${count} training photos from this phone? This cannot be undone. Your games are not affected.`)) return;
    await deleteAllPhotos();
    setCount(0);
    setMessage('All training photos were deleted.');
  }

  const aspect = size ? `${size.w} / ${size.h}` : '3 / 4';
  const stroke = size ? Math.max(2, size.w / 400) : 2;

  return (
    <SubPage title="Camera test">
      <p class="muted">
        Point the phone at your board and tap "Find board". Or tap the board's four corners yourself (where the 64 squares end, not the
        wooden edge); rough taps are fine, the grid snaps onto the squares by itself. Drag a corner to fine-tune it; a magnifier shows exactly
        where it sits.
      </p>
      {error ? (
        <p class="notice warn">{error}</p>
      ) : (
        <div class="cam-frame" ref={frame} style={{ aspectRatio: aspect }}>
          <video ref={video} playsInline muted autoPlay />
          {frozen && <img class="cam-still" src={frozen.url} alt="" />}
          {size && (
            <svg
              viewBox={`0 0 ${size.w} ${size.h}`}
              preserveAspectRatio="none"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              {lines.map(([a, b], i) => (
                <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="cam-grid" stroke-width={stroke} />
              ))}
              {marks.map((m, i) => (
                <g key={`m${i}`} class={`cam-mark c${m.colour}${m.unsure ? ' unsure' : ''}`}>
                  <circle cx={m.p.x} cy={m.p.y} r={size.w / 50} stroke-width={stroke} />
                  <text x={m.p.x} y={m.p.y} font-size={size.w / 36} text-anchor="middle" dominant-baseline="central">
                    {m.text}
                  </text>
                </g>
              ))}
              {!reading && labels.map(([name, p]) => (
                <text key={name} x={p.x} y={p.y} class="cam-label" font-size={size.w / 28} text-anchor="middle" dominant-baseline="central">
                  {name}
                </text>
              ))}
              {corners.map((c, i) => (
                <circle key={i} cx={c.x * size.w} cy={c.y * size.h} r={size.w / 45} class="cam-corner" stroke-width={stroke * 1.5} />
              ))}
            </svg>
          )}
          <canvas
            ref={loupe}
            width={240}
            height={240}
            class="cam-loupe"
            style={{
              display: loupeAt ? 'block' : 'none',
              left: loupeAt && loupeAt.x > 0.5 ? '8px' : 'auto',
              right: loupeAt && loupeAt.x > 0.5 ? 'auto' : '8px',
            }}
          />
        </div>
      )}

      <div class="cam-actions">
        <button class="btn tinted" disabled={corners.length === 0} onClick={() => setCorners([])}>
          Clear corners
        </button>
        <button class="btn tinted" disabled={!ready} onClick={() => setTurn((t) => (t + 1) % 4)}>
          Turn grid
        </button>
        <button class="btn tinted" disabled={!frozen} onClick={unfreeze}>
          New picture
        </button>
      </div>
      <div class="cam-actions">
        <button class="btn tinted" disabled={!size || !!working} onClick={findBoardNow}>
          Find board
        </button>
        <button class="btn tinted" disabled={!ready || !frozen} onClick={snapGrid}>
          Snap grid
        </button>
      </div>
      {snapNote && <p class="notice">{snapNote}</p>}
      {working.startsWith('Looking') && <p class="notice">{working}</p>}
      <p class="muted">
        {frozen
          ? 'The picture is frozen, so moving the phone now does not matter. Tap "New picture" for a fresh one; the corners stay.'
          : 'Touching the picture freezes it, so the grid stays on the board even if the phone moves.'}
      </p>
      {ready && <p class="muted">Check that a1 is on White's left-hand corner. If not, tap "Turn grid".</p>}

      <h2>Read the board</h2>
      <p class="muted">
        Find the board or tap its corners, then "Read board". Each piece it sees gets a letter (K, Q, R, B, N, P): a light circle for White, a dark circle
        for Black. A brass ring means it is not sure whether a piece is there, or of which colour. {hasSet ? 'It uses the setup for your chess set.' : 'Your chess set is not set up yet (see below).'}
      </p>
      <div class="cam-actions">
        <button class="btn primary" disabled={!ordered || !!working} onClick={readNow}>
          Read board
        </button>
        <button class="btn tinted" disabled={!reading} onClick={() => setReading(null)}>
          Hide letters
        </button>
      </div>
      {working && !working.startsWith('Looking') && <p class="notice">{working}</p>}
      {reading && (unsure >= 10 || whites > 16 || blacks > 16) && (
        <p class="notice warn">
          This reading looks wrong{whites > 16 || blacks > 16 ? ' (more than 16 pieces of one colour)' : ''}. The grid may be off: check
          that the lines sit on the squares, tap "Snap grid" or drag a corner, then read again.
        </p>
      )}
      {reading && (
        <p class="muted">
          Light dot: white piece. Dark dot: black piece. No dot: empty. "?" means unsure ({unsure} of 64 squares). If this is the starting
          position, {startColourRight} of 64 squares are right.
        </p>
      )}

      <h2>Set up your chess set</h2>
      <p class="muted">
        Every chess set looks a bit different. Two photos of the starting position teach the recogniser what yours looks like. Put the pieces
        in the starting position, take setup photo 1 from White's side and setup photo 2 from Black's side. Tap the corners and check a1
        for each photo. Nothing leaves this phone.
      </p>
      <p>{hasSet ? 'Your chess set is set up on this phone.' : setupPhotos.length === 1 ? 'Setup photo 1 of 2 done.' : 'Not set up yet.'}</p>
      <div class="cam-actions">
        <button class="btn tinted" disabled={!ordered || !!working} onClick={addSetupPhoto}>
          {`Use as setup photo ${setupPhotos.length + 1} of 2`}
        </button>
        {hasSet && (
          <button class="btn danger" disabled={!!working} onClick={removeSet}>
            Forget set
          </button>
        )}
      </div>

      <h2>Describe the photo</h2>
      <div class="cam-field">
        <div class="cam-label-t">Camera height</div>
        <div class="segmented">
          {HEIGHTS.map(([k, label]) => (
            <button key={k} class={height === k ? 'on' : ''} onClick={() => setHeight(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div class="cam-field">
        <div class="cam-label-t">Camera on the side of</div>
        <div class="segmented">
          {SIDES.map(([k, label]) => (
            <button key={k} class={side === k ? 'on' : ''} onClick={() => setSide(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div class="cam-field">
        <div class="cam-label-t">Pieces on the board</div>
        <div class="segmented">
          {POSITIONS.map(([k, label]) => (
            <button key={k} class={position === k ? 'on' : ''} onClick={() => setPosition(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div class="cam-field">
        <div class="cam-label-t">Note (optional)</div>
        <input
          class="cam-input"
          type="text"
          placeholder="For example: evening, lamp light"
          value={note}
          onInput={(e) => setNote((e.currentTarget as HTMLInputElement).value)}
        />
      </div>
      <button class="btn primary large" disabled={!ordered || !position || busy} onClick={save}>
        Save photo
      </button>
      {ordered && !position && <p class="muted">Choose what is on the board to save the photo.</p>}
      {message && <p class="notice">{message}</p>}

      <h2>Photos to take</h2>
      <p class="muted">
        The goal is a camera that reads the board from wherever you put the phone. Each photo helps it learn. A good first set, about 30
        photos:
      </p>
      <ul class="cam-list">
        <li>Starting position from each height: overhead, high, medium and low.</li>
        <li>From White's side, Black's side, the left, the right and a corner.</li>
        <li>Daylight, lamp light in the evening, and with shadows across the board.</li>
        <li>An empty board from two or three angles.</li>
        <li>A few positions from the middle of a game ("Other"), so pieces stand on every kind of square.</li>
      </ul>

      <h2>Your photos</h2>
      <p>
        {count === 0 ? 'No photos saved yet.' : `${count} photo${count === 1 ? '' : 's'} saved on this phone.`} They stay on this phone
        until you export them.
      </p>
      <div class="cam-actions">
        <button class="btn tinted" disabled={count === 0 || busy} onClick={exportAll}>
          Export photos
        </button>
        <button class="btn danger" disabled={count === 0 || busy} onClick={removeAll}>
          Delete all
        </button>
      </div>
    </SubPage>
  );
}
