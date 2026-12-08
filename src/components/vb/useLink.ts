import { useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import type { HostMsg, LinkState, TrackerMsg } from '../../volleyball/link.ts';
import type { TrackRecord } from '../../volleyball/track.ts';

// The scorebook laptop and the action tracker talk directly (WebRTC through PeerJS's free pairing server):
// internet is needed only to find each other; gym Wi-Fi or a phone hotspot is enough (Ben, 2026-12-08).
// Messages are JSON strings; anything unexpected is ignored.

const PREFIX = 'bball-scorebook-vb-';
/** Pairing server: PeerJS's free cloud server, unless this browser names another (used for local tests). */
const server = (): ConstructorParameters<typeof Peer>[1] | undefined => {
  try { const v = localStorage.getItem('vb-link-server'); return v ? JSON.parse(v) : undefined; } catch { return undefined; }
};
export type LinkStatus = 'off' | 'starting' | 'waiting' | 'connected' | 'error';
const parse = <T,>(raw: unknown): T | null => { try { return typeof raw === 'string' ? JSON.parse(raw) as T : null; } catch { return null; } };
const errText = (e: { type?: string; message?: string }) =>
  e.type === 'unavailable-id' ? 'That code is already open on another device. Close it there, or make a new code.'
  : e.type === 'peer-unavailable' ? 'No scorebook is open with that code. Check the code on the scorebook laptop.'
  : e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'socket-closed' ? 'No internet connection to pair the devices. Check the Wi-Fi or hotspot.'
  : e.type === 'browser-incompatible' ? 'This browser cannot link devices.'
  : e.message || 'The link stopped.';

/** Scorebook side: opens a room with `code`, sends `state` to every tracker, and passes tracker data to `onTrack`. */
export function useHostLink(code: string | null, state: LinkState | null, onTrack: (d: TrackRecord) => void) {
  const [status, setStatus] = useState<LinkStatus>('off');
  const [error, setError] = useState('');
  const [pts, setPts] = useState<number | null>(null);
  const conns = useRef<DataConnection[]>([]);
  const last = useRef(state), cb = useRef(onTrack);
  last.current = state; cb.current = onTrack;
  useEffect(() => {
    if (!code) { setStatus('off'); return; }
    let dead = false, peer: Peer | null = null, retry = 0;
    const start = () => {
      if (dead) return;
      setStatus('starting'); setError('');
      peer = new Peer(PREFIX + code, server() ?? {});
      peer.on('open', () => { if (!dead) setStatus(conns.current.some(c => c.open) ? 'connected' : 'waiting'); });
      peer.on('connection', c => {
        c.on('open', () => {
          conns.current = [...conns.current.filter(x => x.open && x !== c), c];
          if (last.current) c.send(JSON.stringify(last.current));
          if (!dead) setStatus('connected');
        });
        c.on('data', raw => {
          const msg = parse<TrackerMsg>(raw);
          if (msg?.k === 'track' && msg.v === 1 && msg.data && Array.isArray(msg.data.sets)) {
            cb.current(msg.data);
            const n = msg.data.sets.reduce((a, s) => a + s.events.filter(e => e.t === 'pt').length, 0);
            setPts(n);
            c.send(JSON.stringify({ k: 'got', pts: n } satisfies HostMsg));
          }
        });
        c.on('close', () => { conns.current = conns.current.filter(x => x !== c && x.open); if (!dead) setStatus(conns.current.length ? 'connected' : 'waiting'); });
      });
      peer.on('disconnected', () => { if (!dead && peer && !peer.destroyed) peer.reconnect(); });
      peer.on('error', e => {
        if (dead) return;
        setError(errText(e)); setStatus('error');
        if (e.type !== 'unavailable-id' && e.type !== 'browser-incompatible') {
          peer?.destroy(); clearTimeout(retry); retry = window.setTimeout(start, 5000);
        }
      });
    };
    start();
    return () => { dead = true; clearTimeout(retry); conns.current = []; peer?.destroy(); };
  }, [code]);
  useEffect(() => {
    if (!state) return;
    const msg = JSON.stringify(state);
    conns.current.filter(c => c.open).forEach(c => c.send(msg));
  }, [state]);
  return { status, error, pts, trackers: conns.current.filter(c => c.open).length };
}

/** Tracker side: joins the scorebook's room, receives its state, and sends the tracker's data whenever it changes. */
export function useTrackerLink(code: string | null, data: TrackRecord | null, onState: (s: LinkState) => void) {
  const [status, setStatus] = useState<LinkStatus>('off');
  const [error, setError] = useState('');
  const [got, setGot] = useState<number | null>(null);
  const conn = useRef<DataConnection | null>(null);
  const last = useRef(data), cb = useRef(onState);
  last.current = data; cb.current = onState;
  useEffect(() => {
    if (!code) { setStatus('off'); return; }
    let dead = false, peer: Peer | null = null, retry = 0;
    const join = () => {
      if (dead || !peer || peer.destroyed || !peer.open) return;
      const c = peer.connect(PREFIX + code, { reliable: true });
      conn.current = c;
      c.on('open', () => {
        if (dead) return;
        setStatus('connected'); setError('');
        if (last.current) c.send(JSON.stringify({ k: 'track', v: 1, data: last.current } satisfies TrackerMsg));
      });
      c.on('data', raw => {
        const msg = parse<HostMsg>(raw);
        if (msg?.k === 'state' && msg.v === 1) cb.current(msg);
        if (msg?.k === 'got') setGot(msg.pts);
      });
      c.on('close', () => { if (dead) return; setStatus('starting'); clearTimeout(retry); retry = window.setTimeout(join, 3000); });
    };
    const start = () => {
      if (dead) return;
      setStatus('starting'); setError('');
      peer = server() ? new Peer(server()!) : new Peer();
      peer.on('open', join);
      peer.on('disconnected', () => { if (!dead && peer && !peer.destroyed) peer.reconnect(); });
      peer.on('error', e => {
        if (dead) return;
        setError(errText(e)); setStatus('error');
        clearTimeout(retry);
        if (e.type === 'peer-unavailable') retry = window.setTimeout(join, 4000);
        else if (e.type !== 'browser-incompatible') { peer?.destroy(); retry = window.setTimeout(start, 5000); }
      });
    };
    start();
    return () => { dead = true; clearTimeout(retry); conn.current?.close(); conn.current = null; peer?.destroy(); };
  }, [code]);
  // Send the tracker's data after every change (a short pause groups quick taps).
  const json = data ? JSON.stringify(data) : '';
  useEffect(() => {
    if (!json || status !== 'connected') return;
    const t = setTimeout(() => { if (conn.current?.open) conn.current.send(JSON.stringify({ k: 'track', v: 1, data: JSON.parse(json) })); }, 600);
    return () => clearTimeout(t);
  }, [json, status]);
  return { status, error, got };
}
