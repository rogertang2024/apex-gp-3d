import {
  AudioSettings,
  CarCustomization,
  ChampionshipStanding,
  ControlSettings,
  GraphicsQuality,
  GraphicsSettings,
  LeaderboardEntry,
  SavedDesign,
} from '../types';
import { CarUpgrades, DEFAULT_CAR_UPGRADES, STARTING_TOKENS } from '../data/economy';

const KEYS = {
  SELECTED_CAR: 'apexgp_selected_car',
  CUSTOMIZATION: 'apexgp_car_customization',
  SAVED_DESIGNS: 'apexgp_saved_designs',
  GRAPHICS: 'apexgp_graphics_settings',
  AUDIO: 'apexgp_audio_settings',
  CONTROLS: 'apexgp_control_settings',
  LEADERBOARD: 'apexgp_leaderboard',
  BEST_LAPS: 'apexgp_best_laps',
  CHAMPIONSHIP: 'apexgp_championship',
  RESOURCES: 'apexgp_resources',
  TOKENS: 'apexgp_tokens',
  UPGRADES: 'apexgp_car_upgrades',
};

export function getPresetGraphics(quality: GraphicsQuality): GraphicsSettings {
  switch (quality) {
    case 'low':
      return {
        quality,
        renderScale: 0.75,
        shadows: false,
        antiAliasing: false,
        crowdDensity: 0.25,
        particleQuality: 0.25,
        bloom: false,
        motionBlur: false,
        drawDistance: 380,
      };
    case 'medium':
      return {
        quality,
        renderScale: 1.0,
        shadows: true,
        antiAliasing: true,
        crowdDensity: 0.55,
        particleQuality: 0.6,
        bloom: false,
        motionBlur: false,
        drawDistance: 520,
      };
    case 'high':
      return {
        quality,
        renderScale: 1.0,
        shadows: true,
        antiAliasing: true,
        crowdDensity: 0.85,
        particleQuality: 0.85,
        bloom: true,
        motionBlur: false,
        drawDistance: 680,
      };
    case 'ultra':
      return {
        quality,
        renderScale: 1.0,
        shadows: true,
        antiAliasing: true,
        crowdDensity: 1.0,
        particleQuality: 1.0,
        bloom: true,
        motionBlur: true,
        drawDistance: 850,
      };
  }
}

export const DEFAULT_AUDIO: AudioSettings = {
  master: 0.8,
  engine: 0.85,
  music: 0.4,
  crowd: 0.6,
  opponents: 0.7,
  environment: 0.65,
};

export const DEFAULT_CONTROLS: ControlSettings = {
  transmission: 'auto',
  physicsMode: 'simulation',
  tractionControl: true,
  abs: true,
  steeringSensitivity: 1.25,
  controllerSensitivity: 1.0,
  cockpitFov: 68,
  showMinimap: true,
  showFps: true,
  showTelemetry: true,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function readArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const StorageManager = {
  getSelectedCarId(defaultId: string): string {
    return localStorage.getItem(KEYS.SELECTED_CAR) || defaultId;
  },
  setSelectedCarId(id: string): void {
    localStorage.setItem(KEYS.SELECTED_CAR, id);
  },

  getCarCustomization(carId: string, fallback: CarCustomization): CarCustomization {
    try {
      const raw = localStorage.getItem(`${KEYS.CUSTOMIZATION}_${carId}`);
      if (!raw) return { ...fallback };
      return { ...fallback, ...JSON.parse(raw) };
    } catch {
      return { ...fallback };
    }
  },
  setCarCustomization(carId: string, custom: CarCustomization): void {
    localStorage.setItem(`${KEYS.CUSTOMIZATION}_${carId}`, JSON.stringify(custom));
  },

  getSavedDesigns(): SavedDesign[] {
    return readArray<SavedDesign>(KEYS.SAVED_DESIGNS);
  },
  saveDesign(design: SavedDesign): void {
    const list = this.getSavedDesigns();
    list.unshift(design);
    localStorage.setItem(KEYS.SAVED_DESIGNS, JSON.stringify(list.slice(0, 20)));
  },
  deleteDesign(id: string): void {
    const list = this.getSavedDesigns().filter((d) => d.id !== id);
    localStorage.setItem(KEYS.SAVED_DESIGNS, JSON.stringify(list));
  },

  getGraphicsSettings(): GraphicsSettings {
    return readJson<GraphicsSettings>(KEYS.GRAPHICS, getPresetGraphics('high'));
  },
  setGraphicsSettings(settings: GraphicsSettings): void {
    localStorage.setItem(KEYS.GRAPHICS, JSON.stringify(settings));
  },

  getAudioSettings(): AudioSettings {
    return readJson<AudioSettings>(KEYS.AUDIO, DEFAULT_AUDIO);
  },
  setAudioSettings(settings: AudioSettings): void {
    localStorage.setItem(KEYS.AUDIO, JSON.stringify(settings));
  },

  getControlSettings(): ControlSettings {
    return readJson<ControlSettings>(KEYS.CONTROLS, DEFAULT_CONTROLS);
  },
  setControlSettings(settings: ControlSettings): void {
    localStorage.setItem(KEYS.CONTROLS, JSON.stringify(settings));
  },

  getBestLap(circuitId: string): number | null {
    try {
      const raw = localStorage.getItem(KEYS.BEST_LAPS);
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, number>;
      return typeof map[circuitId] === 'number' ? map[circuitId] : null;
    } catch {
      return null;
    }
  },
  setBestLap(circuitId: string, timeSec: number): void {
    try {
      const raw = localStorage.getItem(KEYS.BEST_LAPS);
      const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      if (typeof map[circuitId] !== 'number' || timeSec < map[circuitId]) {
        map[circuitId] = timeSec;
        localStorage.setItem(KEYS.BEST_LAPS, JSON.stringify(map));
      }
    } catch {
      // ignore storage errors
    }
  },

  getLeaderboard(): LeaderboardEntry[] {
    return readArray<LeaderboardEntry>(KEYS.LEADERBOARD);
  },
  addLeaderboardEntry(entry: LeaderboardEntry): void {
    const list = this.getLeaderboard();
    list.push(entry);
    list.sort((a, b) => a.fastestLapSec - b.fastestLapSec);
    localStorage.setItem(KEYS.LEADERBOARD, JSON.stringify(list.slice(0, 30)));
  },

  getChampionshipStandings(): ChampionshipStanding[] {
    return readArray<ChampionshipStanding>(KEYS.CHAMPIONSHIP);
  },
  setChampionshipStandings(standings: ChampionshipStanding[]): void {
    localStorage.setItem(KEYS.CHAMPIONSHIP, JSON.stringify(standings));
  },

  getPersistedResources(): {
    fuelPct: number;
    tireWearPct: number;
    ersPct: number;
    frontDmg: number;
    rearDmg: number;
    bodyDmg: number;
  } {
    return readJson(KEYS.RESOURCES, {
      fuelPct: 100,
      tireWearPct: 100,
      ersPct: 100,
      frontDmg: 0,
      rearDmg: 0,
      bodyDmg: 0,
    });
  },
  setPersistedResources(
    fuelPct: number,
    tireWearPct: number,
    ersPct = 100,
    frontDmg = 0,
    rearDmg = 0,
    bodyDmg = 0
  ): void {
    localStorage.setItem(
      KEYS.RESOURCES,
      JSON.stringify({
        fuelPct: Math.max(0, Math.min(100, Math.round(fuelPct))),
        tireWearPct: Math.max(0, Math.min(100, Math.round(tireWearPct))),
        ersPct: Math.max(0, Math.min(100, Math.round(ersPct))),
        frontDmg: Math.max(0, Math.min(1, frontDmg)),
        rearDmg: Math.max(0, Math.min(1, rearDmg)),
        bodyDmg: Math.max(0, Math.min(1, bodyDmg)),
      })
    );
  },

  getTokens(): number {
    try {
      const raw = localStorage.getItem(KEYS.TOKENS);
      if (raw === null) return STARTING_TOKENS;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : STARTING_TOKENS;
    } catch {
      return STARTING_TOKENS;
    }
  },
  setTokens(amount: number): void {
    const safe = Math.max(0, Math.floor(amount));
    try {
      localStorage.setItem(KEYS.TOKENS, String(safe));
    } catch {
      // ignore storage errors
    }
  },
  addTokens(delta: number): number {
    const next = Math.max(0, this.getTokens() + Math.floor(delta));
    this.setTokens(next);
    return next;
  },
  spendTokens(cost: number): boolean {
    const c = Math.max(0, Math.floor(cost));
    const cur = this.getTokens();
    if (cur < c) return false;
    this.setTokens(cur - c);
    return true;
  },

  getCarUpgrades(carId: string): CarUpgrades {
    try {
      const raw = localStorage.getItem(`${KEYS.UPGRADES}_${carId}`);
      if (!raw) return { ...DEFAULT_CAR_UPGRADES };
      return { ...DEFAULT_CAR_UPGRADES, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CAR_UPGRADES };
    }
  },
  setCarUpgrades(carId: string, upgrades: CarUpgrades): void {
    try {
      localStorage.setItem(`${KEYS.UPGRADES}_${carId}`, JSON.stringify(upgrades));
    } catch {
      // ignore storage errors
    }
  },

  resetAll(): void {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('apexgp_')) toRemove.push(key);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  },
};
