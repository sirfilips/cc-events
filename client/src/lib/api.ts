import {
  ConnectedClientInfo,
  LiveSnapshot,
  MtgEventDetail,
  MtgEventSummary,
  MtgLeagueDetail,
  MtgLeague,
  NetworkInfo,
  Player,
  PlayerGame,
  ProjectorScreensState,
  ProjectorUpdatePayload,
  TimerChannel,
  TimersState,
  WhMatch,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const msg = data?.error || `Errore HTTP ${res.status}`;
    throw new Error(msg);
  }

  return data as T;
}

export const api = {
  getNetworkInfo: () => request<NetworkInfo>('/api/network-info'),
  getConnectedClients: () =>
    request<{ clients: ConnectedClientInfo[]; count: number }>(
      '/api/connected-clients'
    ),
  getLiveSnapshot: () => request<LiveSnapshot>('/api/live-snapshot'),

  // Players
  getPlayers: (game?: PlayerGame) =>
    request<Player[]>(game ? `/api/players?game=${game}` : '/api/players'),
  createPlayer: (payload: {
    name: string;
    nickname?: string;
    game: PlayerGame;
  }) =>
    request<Player>('/api/players', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlayer: (id: number, payload: { name?: string; nickname?: string }) =>
    request<Player>(`/api/players/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deletePlayer: (id: number) =>
    request<{ ok: boolean }>(`/api/players/${id}`, { method: 'DELETE' }),
  seedDemoPlayers: (game: PlayerGame) =>
    request<Player[]>('/api/players/seed-demo', {
      method: 'POST',
      body: JSON.stringify({ game }),
    }),

  // Warhammer
  getWhMatches: () =>
    request<{ active: WhMatch[]; completed: WhMatch[] }>('/api/wh/matches'),
  getWhLeaderboard: () => request<Player[]>('/api/wh/leaderboard'),
  createWhMatch: (payload: {
    table_number: number;
    player1_id: number;
    player1_faction: string;
    player2_id: number;
    player2_faction: string;
  }) =>
    request<WhMatch>('/api/wh/matches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWhScore: (
    id: number,
    payload: Partial<{
      p1_primary: number;
      p1_secondary: number;
      p1_battle_ready: number;
      p2_primary: number;
      p2_secondary: number;
      p2_battle_ready: number;
      battle_round: number;
    }>
  ) =>
    request<WhMatch>(`/api/wh/matches/${id}/score`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  undoWhMatch: (id: number) =>
    request<WhMatch>(`/api/wh/matches/${id}/undo`, { method: 'POST' }),
  completeWhMatch: (id: number) =>
    request<WhMatch>(`/api/wh/matches/${id}/complete`, { method: 'POST' }),
  deleteWhMatch: (id: number) =>
    request<{ ok: boolean }>(`/api/wh/matches/${id}`, { method: 'DELETE' }),

  // Timers & Projector
  startTimer: (channel: TimerChannel = 'warhammer') =>
    request<TimersState>(`/api/timers/${channel}/start`, { method: 'POST' }),
  pauseTimer: (channel: TimerChannel = 'warhammer') =>
    request<TimersState>(`/api/timers/${channel}/pause`, { method: 'POST' }),
  resetTimer: (channel: TimerChannel = 'warhammer') =>
    request<TimersState>(`/api/timers/${channel}/reset`, { method: 'POST' }),
  setTimerMinutes: (minutes: number, channel: TimerChannel = 'warhammer') =>
    request<TimersState>(`/api/timers/${channel}/set`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    }),
  setProjector: (payload: ProjectorUpdatePayload) =>
    request<ProjectorScreensState>('/api/projector', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Magic Leagues & Events
  getMtgLeagues: () => request<MtgLeague[]>('/api/mtg/leagues'),
  createMtgLeague: (payload: { name: string; season?: string }) =>
    request<MtgLeagueDetail>('/api/mtg/leagues', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMtgLeague: (
    id: number,
    payload: { is_active?: boolean; name?: string; season?: string }
  ) =>
    request<MtgLeagueDetail>(`/api/mtg/leagues/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getMtgLeague: (id: number) =>
    request<MtgLeagueDetail>(`/api/mtg/leagues/${id}`),

  getMtgEvents: () => request<MtgEventSummary[]>('/api/mtg/events'),
  createMtgEvent: (payload: {
    name: string;
    format: 'draft' | 'cube' | 'constructed';
    league_id?: number | null;
  }) =>
    request<MtgEventDetail>('/api/mtg/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMtgEvent: (id: number) => request<MtgEventDetail>(`/api/mtg/events/${id}`),
  deleteMtgEvent: (id: number) =>
    request<{ ok: boolean }>(`/api/mtg/events/${id}`, { method: 'DELETE' }),

  addEventPlayer: (eventId: number, playerId: number) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/players`, {
      method: 'POST',
      body: JSON.stringify({ player_id: playerId }),
    }),
  removeEventPlayer: (eventId: number, playerId: number) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/players/${playerId}`, {
      method: 'DELETE',
    }),
  setEventPlayerDropped: (eventId: number, playerId: number, dropped: boolean) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/players/${playerId}`, {
      method: 'PATCH',
      body: JSON.stringify({ dropped }),
    }),
  assignPodSeating: (eventId: number) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/seating`, {
      method: 'POST',
    }),
  startNextRound: (eventId: number) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/next-round`, {
      method: 'POST',
    }),
  recordPairingResult: (
    pairingId: number,
    payload:
      | { p1_wins: number; p2_wins: number; draws?: number }
      | { status: 'pending' }
  ) =>
    request<MtgEventDetail>(`/api/mtg/pairings/${pairingId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  completeMtgEvent: (eventId: number) =>
    request<MtgEventDetail>(`/api/mtg/events/${eventId}/complete`, {
      method: 'POST',
    }),
};
