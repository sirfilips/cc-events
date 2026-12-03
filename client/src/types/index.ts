export type PlayerGame = 'warhammer' | 'magic';

export interface Player {
  id: number;
  name: string;
  nickname: string;
  game: PlayerGame;
  elo_rating: number;
  matches_played: number;
  created_at: string;
  last_elo_delta: number | null;
}

export interface EloCalculationResult {
  expected1: number;
  expected2: number;
  outcome1: number;
  outcome2: number;
  multiplier: number;
  k1: number;
  k2: number;
  p1After: number;
  p1Delta: number;
  p2After: number;
  p2Delta: number;
  isDraw: boolean;
}

export interface EloStakesPreview {
  current: EloCalculationResult;
  p1WinMin: EloCalculationResult;
  p1WinMax: EloCalculationResult;
  draw: EloCalculationResult;
  p2WinMin: EloCalculationResult;
  p2WinMax: EloCalculationResult;
}

export interface WhMatch {
  id: number;
  table_number: number;
  player1_id: number;
  player1_name: string;
  player1_nickname: string;
  player1_elo: number;
  player1_matches: number;
  player1_faction: string;
  player2_id: number;
  player2_name: string;
  player2_nickname: string;
  player2_elo: number;
  player2_matches: number;
  player2_faction: string;
  p1_primary: number;
  p1_secondary: number;
  p1_battle_ready: number;
  p1_total: number;
  p2_primary: number;
  p2_secondary: number;
  p2_battle_ready: number;
  p2_total: number;
  battle_round: number;
  status: 'active' | 'completed';
  p1_elo_before: number | null;
  p1_elo_after: number | null;
  p1_elo_delta: number | null;
  p2_elo_before: number | null;
  p2_elo_after: number | null;
  p2_elo_delta: number | null;
  undo_count: number;
  elo_preview: EloStakesPreview | null;
  created_at: string;
  completed_at: string | null;
}

export interface MtgLeague {
  id: number;
  name: string;
  season: string;
  is_active: number;
  event_count?: number;
}

export interface MtgEventSummary {
  id: number;
  league_id: number | null;
  league_name?: string | null;
  name: string;
  format: 'draft' | 'cube' | 'constructed';
  current_round: number;
  total_rounds: number;
  status: 'seating' | 'active' | 'completed';
  created_at: string;
  player_count?: number;
  winner_name?: string | null;
}

export interface MtgEventPlayer {
  id: number;
  event_id: number;
  player_id: number;
  seat_number: number | null;
  dropped: number;
  name: string;
  nickname: string;
  elo_rating: number;
}

export interface MtgPairing {
  id: number;
  event_id: number;
  round_number: number;
  table_number: number;
  player1_id: number;
  player2_id: number | null;
  player1_name: string;
  player1_nickname: string;
  player2_name: string | null;
  player2_nickname: string | null;
  p1_wins: number;
  p2_wins: number;
  draws: number;
  is_bye: number;
  status: 'pending' | 'completed';
}

export interface MtgStandingRow {
  rank: number;
  player_id: number;
  name: string;
  nickname: string;
  seat_number: number | null;
  dropped: boolean;
  match_points: number;
  match_wins: number;
  match_losses: number;
  match_draws: number;
  byes: number;
  matches_completed: number;
  game_wins: number;
  game_losses: number;
  game_draws: number;
  omw_pct: number;
  gw_pct: number;
  ogw_pct: number;
}

export interface MtgLeagueStandingRow extends MtgStandingRow {
  events_played: number;
}

export interface MtgEventDetail {
  event: MtgEventSummary;
  players: MtgEventPlayer[];
  pairings: MtgPairing[];
  standings: MtgStandingRow[];
  rematchForced?: boolean;
}

export interface MtgLeagueDetail {
  league: MtgLeague;
  events: MtgEventSummary[];
  standings: MtgLeagueStandingRow[];
}

export type WarhammerScreenMode = 'warhammer_live' | 'warhammer_elo';
export type MagicScreenMode = 'magic_event' | 'magic_league';
export type TimerChannel = 'warhammer' | 'magic';

export interface TimerState {
  durationSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  updatedAt: number;
}

export interface TimersState {
  warhammer: TimerState;
  magic: TimerState;
}

export interface ProjectorScreensState {
  warhammer: {
    mode: WarhammerScreenMode;
  };
  magic: {
    mode: MagicScreenMode;
    selectedEventId: number | null;
    selectedLeagueId: number | null;
  };
}

export type ProjectorUpdatePayload =
  | {
      screen: 'warhammer';
      mode: WarhammerScreenMode;
    }
  | {
      screen: 'magic';
      mode?: MagicScreenMode;
      selectedEventId?: number | null;
      selectedLeagueId?: number | null;
    };

export interface LiveSnapshot {
  timer: TimerState;
  timers: TimersState;
  screens: ProjectorScreensState;
  whActiveMatches: WhMatch[];
  whLeaderboard: Player[];
  magicEvent: MtgEventDetail | null;
  magicLeague: MtgLeagueDetail | null;
}

export interface LanInterface {
  name: string;
  ip: string;
}

export interface NetworkInfo {
  ips: string[];
  interfaces?: LanInterface[];
  hostname?: string;
  localHost?: string;
  isHostPc?: boolean;
  serverPort: number;
  devClientPort: number;
}

export interface ConnectedClientInfo {
  id: string;
  ip: string;
  isLocal: boolean;
  device: string;
  path: string;
  role: string;
  standalone: boolean;
  connectedAt: string;
}
