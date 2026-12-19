import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlayerColor } from '../core/game/model';
import type { Match } from './match';

export const endpoint = import.meta.env.VITE_ROOM_URL as string | undefined;
export const randomId = () => crypto.randomUUID().replaceAll('-', '');
export const resumeKey = 'chess-coach.last-room';
type Snapshot = {
  game: Match;
  side: PlayerColor;
  version: number;
  opponent: boolean;
  now: number;
  error?: string;
  received: number;
};
type Command = Record<string, unknown>;

export function useRoom(id: string) {
  const [state, setState] = useState<Snapshot>();
  const [preview, setPreview] = useState<Match>();
  const [online, setOnline] = useState(false);
  const [closed, setClosed] = useState('');
  const socket = useRef<WebSocket | undefined>(undefined);
  const seat = useRef('');
  const [pending, setPending] = useState(false);
  const key = 'seat.' + id;
  const draft = 'create.' + id;
  useEffect(() => {
    if (!endpoint || !/^[a-f0-9]{32}$/.test(id)) {
      setClosed('This link is unavailable.');
      return;
    }
    let stopped = false,
      attempt = 0,
      last = 0,
      retry = 0,
      version = 0;
    const secret = localStorage.getItem(key) || randomId();
    seat.current = secret;
    function connect() {
      const ws = new WebSocket(endpoint + '/' + id);
      socket.current = ws;
      last = Date.now();
      ws.onopen = () => {
        const settings = sessionStorage.getItem(draft);
        ws.send(
          JSON.stringify(
            settings ? { ...JSON.parse(settings), type: 'create', key: secret } : { type: 'peek', key: secret },
          ),
        );
      };
      ws.onmessage = (e) => {
        if (stopped || socket.current !== ws) return;
        last = Date.now();
        attempt = 0;
        const data = JSON.parse(e.data);
        setOnline(true);
        if (data.preview) {
          setPreview(data.preview);
          return;
        }
        localStorage.setItem(key, secret);
        localStorage.setItem(resumeKey, id);
        sessionStorage.removeItem(draft);
        setPreview(undefined);
        if (version !== data.version || data.error) setPending(false);
        version = data.version;
        setState({ ...data, received: Date.now() });
      };
      ws.onclose = (e) => {
        if (stopped || socket.current !== ws) return;
        setOnline(false);
        version = 0;
        setPending(false);
        if (e.code === 4000) {
          stopped = true;
          if (localStorage.getItem(resumeKey) === id) localStorage.removeItem(resumeKey);
          localStorage.removeItem(key);
          sessionStorage.removeItem(draft);
          setClosed(e.reason);
          return;
        }
        retry = window.setTimeout(connect, Math.min(8000, 500 * 2 ** attempt++));
      };
    }
    function heartbeat() {
      const ws = socket.current;
      if (stopped || !ws || ws.readyState > 1) return;
      if (Date.now() - last > 16000) {
        ws.close();
        setOnline(false);
        setPending(false);
        version = 0;
        connect();
      } else if (ws.readyState === 1 && localStorage.getItem(key)) ws.send('{"type":"ping"}');
    }
    connect();
    const timer = setInterval(heartbeat, 6000);
    document.addEventListener('visibilitychange', heartbeat);
    window.addEventListener('online', heartbeat);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(timer);
      socket.current?.close();
      document.removeEventListener('visibilitychange', heartbeat);
      window.removeEventListener('online', heartbeat);
    };
  }, [id]);
  function send(type: string, extra: Command = {}) {
    if (socket.current?.readyState !== 1 || !online || pending) return;
    if (type === 'join') localStorage.setItem(key, seat.current);
    setPending(true);
    socket.current.send(
      JSON.stringify({
        type,
        version: state?.version,
        ...extra,
        ...(type === 'join' ? { key: localStorage.getItem(key) } : {}),
      }),
    );
  }
  return { state, preview, closed, online, send, pending };
}
