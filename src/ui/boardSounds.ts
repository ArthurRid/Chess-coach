import start from './sounds/start.wav?inline';
import white from './sounds/white.wav?inline';
import black from './sounds/black.wav?inline';
import capture from './sounds/capture.wav?inline';
import check from './sounds/check.wav?inline';

const clips = { start, white, black, capture, check };
type Clip = keyof typeof clips;
const preference = 'chess-coach.boardSounds';
let enabled = true;
try {
  enabled = localStorage.getItem(preference) !== 'off';
} catch { /* Storage is optional. */ }

export const soundsEnabled = () => enabled;
export function setSoundsEnabled(value: boolean) {
  enabled = value;
  try {
    localStorage.setItem(preference, value ? 'on' : 'off');
  } catch { /* Keep this session's choice. */ }
}

let context: AudioContext | undefined;
const buffers = new Map<Clip, Promise<AudioBuffer>>();

// Unlock in the gesture itself, before IndexedDB or the board's deferred move callback.
export function prepareSounds() {
  if (!enabled) return;
  try {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    if (context.state !== 'running') void context.resume().catch(() => {});
    for (const key of Object.keys(clips) as Clip[]) {
      if (buffers.has(key)) continue;
      const bytes = Uint8Array.from(atob(clips[key].split(',')[1]), c => c.charCodeAt(0));
      const decoded = context.decodeAudioData(bytes.buffer);
      buffers.set(key, decoded);
      void decoded.catch(() => buffers.delete(key));
    }
  } catch { /* An unavailable audio device must never block a move. */ }
}

function play(key: Clip, rate = 1, delay = 0) {
  if (!enabled) return;
  prepareSounds();
  const ctx = context;
  const buffer = buffers.get(key);
  if (!ctx || !buffer) return;
  void buffer.then(data => {
    if (!enabled || ctx.state !== 'running') return;
    const source = ctx.createBufferSource();
    source.buffer = data;
    source.playbackRate.value = rate;
    source.connect(ctx.destination);
    source.start(ctx.currentTime + delay);
  }).catch(() => {});
}

export const playStart = () => play('start');
export const playEnd = (delay = 0) => play('start', 0.78, delay);

export function moveCue(san: string, side: 'white' | 'black') {
  if (san.endsWith('#')) return 'mate';
  if (san.endsWith('+')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('=')) return 'promotion';
  if (san.includes('x')) return 'capture';
  return side;
}

export function playMove(san: string, side: 'white' | 'black', ended = false, delay = 0) {
  const cue = moveCue(san, side);
  if (cue === 'mate') {
    play('check', 1, delay);
    playEnd(delay + 0.15);
    return;
  }
  if (cue === 'castle') {
    play(side, 1, delay);
    play(side === 'white' ? 'black' : 'white', 1, delay + 0.114);
  } else if (cue === 'promotion') {
    play(san.includes('x') ? 'capture' : side, 1.22, delay);
  } else {
    play(cue, 1, delay);
  }
  if (ended) playEnd(delay + 0.23);
}
