import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { QrCodeModal } from '../components/QrCodeModal';
import { api } from '../lib/api';
import {
  buildHostOptions,
  getActivePort,
  pickDefaultLanHost,
} from '../lib/lanUrls';
import { formatTimerClock, socket, useLiveTimer } from '../lib/socket';
import {
  LiveSnapshot,
  NetworkInfo,
  Player,
  TimerState,
  TimersState,
  WhMatch,
} from '../types';

const FACTIONS_PRESET = [
  'Space Marines',
  'Astra Militarum',
  'Adeptus Custodes',
  'Chaos Space Marines',
  'Death Guard',
  'Necrons',
  'Orks',
  'Tyranids',
  'Aeldari',
  "T'au Empire",
  'Adepta Sororitas',
  'World Eaters',
];

export const WarhammerPage: React.FC = () => {
  const [activeMatches, setActiveMatches] = useState<WhMatch[]>([]);
  const [completedMatches, setCompletedMatches] = useState<WhMatch[]>([]);
  const [leaderboard, setLeaderboard] = useState<Player[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(null);
  const [timerState, setTimerState] = useState<TimerState | null>(null);
  const [customMinutes, setCustomMinutes] = useState('150');

  const [subTab, setSubTab] = useState<'tables' | 'elo' | 'history'>('tables');
  const [showNewModal, setShowNewModal] = useState(false);
  const [confirmCompleteMatch, setConfirmCompleteMatch] =
    useState<WhMatch | null>(null);

  // New match form
  const [tableNumber, setTableNumber] = useState(1);
  const [p1Id, setP1Id] = useState<number | ''>('');
  const [p1Faction, setP1Faction] = useState('');
  const [p2Id, setP2Id] = useState<number | ''>('');
  const [p2Faction, setP2Faction] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quickWhName, setQuickWhName] = useState('');
  const [quickWhNick, setQuickWhNick] = useState('');
  const [creatingPlayer, setCreatingPlayer] = useState(false);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [qrTarget, setQrTarget] = useState<{
    title: string;
    subtitle: string;
    path: string;
  } | null>(null);

  const displaySeconds = useLiveTimer(timerState);

  const loadData = async () => {
    try {
      const [matchesData, pls, lb, snap, net] = await Promise.all([
        api.getWhMatches(),
        api.getPlayers('warhammer'),
        api.getWhLeaderboard(),
        api.getLiveSnapshot(),
        api.getNetworkInfo(),
      ]);
      setActiveMatches(matchesData.active);
      setCompletedMatches(matchesData.completed);
      setPlayers(pls);
      setLeaderboard(lb);
      setTimerState(snap.timers.warhammer);
      setNetwork(net);

      setSelectedMatchId((prev) => {
        if (prev && matchesData.active.some((m) => m.id === prev)) return prev;
        return matchesData.active[0]?.id ?? null;
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();

    const onSnapshot = (snap: LiveSnapshot) => {
      setTimerState(snap.timers.warhammer);
      setActiveMatches(snap.whActiveMatches);
      setSelectedMatchId((prev) => {
        if (prev && snap.whActiveMatches.some((m) => m.id === prev)) return prev;
        return snap.whActiveMatches[0]?.id ?? null;
      });
    };
    const onTimers = (t: TimersState) => setTimerState(t.warhammer);

    socket.on('live:snapshot', onSnapshot);
    socket.on('timers:state', onTimers);

    return () => {
      socket.off('live:snapshot', onSnapshot);
      socket.off('timers:state', onTimers);
    };
  }, []);

  const selectedMatch = useMemo(
    () => activeMatches.find((m) => m.id === selectedMatchId) ?? null,
    [activeMatches, selectedMatchId]
  );

  const nextFreeTable = useMemo(() => {
    const used = new Set(activeMatches.map((m) => m.table_number));
    for (let t = 1; t <= 20; t++) {
      if (!used.has(t)) return t;
    }
    return 1;
  }, [activeMatches]);

  const openNewTableModal = (presetTable?: number) => {
    setTableNumber(presetTable ?? nextFreeTable);
    setP1Id('');
    setP2Id('');
    setP1Faction('');
    setP2Faction('');
    setQuickWhName('');
    setQuickWhNick('');
    setShowNewModal(true);
  };

  const handleQuickCreateWhPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickWhName.trim()) return;
    setCreatingPlayer(true);
    setError(null);
    try {
      const created = await api.createPlayer({
        name: quickWhName.trim(),
        nickname: quickWhNick.trim(),
        game: 'warhammer',
      });
      setQuickWhName('');
      setQuickWhNick('');
      const [whPls, lb] = await Promise.all([
        api.getPlayers('warhammer'),
        api.getWhLeaderboard(),
      ]);
      setPlayers(whPls);
      setLeaderboard(lb);
      if (!p1Id) {
        setP1Id(created.id);
      } else if (!p2Id && created.id !== p1Id) {
        setP2Id(created.id);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCreatingPlayer(false);
    }
  };

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p1Id || !p2Id) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createWhMatch({
        table_number: tableNumber,
        player1_id: Number(p1Id),
        player1_faction: p1Faction.trim(),
        player2_id: Number(p2Id),
        player2_faction: p2Faction.trim(),
      });
      setShowNewModal(false);
      await loadData();
      setSelectedMatchId(created.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const adjustScore = async (
    match: WhMatch,
    field:
      | 'p1_primary'
      | 'p1_secondary'
      | 'p1_battle_ready'
      | 'p2_primary'
      | 'p2_secondary'
      | 'p2_battle_ready'
      | 'battle_round',
    value: number
  ) => {
    setError(null);
    try {
      const updated = await api.updateWhScore(match.id, { [field]: value });
      setActiveMatches((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m))
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUndo = async (match: WhMatch) => {
    setError(null);
    try {
      const updated = await api.undoWhMatch(match.id);
      setActiveMatches((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m))
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCompleteMatch = async (match: WhMatch) => {
    setBusy(true);
    setError(null);
    try {
      await api.completeWhMatch(match.id);
      setConfirmCompleteMatch(null);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelMatch = async (match: WhMatch) => {
    setError(null);
    try {
      await api.deleteWhMatch(match.id);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const formatDelta = (delta: number) =>
    delta > 0 ? `+${delta}` : `${delta}`;

  const timerColorClass =
    displaySeconds <= 0
      ? 'text-red-400'
      : displaySeconds <= 900
      ? 'text-amber-300'
      : 'text-emerald-300';

  const quickSlots = useMemo(() => {
    const map = new Map<number, WhMatch>();
    for (const m of activeMatches) {
      map.set(m.table_number, m);
    }
    const maxTable = Math.max(8, ...activeMatches.map((m) => m.table_number));
    const slots: Array<{ table: number; match?: WhMatch }> = [];
    for (let t = 1; t <= maxTable; t++) {
      slots.push({ table: t, match: map.get(t) });
    }
    return slots;
  }, [activeMatches]);

  return (
    <div className="space-y-5">
      {error && (
        <div className="bg-red-950/70 border border-red-700 text-red-200 px-4 py-3 rounded-xl flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Global Room Timer Bar */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Timer Globale di Sala
          </div>
          <div
            className={`text-3xl sm:text-4xl font-black tabular-nums leading-none mt-1 ${timerColorClass}`}
          >
            {formatTimerClock(displaySeconds)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {timerState?.isRunning ? (
            <button
              type="button"
              onClick={() => api.pauseTimer('warhammer')}
              className="touch-btn flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm"
            >
              <Pause className="w-4 h-4" strokeWidth={1.75} />
              <span>Pausa</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => api.startTimer('warhammer')}
              className="touch-btn flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm"
            >
              <Play className="w-4 h-4" strokeWidth={1.75} />
              <span>Avvia</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => api.resetTimer('warhammer')}
            className="touch-btn flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 font-semibold text-sm"
          >
            <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
            <span>Reset</span>
          </button>

          <div className="flex flex-wrap items-center gap-1 bg-black border border-zinc-800 rounded-xl p-1">
            {[120, 150, 180].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  setCustomMinutes(String(mins));
                  api.setTimerMinutes(mins, 'warhammer');
                }}
                className="touch-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
              >
                {mins}m
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={600}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className="w-14 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-center text-white"
              aria-label="Minuti timer"
            />
            <button
              type="button"
              onClick={() =>
                api.setTimerMinutes(Number(customMinutes) || 150, 'warhammer')
              }
              className="touch-btn px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Imposta
            </button>
          </div>
        </div>
      </section>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('tables')}
            className={`touch-btn px-4 py-2.5 rounded-xl text-sm font-bold ${
              subTab === 'tables'
                ? 'bg-amber-500 text-black'
                : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
            }`}
          >
            Tavoli Attivi ({activeMatches.length})
          </button>
          <button
            type="button"
            onClick={() => {
              loadData();
              setSubTab('elo');
            }}
            className={`touch-btn px-4 py-2.5 rounded-xl text-sm font-bold ${
              subTab === 'elo'
                ? 'bg-amber-500 text-black'
                : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
            }`}
          >
            Classifica Elo
          </button>
          <button
            type="button"
            onClick={() => {
              loadData();
              setSubTab('history');
            }}
            className={`touch-btn px-4 py-2.5 rounded-xl text-sm font-bold ${
              subTab === 'history'
                ? 'bg-amber-500 text-black'
                : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
            }`}
          >
            Storico ({completedMatches.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setQrTarget({
                title: 'QR Giocatori Warhammer',
                subtitle: 'Inquadra col telefono per aprire la scelta tavoli (/play)',
                path: '/play',
              })
            }
            className="touch-btn px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-cyan-500/40 text-cyan-300 font-bold text-xs sm:text-sm"
          >
            QR /play
          </button>

          <button
            type="button"
            onClick={() => openNewTableModal()}
            className="touch-btn flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Nuovo Tavolo</span>
          </button>
        </div>
      </div>

      {subTab === 'tables' && (
        <>
          {/* Compact Table Selector Grid (1-8+) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {quickSlots.map(({ table, match }) => {
              const isSelected = match && match.id === selectedMatch?.id;
              if (!match) {
                return (
                  <button
                    key={table}
                    type="button"
                    onClick={() => openNewTableModal(table)}
                    className="touch-btn rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 hover:bg-zinc-900 hover:border-zinc-600 p-2.5 text-left transition-colors min-h-[76px] flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-500">
                      <span>Tavolo {table}</span>
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </div>
                    <div className="text-xs text-zinc-600">Libero</div>
                  </button>
                );
              }

              return (
                <button
                  key={table}
                  type="button"
                  onClick={() => setSelectedMatchId(match.id)}
                  className={`touch-btn rounded-xl border p-2.5 text-left transition-all min-h-[76px] flex flex-col justify-between ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-400 ring-2 ring-amber-400/40'
                      : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-amber-400">Tav. {table}</span>
                    <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300 text-[10px]">
                      R{match.battle_round}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-white truncate">
                    {match.player1_name.split(' ')[0]} vs{' '}
                    {match.player2_name.split(' ')[0]}
                  </div>
                  <div className="text-sm font-black tabular-nums text-emerald-300">
                    {match.p1_total} - {match.p2_total}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Table Touch Scoreboard */}
          {selectedMatch ? (
            <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-5">
              {/* Match Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="px-3 py-1.5 rounded-xl bg-amber-500 text-black font-black text-base">
                    TAVOLO {selectedMatch.table_number}
                  </span>

                  {/* Battle Round 1-5 */}
                  <div className="flex items-center gap-1 bg-black border border-zinc-800 rounded-xl p-1">
                    <span className="text-xs font-bold text-zinc-400 px-2">
                      Round
                    </span>
                    {[1, 2, 3, 4, 5].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          adjustScore(selectedMatch, 'battle_round', r)
                        }
                        className={`touch-btn w-9 h-9 rounded-lg font-bold text-sm transition-colors ${
                          selectedMatch.battle_round === r
                            ? 'bg-amber-500 text-black'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setQrTarget({
                        title: `QR Tavolo ${selectedMatch.table_number}`,
                        subtitle: `${selectedMatch.player1_name} vs ${selectedMatch.player2_name}`,
                        path: `/play/table/${selectedMatch.table_number}`,
                      })
                    }
                    className="touch-btn px-3 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-cyan-500/40 text-cyan-300 font-bold text-xs sm:text-sm"
                    title="Mostra QR diretto per i giocatori di questo tavolo"
                  >
                    QR Tavolo {selectedMatch.table_number}
                  </button>

                  <Link
                    to={`/play/table/${selectedMatch.table_number}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="touch-btn flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-500/40 text-cyan-300 font-semibold text-xs sm:text-sm"
                    title="Apri vista giocatore per questo tavolo"
                  >
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Vista Giocatori</span>
                  </Link>

                  <button
                    type="button"
                    disabled={selectedMatch.undo_count === 0}
                    onClick={() => handleUndo(selectedMatch)}
                    className="touch-btn flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-100 font-semibold text-sm disabled:opacity-40"
                  >
                    <Undo2 className="w-4 h-4" strokeWidth={1.75} />
                    <span>Annulla ({selectedMatch.undo_count})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Eliminare il Tavolo ${selectedMatch.table_number} senza assegnare Elo?`
                        )
                      ) {
                        handleCancelMatch(selectedMatch);
                      }
                    }}
                    className="touch-btn p-2.5 rounded-xl bg-zinc-900 hover:bg-rose-950 border border-zinc-800 text-zinc-400 hover:text-rose-200"
                    title="Annulla tavolo"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {/* P1 & P2 Touch Score Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(
                  [
                    {
                      prefix: 'p1',
                      name: selectedMatch.player1_name,
                      elo: selectedMatch.player1_elo,
                      faction: selectedMatch.player1_faction,
                      primary: selectedMatch.p1_primary,
                      secondary: selectedMatch.p1_secondary,
                      br: selectedMatch.p1_battle_ready,
                      total: selectedMatch.p1_total,
                      accent: 'border-cyan-500/40 bg-cyan-950/15',
                      badge: 'bg-cyan-500/20 text-cyan-300',
                    },
                    {
                      prefix: 'p2',
                      name: selectedMatch.player2_name,
                      elo: selectedMatch.player2_elo,
                      faction: selectedMatch.player2_faction,
                      primary: selectedMatch.p2_primary,
                      secondary: selectedMatch.p2_secondary,
                      br: selectedMatch.p2_battle_ready,
                      total: selectedMatch.p2_total,
                      accent: 'border-rose-500/40 bg-rose-950/15',
                      badge: 'bg-rose-500/20 text-rose-300',
                    },
                  ] as const
                ).map((side) => {
                  const primaryField =
                    side.prefix === 'p1' ? 'p1_primary' : 'p2_primary';
                  const secondaryField =
                    side.prefix === 'p1' ? 'p1_secondary' : 'p2_secondary';
                  const brField =
                    side.prefix === 'p1'
                      ? 'p1_battle_ready'
                      : 'p2_battle_ready';

                  return (
                    <div
                      key={side.prefix}
                      className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${side.accent}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-xl font-extrabold text-white truncate">
                              {side.name}
                            </h2>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-xs font-bold tabular-nums ${side.badge}`}
                            >
                              Elo {side.elo}
                            </span>
                          </div>
                          <div className="text-sm text-zinc-400 mt-0.5">
                            {side.faction || 'Fazione non specificata'}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold">
                            Totale
                          </div>
                          <div className="text-4xl sm:text-5xl font-black tabular-nums text-white leading-none">
                            {side.total}
                          </div>
                        </div>
                      </div>

                      {/* Primary 0-50 */}
                      <div className="bg-black/80 border border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-zinc-200">
                            Primary (max 50)
                          </span>
                          <span className="text-2xl font-black tabular-nums text-amber-300">
                            {side.primary}
                            <span className="text-xs text-zinc-500 font-normal">
                              /50
                            </span>
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                primaryField,
                                Math.max(0, side.primary - 1)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 active:scale-95 text-white font-extrabold text-lg"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                primaryField,
                                Math.min(50, side.primary + 1)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white font-extrabold text-lg"
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                primaryField,
                                Math.min(50, side.primary + 5)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-black font-black text-lg"
                          >
                            +5
                          </button>
                        </div>
                      </div>

                      {/* Secondary 0-40 */}
                      <div className="bg-black/80 border border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-zinc-200">
                            Secondary (max 40)
                          </span>
                          <span className="text-2xl font-black tabular-nums text-cyan-300">
                            {side.secondary}
                            <span className="text-xs text-zinc-500 font-normal">
                              /40
                            </span>
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                secondaryField,
                                Math.max(0, side.secondary - 1)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 active:scale-95 text-white font-extrabold text-lg"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                secondaryField,
                                Math.min(40, side.secondary + 1)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-cyan-700 hover:bg-cyan-600 active:scale-95 text-white font-extrabold text-lg"
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              adjustScore(
                                selectedMatch,
                                secondaryField,
                                Math.min(40, side.secondary + 5)
                              )
                            }
                            className="touch-btn min-h-[52px] rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-black font-black text-lg"
                          >
                            +5
                          </button>
                        </div>
                      </div>

                      {/* Battle Ready Toggle */}
                      <button
                        type="button"
                        onClick={() =>
                          adjustScore(
                            selectedMatch,
                            brField,
                            side.br === 10 ? 0 : 10
                          )
                        }
                        className={`touch-btn w-full min-h-[52px] rounded-xl border font-bold text-base flex items-center justify-between px-4 transition-all ${
                          side.br === 10
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-black/80 border-zinc-800 text-zinc-400 hover:border-zinc-600'
                        }`}
                      >
                        <span>Battle Ready (Pittura)</span>
                        <span className="font-black tabular-nums">
                          {side.br === 10 ? '+10 PT (ATTIVO)' : '0 PT'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Elo Stakes Preview & Close Match */}
              {selectedMatch.elo_preview && (
                <div className="bg-black/80 border border-zinc-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      Posta in Palio Elo (Margine di Vittoria MoV)
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-lg">
                        Esito attuale:{' '}
                        <strong className="text-white">
                          {selectedMatch.elo_preview.current.isDraw
                            ? 'Pareggio (|ΔP| ≤ 5)'
                            : selectedMatch.p1_total > selectedMatch.p2_total
                            ? `Vince ${selectedMatch.player1_name.split(' ')[0]}`
                            : `Vince ${selectedMatch.player2_name.split(' ')[0]}`}
                        </strong>{' '}
                        <span className="text-zinc-400">
                          (M = {selectedMatch.elo_preview.current.multiplier.toFixed(2)}x)
                        </span>
                      </span>
                      <span className="text-cyan-300 font-bold tabular-nums">
                        {selectedMatch.player1_name.split(' ')[0]}:{' '}
                        {formatDelta(selectedMatch.elo_preview.current.p1Delta)}{' '}
                        (→ {selectedMatch.elo_preview.current.p1After})
                      </span>
                      <span className="text-rose-300 font-bold tabular-nums">
                        {selectedMatch.player2_name.split(' ')[0]}:{' '}
                        {formatDelta(selectedMatch.elo_preview.current.p2Delta)}{' '}
                        (→ {selectedMatch.elo_preview.current.p2After})
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 flex flex-wrap gap-4">
                      <span>
                        Vittoria {selectedMatch.player1_name.split(' ')[0]}:{' '}
                        {formatDelta(selectedMatch.elo_preview.p1WinMin.p1Delta)}..
                        {formatDelta(selectedMatch.elo_preview.p1WinMax.p1Delta)}
                      </span>
                      <span>
                        Pareggio:{' '}
                        {formatDelta(selectedMatch.elo_preview.draw.p1Delta)} /{' '}
                        {formatDelta(selectedMatch.elo_preview.draw.p2Delta)}
                      </span>
                      <span>
                        Vittoria {selectedMatch.player2_name.split(' ')[0]}:{' '}
                        {formatDelta(selectedMatch.elo_preview.p2WinMin.p2Delta)}..
                        {formatDelta(selectedMatch.elo_preview.p2WinMax.p2Delta)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setConfirmCompleteMatch(selectedMatch)}
                    className="touch-btn min-h-[56px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-base shrink-0"
                  >
                    Chiudi Partita e Assegna Elo
                  </button>
                </div>
              )}
            </section>
          ) : (
            <div className="bg-zinc-950 border border-dashed border-zinc-800 rounded-2xl p-10 text-center space-y-3">
              <p className="text-zinc-400">
                Nessuna partita Warhammer attiva al momento.
              </p>
              <button
                type="button"
                onClick={() => openNewTableModal()}
                className="touch-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 text-black font-bold"
              >
                Apri Primo Tavolo
              </button>
            </div>
          )}
        </>
      )}

      {subTab === 'elo' && (
        <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6">
          <h2 className="text-lg font-bold text-white mb-4">
            Classifica Elo Warhammer del Club
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400 text-xs uppercase">
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Giocatore</th>
                  <th className="py-2.5 px-3 text-right">Elo</th>
                  <th className="py-2.5 px-3 text-right">Partite</th>
                  <th className="py-2.5 px-3 text-right">Ultima Var.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {leaderboard.map((p, idx) => (
                  <tr key={p.id} className="hover:bg-zinc-900/60">
                    <td className="py-3 px-3 font-bold text-zinc-400">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 font-semibold text-white">
                      {p.name}{' '}
                      {p.nickname && (
                        <span className="text-xs text-amber-400 font-normal">
                          &quot;{p.nickname}&quot;
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-black tabular-nums text-amber-300 text-base">
                      {p.elo_rating}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-zinc-300">
                      {p.matches_played}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-bold">
                      {p.last_elo_delta === null ? (
                        <span className="text-zinc-600">—</span>
                      ) : (
                        <span
                          className={
                            p.last_elo_delta >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }
                        >
                          {formatDelta(p.last_elo_delta)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subTab === 'history' && (
        <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-3">
          <h2 className="text-lg font-bold text-white">
            Storico Partite Concluse
          </h2>
          {completedMatches.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nessuna partita conclusa finora.
            </p>
          ) : (
            <div className="space-y-2.5">
              {completedMatches.map((m) => (
                <div
                  key={m.id}
                  className="bg-black/80 border border-zinc-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs text-zinc-400">
                      Tavolo {m.table_number} •{' '}
                      {m.completed_at
                        ? new Date(m.completed_at + 'Z').toLocaleString('it-IT')
                        : ''}
                    </div>
                    <div className="text-sm sm:text-base font-bold text-white mt-0.5">
                      {m.player1_name}{' '}
                      <span className="text-xs text-zinc-400 font-normal">
                        ({m.player1_faction || '—'})
                      </span>{' '}
                      <span className="text-amber-300 mx-1.5 tabular-nums">
                        {m.p1_total} - {m.p2_total}
                      </span>{' '}
                      {m.player2_name}{' '}
                      <span className="text-xs text-zinc-400 font-normal">
                        ({m.player2_faction || '—'})
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                    <span
                      className={
                        (m.p1_elo_delta ?? 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {m.player1_name.split(' ')[0]}: {m.p1_elo_before} →{' '}
                      {m.p1_elo_after} ({formatDelta(m.p1_elo_delta ?? 0)})
                    </span>
                    <span className="text-zinc-700">|</span>
                    <span
                      className={
                        (m.p2_elo_delta ?? 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {m.player2_name.split(' ')[0]}: {m.p2_elo_before} →{' '}
                      {m.p2_elo_after} ({formatDelta(m.p2_elo_delta ?? 0)})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Modal: Nuovo Tavolo */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-zinc-700 rounded-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">
                Nuovo Tavolo Warhammer
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            {/* Quick Create Warhammer Player */}
            <form
              onSubmit={handleQuickCreateWhPlayer}
              className="bg-black/70 border border-zinc-800 rounded-xl p-3 space-y-2"
            >
              <div className="text-xs font-bold uppercase text-amber-300">
                Nuovo Giocatore Warhammer Rapido
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={quickWhName}
                  onChange={(e) => setQuickWhName(e.target.value)}
                  placeholder="Nome giocatore *"
                  className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white placeholder-zinc-500"
                />
                <input
                  type="text"
                  value={quickWhNick}
                  onChange={(e) => setQuickWhNick(e.target.value)}
                  placeholder="Nickname (opzionale)"
                  className="sm:w-36 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white placeholder-zinc-500"
                />
                <button
                  type="submit"
                  disabled={creatingPlayer || !quickWhName.trim()}
                  className="touch-btn px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs disabled:opacity-50 shrink-0"
                >
                  {creatingPlayer ? 'Salvo...' : '+ Aggiungi'}
                </button>
              </div>
            </form>

            {players.length < 2 ? (
              <p className="text-sm text-amber-300">
                Aggiungi almeno 2 giocatori Warhammer qui sopra (o dalla Home) per
                aprire un tavolo.
              </p>
            ) : (
              <form onSubmit={handleCreateMatch} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold uppercase text-zinc-400 mb-1">
                    Numero Tavolo
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={tableNumber}
                    onChange={(e) => setTableNumber(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-700 rounded-xl px-3.5 py-2.5 text-white"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2 bg-black/70 border border-cyan-500/30 rounded-xl p-3">
                    <div className="text-xs font-bold text-cyan-300 uppercase">
                      Giocatore 1
                    </div>
                    <select
                      value={p1Id}
                      onChange={(e) =>
                        setP1Id(e.target.value ? Number(e.target.value) : '')
                      }
                      required
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm text-white"
                    >
                      <option value="">Seleziona giocatore...</option>
                      {players.map((p) => (
                        <option key={p.id} value={p.id} disabled={p.id === p2Id}>
                          {p.name} ({p.elo_rating})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      list="wh-factions"
                      value={p1Faction}
                      onChange={(e) => setP1Faction(e.target.value)}
                      placeholder="Fazione (es. Space Marines)"
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div className="space-y-2 bg-black/70 border border-rose-500/30 rounded-xl p-3">
                    <div className="text-xs font-bold text-rose-300 uppercase">
                      Giocatore 2
                    </div>
                    <select
                      value={p2Id}
                      onChange={(e) =>
                        setP2Id(e.target.value ? Number(e.target.value) : '')
                      }
                      required
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm text-white"
                    >
                      <option value="">Seleziona giocatore...</option>
                      {players.map((p) => (
                        <option key={p.id} value={p.id} disabled={p.id === p1Id}>
                          {p.name} ({p.elo_rating})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      list="wh-factions"
                      value={p2Faction}
                      onChange={(e) => setP2Faction(e.target.value)}
                      placeholder="Fazione (es. Orks)"
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </div>
                </div>

                <datalist id="wh-factions">
                  {FACTIONS_PRESET.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    className="touch-btn px-4 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-sm"
                  >
                    Annulla
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !p1Id || !p2Id || p1Id === p2Id}
                    className="touch-btn px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm disabled:opacity-50"
                  >
                    Avvia Tavolo
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Conferma Chiusura Partita */}
      {confirmCompleteMatch && confirmCompleteMatch.elo_preview && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-amber-500/50 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-lg font-bold text-white">
              Conferma Chiusura Tavolo {confirmCompleteMatch.table_number}
            </h3>
            <div className="bg-black border border-zinc-800 rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between font-bold text-white text-base">
                <span>{confirmCompleteMatch.player1_name}</span>
                <span className="tabular-nums text-amber-300">
                  {confirmCompleteMatch.p1_total} pt
                </span>
              </div>
              <div className="text-xs text-cyan-300 tabular-nums">
                Elo: {confirmCompleteMatch.player1_elo} →{' '}
                {confirmCompleteMatch.elo_preview.current.p1After} (
                {formatDelta(confirmCompleteMatch.elo_preview.current.p1Delta)})
              </div>

              <div className="border-t border-zinc-800 my-2" />

              <div className="flex justify-between font-bold text-white text-base">
                <span>{confirmCompleteMatch.player2_name}</span>
                <span className="tabular-nums text-amber-300">
                  {confirmCompleteMatch.p2_total} pt
                </span>
              </div>
              <div className="text-xs text-rose-300 tabular-nums">
                Elo: {confirmCompleteMatch.player2_elo} →{' '}
                {confirmCompleteMatch.elo_preview.current.p2After} (
                {formatDelta(confirmCompleteMatch.elo_preview.current.p2Delta)})
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCompleteMatch(null)}
                className="touch-btn px-4 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-sm"
              >
                Torna al Tavolo
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCompleteMatch(confirmCompleteMatch)}
                className="touch-btn px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm disabled:opacity-50"
              >
                Conferma e Salva Elo
              </button>
            </div>
          </div>
        </div>
      )}

      <QrCodeModal
        open={qrTarget !== null}
        title={qrTarget?.title ?? ''}
        subtitle={qrTarget?.subtitle}
        path={qrTarget?.path ?? '/play'}
        initialHost={pickDefaultLanHost(network)}
        hostOptions={buildHostOptions(network)}
        port={getActivePort(network)}
        onClose={() => setQrTarget(null)}
      />
    </div>
  );
};
