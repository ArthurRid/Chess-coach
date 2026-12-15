/**
 * Camera test (Stage 2, step 1). Shows the live camera, lets the owner tap the
 * four board corners, draws the 64-square grid over the board, and saves
 * training photos on this device. Nothing leaves the phone unless the owner
 * exports the photos.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { boardCorners, boardToImage, gridLines, project, type Point } from '../../input/camera/geometry';
import { deleteAllPhotos, listPhotos, savePhoto } from '../../input/camera/photoStore';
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

  function onDown(e: PointerEvent) {
    const p = toFraction(e);
    if (!p) return;
    const i = nearest(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (i !== null) {
      setDragging(i);
    } else if (corners.length < 4) {
      setCorners([...corners, p]);
      setDragging(corners.length);
    } else {
      return;
    }
    setLoupeAt(p);
    requestAnimationFrame(() => drawLoupe(p));
  }

  /** Draws a magnified view of the camera around point p, so corners can be placed precisely under a finger. */
  function drawLoupe(p: Point) {
    const v = video.current;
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
  }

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

  async function save() {
    const v = video.current;
    if (!v || !size || !ordered || !position) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = size.w;
      canvas.height = size.h;
      canvas.getContext('2d')!.drawImage(v, 0, 0, size.w, size.h);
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
      setMessage('Photo saved on this phone. Choose what is on the board again before the next photo.');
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
        Point the phone at your board, then tap its four outer corners (where the 64 squares end, not the wooden edge). Drag a corner to
        fine-tune it; a magnifier shows exactly where it sits. The grid should sit exactly on the squares.
      </p>
      {error ? (
        <p class="notice warn">{error}</p>
      ) : (
        <div class="cam-frame" ref={frame} style={{ aspectRatio: aspect }}>
          <video ref={video} playsInline muted autoPlay />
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
              {labels.map(([name, p]) => (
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
      </div>
      {ready && <p class="muted">Check that a1 is on White's left-hand corner. If not, tap "Turn grid".</p>}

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
