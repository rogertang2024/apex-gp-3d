import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import {
  generateRoomCode,
  isNetMessage,
  MAX_ONLINE_PLAYERS,
  NetMessage,
  NetPlayerInfo,
  NetRaceSettings,
  roomCodeToPeerId,
} from './protocol';
import type { CarCustomization } from '../types';

export type NetRole = 'host' | 'client';

export interface NetSessionCallbacks {
  onLobbyChanged: (players: NetPlayerInfo[], settings: NetRaceSettings | null) => void;
  onRaceStart: (players: NetPlayerInfo[], settings: NetRaceSettings, raceId: number) => void;
  onRemoteState: (peerId: string, packed: number[]) => void;
  onAiState: (cars: number[][]) => void;
  onRemoteFinished: (peerId: string, prog: number, timeSec: number) => void;
  onPlayerLeft: (peerId: string, name: string) => void;
  onRaceEnded: () => void;
  onStatus: (text: string, isError?: boolean) => void;
  onDisconnected: (reason: string) => void;
}

export interface LocalPlayerProfile {
  name: string;
  carId: string;
  customization: CarCustomization;
}

let peerModulePromise: Promise<typeof import('peerjs')> | null = null;
function loadPeerCtor(): Promise<typeof Peer> {
  if (!peerModulePromise) {
    peerModulePromise = import('peerjs');
  }
  return peerModulePromise.then((m) => m.default);
}

/**
 * Star-topology online session over WebRTC (PeerJS).
 * The host owns the room code, the lobby, the AI cars, and relays every player's car state to the others.
 * The free public PeerJS broker is used only to introduce browsers; race data flows peer-to-peer.
 */
export class NetSession {
  public role: NetRole | null = null;
  public roomCode = '';
  public localId = '';
  public players: NetPlayerInfo[] = [];
  public settings: NetRaceSettings | null = null;
  public raceInProgress = false;

  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  private cb: NetSessionCallbacks;
  private profile: LocalPlayerProfile;
  private raceCounter = 0;
  private closedByUser = false;

  constructor(profile: LocalPlayerProfile, callbacks: NetSessionCallbacks) {
    this.profile = profile;
    this.cb = callbacks;
  }

  get isHost(): boolean {
    return this.role === 'host';
  }

  get isActive(): boolean {
    return this.role !== null;
  }

  updateProfile(profile: LocalPlayerProfile): void {
    this.profile = profile;
    if (this.isHost) {
      const me = this.players.find((p) => p.peerId === this.localId);
      if (me) {
        me.name = profile.name;
        me.carId = profile.carId;
        me.customization = profile.customization;
        this.broadcastLobby();
      }
    } else if (this.hostConn?.open) {
      this.sendToHost({ type: 'hello', ...profile });
    }
  }

  /** Creates a room. Retries with a new code if the random one is already taken. */
  host(settings: NetRaceSettings, attempt = 0): void {
    this.closedByUser = false;
    this.role = 'host';
    this.settings = settings;
    this.roomCode = generateRoomCode();
    this.cb.onStatus('Creating room…');

    void loadPeerCtor()
      .then((PeerCtor) => {
        if (this.closedByUser || this.role !== 'host') return;
        const peer = new PeerCtor(roomCodeToPeerId(this.roomCode), { debug: 0 });
        this.peer = peer;

        peer.on('open', (id) => {
          this.localId = id;
          this.players = [{ peerId: id, name: this.profile.name, carId: this.profile.carId, customization: this.profile.customization, index: 0 }];
          this.cb.onStatus(`Room ready. Share code ${this.roomCode} with your friends.`);
          this.cb.onLobbyChanged(this.players, this.settings);
        });

        peer.on('connection', (conn) => this.acceptClient(conn));

        peer.on('error', (err: Error & { type?: string }) => {
          if (err.type === 'unavailable-id' && attempt < 4) {
            peer.destroy();
            this.host(settings, attempt + 1);
            return;
          }
          this.cb.onStatus(describePeerError(err), true);
        });

        peer.on('disconnected', () => {
          // Lost the broker; existing peer links keep working, but new friends cannot join until it reconnects.
          if (!this.closedByUser && !peer.destroyed) peer.reconnect();
        });
      })
      .catch(() => {
        this.cb.onStatus('Failed to load multiplayer module.', true);
      });
  }

  /** Joins a friend's room by code. */
  join(code: string): void {
    this.closedByUser = false;
    this.role = 'client';
    this.roomCode = code;
    this.cb.onStatus(`Connecting to room ${code}…`);

    void loadPeerCtor()
      .then((PeerCtor) => {
        if (this.closedByUser || this.role !== 'client') return;
        const peer = new PeerCtor({ debug: 0 });
        this.peer = peer;

        peer.on('open', (id) => {
          this.localId = id;
          const conn = peer.connect(roomCodeToPeerId(code), { reliable: true });
          this.hostConn = conn;

          const timeout = window.setTimeout(() => {
            if (!conn.open) {
              this.cb.onStatus(`Could not reach room ${code}. Check the code and that the host is still in the lobby.`, true);
              this.leave();
            }
          }, 12000);

          conn.on('open', () => {
            window.clearTimeout(timeout);
            this.cb.onStatus(`Connected to room ${code}. Waiting for the host to start…`);
            this.sendToHost({ type: 'hello', ...this.profile });
          });
          conn.on('data', (data) => this.handleFromHost(data));
          conn.on('close', () => {
            if (!this.closedByUser) {
              this.cb.onDisconnected('The host left the room.');
              this.leave();
            }
          });
          conn.on('error', () => {
            this.cb.onStatus('Connection error with the host.', true);
          });
        });

        peer.on('error', (err: Error & { type?: string }) => {
          if (err.type === 'peer-unavailable') {
            this.cb.onStatus(`Room ${code} not found. Check the code with your friend.`, true);
            this.leave();
            return;
          }
          this.cb.onStatus(describePeerError(err), true);
        });
      })
      .catch(() => {
        this.cb.onStatus('Failed to load multiplayer module.', true);
      });
  }

  leave(): void {
    this.closedByUser = true;
    if (this.isHost) {
      for (const c of this.clientConns.values()) {
        try {
          c.close();
        } catch {
          /* already closed */
        }
      }
    }
    this.clientConns.clear();
    try {
      this.hostConn?.close();
    } catch {
      /* already closed */
    }
    this.hostConn = null;
    this.peer?.destroy();
    this.peer = null;
    this.role = null;
    this.players = [];
    this.settings = null;
    this.raceInProgress = false;
    this.roomCode = '';
  }

  // ---------------- Host ----------------

  setSettings(settings: NetRaceSettings): void {
    if (!this.isHost) return;
    this.settings = settings;
    this.broadcastLobby();
  }

  startRace(): void {
    if (!this.isHost || !this.settings) return;
    this.raceInProgress = true;
    this.raceCounter += 1;
    const msg: NetMessage = { type: 'start', players: this.players, settings: this.settings, raceId: this.raceCounter };
    this.broadcast(msg);
    this.cb.onRaceStart(this.players, this.settings, this.raceCounter);
  }

  endRace(): void {
    if (!this.isHost) return;
    this.raceInProgress = false;
    this.broadcast({ type: 'end' });
    this.broadcastLobby();
  }

  sendAi(cars: number[][]): void {
    if (!this.isHost || this.clientConns.size === 0) return;
    this.broadcast({ type: 'ai', cars }, undefined, false);
  }

  private acceptClient(conn: DataConnection): void {
    conn.on('open', () => {
      if (this.players.length >= MAX_ONLINE_PLAYERS) {
        conn.send({ type: 'kick', reason: `Room is full (max ${MAX_ONLINE_PLAYERS} players).` } satisfies NetMessage);
        window.setTimeout(() => conn.close(), 300);
        return;
      }
      if (this.raceInProgress) {
        conn.send({ type: 'kick', reason: 'A race is already running. Try again when it ends.' } satisfies NetMessage);
        window.setTimeout(() => conn.close(), 300);
        return;
      }
      this.clientConns.set(conn.peer, conn);
    });

    conn.on('data', (data) => this.handleFromClient(conn.peer, data));

    conn.on('close', () => {
      if (!this.clientConns.has(conn.peer)) return;
      this.clientConns.delete(conn.peer);
      const leaving = this.players.find((p) => p.peerId === conn.peer);
      this.players = this.players.filter((p) => p.peerId !== conn.peer);
      // Keep join order indices compact for the next race's grid.
      this.players.forEach((p, i) => (p.index = i));
      if (leaving) this.cb.onPlayerLeft(leaving.peerId, leaving.name);
      this.broadcastLobby();
      this.cb.onLobbyChanged(this.players, this.settings);
    });
  }

  private handleFromClient(peerId: string, data: unknown): void {
    if (!isNetMessage(data)) return;
    switch (data.type) {
      case 'hello': {
        const existing = this.players.find((p) => p.peerId === peerId);
        if (existing) {
          existing.name = data.name;
          existing.carId = data.carId;
          existing.customization = data.customization;
        } else {
          this.players.push({ peerId, name: data.name, carId: data.carId, customization: data.customization, index: this.players.length });
        }
        this.broadcastLobby();
        this.cb.onLobbyChanged(this.players, this.settings);
        break;
      }
      case 'state':
        // Relay to every other client and apply locally.
        this.broadcast({ type: 'state', id: peerId, s: data.s }, peerId, false);
        this.cb.onRemoteState(peerId, data.s);
        break;
      case 'finished':
        this.broadcast({ type: 'finished', id: peerId, prog: data.prog, timeSec: data.timeSec }, peerId);
        this.cb.onRemoteFinished(peerId, data.prog, data.timeSec);
        break;
      default:
        break;
    }
  }

  private broadcastLobby(): void {
    if (!this.isHost || !this.settings) return;
    this.broadcast({ type: 'lobby', players: this.players, settings: this.settings, started: this.raceInProgress });
  }

  private broadcast(msg: NetMessage, exceptPeer?: string, reliableOnly = true): void {
    for (const [id, c] of this.clientConns) {
      if (id === exceptPeer || !c.open) continue;
      // High-rate snapshots: skip if the channel is backed up so we never build latency.
      if (!reliableOnly && c.dataChannel && c.dataChannel.bufferedAmount > 64 * 1024) continue;
      c.send(msg);
    }
  }

  // ---------------- Client ----------------

  private handleFromHost(data: unknown): void {
    if (!isNetMessage(data)) return;
    switch (data.type) {
      case 'lobby':
        this.players = data.players;
        this.settings = data.settings;
        this.raceInProgress = data.started;
        this.cb.onLobbyChanged(this.players, this.settings);
        break;
      case 'start':
        this.players = data.players;
        this.settings = data.settings;
        this.raceInProgress = true;
        this.cb.onRaceStart(data.players, data.settings, data.raceId);
        break;
      case 'state':
        this.cb.onRemoteState(data.id, data.s);
        break;
      case 'ai':
        this.cb.onAiState(data.cars);
        break;
      case 'finished':
        this.cb.onRemoteFinished(data.id, data.prog, data.timeSec);
        break;
      case 'end':
        this.raceInProgress = false;
        this.cb.onRaceEnded();
        break;
      case 'kick':
        this.cb.onStatus(data.reason, true);
        this.closedByUser = true;
        this.leave();
        break;
      default:
        break;
    }
  }

  // ---------------- Both ----------------

  /** Sends this player's car snapshot (client -> host, or host -> everyone). */
  sendLocalState(packed: number[]): void {
    if (this.isHost) {
      this.broadcast({ type: 'state', id: this.localId, s: packed }, undefined, false);
    } else {
      const dc = this.hostConn?.dataChannel;
      if (dc && dc.bufferedAmount > 64 * 1024) return;
      this.sendToHost({ type: 'state', id: this.localId, s: packed });
    }
  }

  sendFinished(prog: number, timeSec: number): void {
    if (this.isHost) {
      this.broadcast({ type: 'finished', id: this.localId, prog, timeSec });
    } else {
      this.sendToHost({ type: 'finished', id: this.localId, prog, timeSec });
    }
  }

  private sendToHost(msg: NetMessage): void {
    if (this.hostConn?.open) this.hostConn.send(msg);
  }
}

function describePeerError(err: Error & { type?: string }): string {
  switch (err.type) {
    case 'browser-incompatible':
      return 'Your browser does not support WebRTC multiplayer. Try Chrome, Edge, or Firefox.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Could not reach the matchmaking service. Check your internet connection and try again.';
    case 'unavailable-id':
      return 'Could not create a unique room code. Please try again.';
    default:
      return `Multiplayer error: ${err.message || err.type || 'unknown'}`;
  }
}
