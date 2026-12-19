import { DurableObject } from 'cloudflare:workers';
import { create, apply, expire, waiting, turn } from '../src/online/match';

const id = /^[a-f0-9]{32}$/;
export default {
  fetch(request, env) {
    const room = new URL(request.url).pathname.slice(1);
    if (
      request.headers.get('Origin') !== env.APP_ORIGIN ||
      request.headers.get('Upgrade') !== 'websocket' ||
      !id.test(room)
    )
      return new Response('Invalid room request', { status: 403 });
    return env.ROOMS.getByName(room).fetch(request);
  },
};
const day = 86400000;
export class Room extends DurableObject {
  fetch() {
    if (this.ctx.getWebSockets().length >= 12) return new Response('Busy', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  get data() {
    return this.ctx.storage.kv.get('room');
  }
  save(d) {
    this.ctx.storage.kv.put('room', d);
    const s = d.game;
    const deadline = s.base && !waiting(s) && s.result === '*' ? s.since + s.clock[turn(s)] : Infinity;
    this.ctx.storage.setAlarm(Math.min(d.until, deadline));
  }
  // Each socket has a private seat key. Only the public match is broadcast.
  send(ws, d, error) {
    const key = ws.deserializeAttachment();
    const side = key && Object.keys(d.keys).find((c) => d.keys[c] === key);
    if (!side) return;
    const opponent = this.ctx
      .getWebSockets()
      .some(
        (peer) =>
          peer.readyState === 1 &&
          peer.deserializeAttachment() === d.keys[side === 'white' ? 'black' : 'white'] &&
          !!peer.deserializeAttachment(),
      );
    ws.send(JSON.stringify({ game: d.game, version: d.version, side, opponent, now: Date.now(), error }));
  }
  publish(d) {
    for (const ws of this.ctx.getWebSockets()) if (ws.readyState === 1) this.send(ws, d);
  }
  webSocketMessage(ws, raw) {
    const now = Date.now();
    const d = this.data;
    if (typeof raw !== 'string' || raw.length > 1024) return ws.close(4000, 'Bad request');
    let a;
    try {
      a = JSON.parse(raw);
    } catch {
      return ws.close(4000, 'Bad request');
    }
    if (!a || typeof a.type !== 'string') return ws.close(4000, 'Bad request');
    if (d && d.until <= now) return this.remove();
    if (d) this.checkClock(d, now);
    const key = ws.deserializeAttachment();
    if (!key) {
      if (typeof a.key !== 'string' || !id.test(a.key)) return ws.close(4000, 'Invalid player');
      if (!d && a.type !== 'create') return ws.close(4000, 'This invitation has expired or is invalid.');
      try {
        if (!d) {
          const side =
            a.side === 'random' ? (crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'white' : 'black') : a.side;
          const game = create(a.name, side, a.base, a.increment, now);
          const room = { game, keys: { [side]: a.key }, version: 1, until: now + 900000 };
          ws.serializeAttachment(a.key);
          this.save(room);
          return this.publish(room);
        }
        if (!Object.values(d.keys).includes(a.key)) {
          if (!waiting(d.game)) return ws.close(4000, 'Both seats are taken. Open the original browser to reconnect.');
          if (a.type === 'peek') return ws.send(JSON.stringify({ preview: d.game }));
          if (a.type !== 'join') return ws.close(4000, 'Invalid invitation');
          const side = d.game.names.white ? 'black' : 'white';
          d.game = apply(d.game, side, a, now);
          d.keys[side] = a.key;
          d.version++;
          d.until = now + day;
          this.save(d);
        }
        ws.serializeAttachment(a.key);
        return this.publish(d);
      } catch {
        return ws.close(4000, 'Check your name and game settings.');
      }
    }
    if (!d) return ws.close(4000, 'Room expired');
    const side = Object.keys(d.keys).find((c) => d.keys[c] === key);
    if (!side) return ws.close(4000, 'Unknown seat');
    if (a.type === 'ping') return this.send(ws, d);
    if (a.type === 'cancel' && waiting(d.game)) return this.remove();
    if (a.version !== d.version) return this.send(ws, d, 'Position changed. Please try again.');
    try {
      const next = apply(d.game, side, a, now);
      if (next.round !== d.game.round) d.keys = { white: d.keys.black, black: d.keys.white };
      d.game = next;
    } catch {
      return this.send(ws, d, 'Action could not be played.');
    }
    d.version++;
    d.until = now + day;
    this.save(d);
    this.publish(d);
  }
  checkClock(d, now) {
    const next = expire(d.game, now);
    if (next === d.game) return false;
    d.game = next;
    d.version++;
    d.until = now + day;
    this.save(d);
    this.publish(d);
    return true;
  }
  webSocketClose(ws, code, reason) {
    ws.close(code === 1000 ? 1000 : 4001, reason);
    const d = this.data;
    if (d) this.publish(d);
  }
  webSocketError(ws) {
    ws.close(4001, 'Reconnect');
  }
  async remove() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4000, 'This room has closed.');
    await this.ctx.storage.deleteAll();
  }
  alarm() {
    const d = this.data;
    if (!d || Date.now() >= d.until) return this.remove();
    if (!this.checkClock(d, Date.now())) this.save(d);
  }
}
