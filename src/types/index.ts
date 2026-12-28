export type CameraMode = 'chase' | 'cockpit' | 'front' | 'top';

export type PaintFinish =
  | 'glossy'
  | 'matte'
  | 'metallic'
  | 'carbon'
  | 'pearlescent'
  | 'chrome';

export type DecalStyle = 'none' | 'racing_stripe' | 'chevron' | 'apex_split';

export type GameMode =
  | 'practice'
  | 'timetrial'
  | 'grandprix'
  | 'qualifying'
  | 'championship';

export type WeatherType =
  | 'sunny'
  | 'cloudy'
  | 'overcast'
  | 'light_rain'
  | 'heavy_rain'
  | 'thunderstorm'
  | 'snow'
  | 'foggy'
  | 'dynamic';

export type TimeOfDay =
  | 'sunrise'
  | 'morning'
  | 'afternoon'
  | 'sunset'
  | 'night';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'professional' | 'expert';

export type PhysicsMode = 'arcade' | 'simulation';

export type SurfaceType =
  | 'asphalt'
  | 'wet_asphalt'
  | 'curb'
  | 'gravel'
  | 'grass'
  | 'concrete';

export interface CarSpec {
  id: string;
  name: string;
  team: string;
  chassisCode: string;
  description: string;
  maxSpeedKmh: number;      // 318 - 342
  acceleration: number;     // 0 - 100 rating
  braking: number;          // 0 - 100 rating
  handling: number;         // 0 - 100 rating
  downforce: number;        // 0 - 100 rating
  weightKg: number;         // 798 - 812
  powerHp: number;          // 960 - 1030
  tireGrip: number;         // 0 - 100 rating
  noseStyle: 'pointed' | 'wide' | 'sculpted';
  sidepodStyle: 'undercut' | 'zeropod' | 'wide';
  defaultCustomization: CarCustomization;
}

export interface CarCustomization {
  primaryColor: string;
  secondaryColor: string;
  frontWingColor: string;
  rearWingColor: string;
  rimColor: string;
  helmetColor: string;
  racingNumber: string;
  teamName: string;
  paintFinish: PaintFinish;
  decalStyle: DecalStyle;
}

export interface SavedDesign {
  id: string;
  name: string;
  carId: string;
  customization: CarCustomization;
  createdAt: number;
}

export interface GraphicsSettings {
  quality: GraphicsQuality;
  renderScale: number;
  shadows: boolean;
  antiAliasing: boolean;
  crowdDensity: number; // 0.25 - 1.0
  particleQuality: number; // 0.25 - 1.0
  bloom: boolean;
  motionBlur: boolean;
  drawDistance: number; // 350 - 900
}

export interface AudioSettings {
  master: number;
  engine: number;
  music: number;
  crowd: number;
  opponents: number;
  environment: number;
}

export interface ControlSettings {
  transmission: 'auto' | 'manual';
  physicsMode: PhysicsMode;
  tractionControl: boolean;
  abs: boolean;
  steeringSensitivity: number;
  controllerSensitivity: number;
  cockpitFov: number;
  showMinimap: boolean;
  showFps: boolean;
  showTelemetry: boolean;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  carName: string;
  circuitName: string;
  fastestLapSec: number;
  totalTimeSec: number;
  position: number;
  difficulty: DifficultyLevel;
  weather: WeatherType;
  date: string;
}

export interface ChampionshipStanding {
  name: string;
  team: string;
  points: number;
  isPlayer: boolean;
}

export interface ReplayFrame {
  time: number;
  cars: Array<{
    id: string;
    px: number;
    py: number;
    pz: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
    steer: number;
    wheelRot: number;
    speedKmh: number;
    frontDmg?: number;
    rearDmg?: number;
    bodyDmg?: number;
  }>;
}
