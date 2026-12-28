import type { CarCustomization, DifficultyLevel, TimeOfDay, WeatherType } from '../types';

/** Max humans in one online race (host + 3 friends). */
export const MAX_ONLINE_PLAYERS = 4;
/** Max total cars on the grid (humans + AI). */
export const MAX_GRID_CARS = 20;
/** Prefix so our room ids never collide with other apps on the public PeerJS broker. */
export const PEER_ID_PREFIX = 'apexgp-f1-room-';
/** Network send rate for car snapshots. */
export const NET_SEND_HZ = 20;

// Unambiguous characters only (no 0/O, 1/I/L) so codes are easy to read out loud.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(rand: () => number = Math.random, length = 5): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  }
  return code;
}

/** Normalises user-typed codes ("ab c2d" -> "ABC2D"); returns null if invalid. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4 || code.length > 8) return null;
  for (const ch of code) {
    if (!CODE_ALPHABET.includes(ch)) return null;
  }
  return code;
}

export function roomCodeToPeerId(code: string): string {
  return `${PEER_ID_PREFIX}${code}`;
}

export interface NetPlayerInfo {
  peerId: string;
  name: string;
  carId: string;
  customization: CarCustomization;
  /** 0 = host; order players joined. */
  index: number;
}

export interface NetRaceSettings {
  circuitId: string;
  laps: number;
  aiCount: number;
  difficulty: DifficultyLevel;
  weather: WeatherType;
  timeOfDay: TimeOfDay;
}

/** Caps AI so humans + AI never exceed the grid. */
export function clampAiCountForPlayers(requestedAi: number, playerCount: number): number {
  const maxAi = Math.max(0, MAX_GRID_CARS - playerCount);
  return Math.max(0, Math.min(Math.floor(requestedAi), maxAi));
}

/**
 * Grid slot for a human. AI occupy slots 0..aiCount-1 (front of the grid, same as single player),
 * humans line up behind them in join order so nobody spawns on top of anyone else.
 */
export function gridSlotForPlayer(playerIndex: number, aiCount: number): number {
  return aiCount + playerIndex;
}

/** Compact car snapshot sent ~20 times per second. */
export interface CarSnapshot {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  /** Signed forward speed in m/s (negative when reversing). */
  speed: number;
  /** Total track progress in samples (used for race positions). */
  prog: number;
  lap: number;
  /** Steering angle (radians) for wheel visuals. */
  steer: number;
  /** Localized 3D visual damage states (0..1). */
  frontDmg?: number;
  rearDmg?: number;
  bodyDmg?: number;
  /** Tire health (0..100) for remote visual rubber wear & deflation. */
  tireWear?: number;
  /** True when the player is being towed by the recovery tow truck. */
  towed?: boolean;
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Packs a snapshot into a flat array (≈60% smaller than JSON objects). */
export function packSnapshot(s: CarSnapshot): number[] {
  return [
    round3(s.px), round3(s.py), round3(s.pz),
    round3(s.qx), round3(s.qy), round3(s.qz), round3(s.qw),
    round3(s.speed), round3(s.prog), s.lap, round3(s.steer),
    round3(s.frontDmg ?? 0), round3(s.rearDmg ?? 0), round3(s.bodyDmg ?? 0),
    Math.round(s.tireWear ?? 100), s.towed ? 1 : 0,
  ];
}

export function unpackSnapshot(a: unknown): CarSnapshot | null {
  if (!Array.isArray(a) || a.length < 11) return null;
  for (let i = 0; i < 11; i++) {
    if (typeof a[i] !== 'number' || !Number.isFinite(a[i])) return null;
  }
  const optNum = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return {
    px: a[0], py: a[1], pz: a[2],
    qx: a[3], qy: a[4], qz: a[5], qw: a[6],
    speed: a[7], prog: a[8], lap: a[9], steer: a[10],
    frontDmg: optNum(a[11]),
    rearDmg: optNum(a[12]),
    bodyDmg: optNum(a[13]),
    tireWear: optNum(a[14], 100),
    towed: optNum(a[15]) > 0.5,
  };
}

export type NetMessage =
  | { type: 'hello'; name: string; carId: string; customization: CarCustomization }
  | { type: 'lobby'; players: NetPlayerInfo[]; settings: NetRaceSettings; started: boolean }
  | { type: 'start'; players: NetPlayerInfo[]; settings: NetRaceSettings; raceId: number }
  | { type: 'state'; id: string; s: number[] }
  | { type: 'ai'; cars: number[][] }
  | { type: 'finished'; id: string; prog: number; timeSec: number }
  | { type: 'end' }
  | { type: 'kick'; reason: string };

export function isNetMessage(data: unknown): data is NetMessage {
  return typeof data === 'object' && data !== null && typeof (data as { type?: unknown }).type === 'string';
}

export interface RankEntry {
  id: string;
  prog: number;
  finished: boolean;
  finishTimeSec?: number;
}

/**
 * Race order: finished cars first (by finish time), then everyone else by distance covered.
 */
export function rankRacers<T extends RankEntry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTimeSec ?? 0) - (b.finishTimeSec ?? 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.prog - a.prog;
  });
}

/** Sanitises a display name typed by a player. */
export function sanitizePlayerName(name: string): string {
  const clean = name.replace(/[<>&"'`]/g, '').trim().slice(0, 16);
  return clean || 'Driver';
}
