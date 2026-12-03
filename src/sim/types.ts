// Shared types and constants of the simulation. No DOM in src/sim.

export const W = 176;
export const H = 112;
export const BLOCK = 16; // land is bought in blocks of 16×16 tiles
export const BW = W / BLOCK;
export const BH = H / BLOCK;
/** Row of the public highway (two tiles: ROAD_Y and ROAD_Y+1). */
export const ROAD_Y = H - 5;

/** Real seconds (at speed 1) of one game day, and of one game hour. */
export const DAY = 480;
export const HOUR = DAY / 24;
/** Simulation step in seconds. */
export const DT = 1 / 30;

export type Diff = "relaxed" | "normal" | "hard";
export type Mode = "career" | "sandbox" | "daily";

// terrain
export const T_GRASS = 0, T_TREES = 1, T_WATER = 2, T_FIELD = 3, T_TOWN = 4;
// surface
export const S_NONE = 0, S_TAXI = 1, S_APRON = 2, S_ROAD = 3, S_RUNWAY = 4, S_FLOOR = 5, S_BUILDING = 6, S_HIGHWAY = 7, S_STAND = 8;

export type Weather = "clear" | "cloudy" | "rain" | "storm" | "fog" | "snow";

export interface Building {
  id: number;
  type: string;
  x: number; y: number; w: number; h: number;
  /** 0..3: for stands the side the nose points to (0 = north/up, 1 = east, 2 = south, 3 = west) */
  rot: number;
  level: number;
  /** day it was built on (refund on quick removal) */
  built: number;
  /** runways: surface kind and axis */
  grass?: boolean;
  /** service queue: passenger ids in order */
  q?: number[];
  /** how many are being served right now, and their finish times */
  serving?: { p: number; until: number }[];
  /** stands: plane id parked or coming */
  plane?: number;
  /** stat: passengers handled today */
  used?: number;
  /** people inside (waiting areas) */
  inside?: number;
}

/** 0 light prop, 1 turboprop, 2 regional jet, 3 narrow-body, 4 wide-body twin, 5 four-engine jumbo */
export type PlaneClass = 0 | 1 | 2 | 3 | 4 | 5;

export type PlaneState =
  | "approach" | "hold" | "goaround" | "landing" | "taxiIn" | "parked" | "pushback" | "taxiOut" | "lineup" | "takeoff" | "climb" | "gone";

export interface Plane {
  id: number;
  flight: number;
  cls: PlaneClass;
  cargo: boolean;
  airline: number;
  state: PlaneState;
  x: number; y: number;
  /** heading in radians (0 = east, clockwise on screen) */
  hdg: number;
  /** height above ground, 0 on the ground, for the shadow offset and size */
  alt: number;
  speed: number;
  /** taxi path of tile indexes and the position in it */
  path: number[];
  pi: number;
  /** seconds spent waiting for a tile */
  wait: number;
  /** seconds this plane may pass through others (deadlock breaker) */
  ghost: number;
  runway: number;
  stand: number;
  /** general timer for the current state */
  t: number;
  /** tiles this plane holds */
  held: number[];
  /** turnaround progress 0..1 parts */
  svc: { deboard: number; fuel: number; bags: number; clean: number; board: number };
  holdAngle: number;
  /** total seconds spent held up (holding, waiting for runway or taxi) */
  delay: number;
  emergency?: boolean;
  dir: number;
  /** runway roll: progress along the runway in tiles */
  roll: number;
  vis?: { smoke: number };
  /** corridors (single-lane taxiway stretches) this plane has booked, with its direction and the last path index in each */
  res?: { c: number; d: number; from: number; until: number }[];
  /** the plane it waits for right now (0 = none) */
  block?: number;
  /** seconds held up by other planes on the ground, and the tile where that happened most */
  jam?: number; jamAt?: number; jamMax?: number;
  /** holding arrivals: the way to the stand they would like (booked by nobody yet), and the planned way from the runway */
  want?: { c: number; d: number; from: number; until: number }[];
  plan?: number[];
  /** seconds spent in a knot that could not be untied by a new route */
  knotT?: number;
}

export type FlightStatus = "scheduled" | "approach" | "holding" | "landed" | "atGate" | "boarding" | "departing" | "departed" | "diverted" | "cancelled";

export interface Flight {
  id: number;
  contract: number;
  airline: number;
  cls: PlaneClass;
  cargo: boolean;
  no: string;
  city: number;
  /** scheduled arrival and departure, seconds since day start */
  arr: number;
  dep: number;
  status: FlightStatus;
  stand: number;
  paxIn: number;
  paxOut: number;
  /** departing passengers spawned / boarded / missed so far */
  spawned: number;
  boarded: number;
  missed: number;
  /** actual departure time, or -1 */
  left: number;
  plane: number;
  special?: "divert" | "medical" | "vip" | "charter";
  /** arrival passengers still to step off */
  toDeboard: number;
  delayMin: number;
  /** when the plane was ready to leave its stand (not saved) */
  ready?: number;
}

export type PaxStage =
  | "enter" | "toCheckin" | "qCheckin" | "toSecurity" | "qSecurity" | "toWait" | "wait" | "toGate" | "atGate" | "board"
  | "deplane" | "toClaim" | "qClaim" | "toExit" | "leave";

export interface Pax {
  id: number;
  flight: number;
  /** how many people this dot stands for */
  n: number;
  stage: PaxStage;
  x: number; y: number;
  /** building being walked to / queued in / waited in */
  target: number;
  /** explicit walk target (tile coordinates), used outside floor fields */
  tx: number; ty: number;
  /** time this stage began */
  since: number;
  mood: number;
  walked: number;
  /** jitter so they don't walk in single file */
  ox: number; oy: number;
  col: number;
  spent: boolean;
  visited: number;
}

export interface Contract {
  id: number;
  airline: number;
  cls: PlaneClass;
  cargo: boolean;
  /** arrival hours (0..23) of the daily flights */
  slots: number[];
  /** fee multiplier */
  pay: number;
  /** airline's happiness with this contract 0..100 */
  mood: number;
  since: number;
  /** 0 = offer, 1 = active */
  active: boolean;
  /** offers expire */
  expires: number;
  minRating: number;
  needsGate: boolean;
  cities: number[];
}

export interface DayStats {
  day: number;
  paxOut: number; paxIn: number;
  flights: number; onTime: number; diverted: number; cargo: number;
  satSum: number; satN: number;
  income: Record<string, number>;
  cost: Record<string, number>;
  missed: number;
  goArounds: number;
  night: number;
}

export interface GameEvent {
  id: string;
  /** game day and second the choice is due */
  until: number;
  data: Record<string, number>;
}

export interface Notice { t: number; key: string; args?: Record<string, string | number>; kind: "info" | "good" | "bad"; x?: number; y?: number }
