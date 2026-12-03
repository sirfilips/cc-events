import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Undo2, X } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatTimerClock,
  socket,
  useLiveTimer,
  useSocketStatus,
} from '../lib/socket';
import { LiveSnapshot, TimerState, TimersState, WhMatch } from '../types';

function formatDelta(delta: number | null): string {
  if (delta === null) return '0';
  return delta > 0 ? `+${delta}` : `${delta}`;
}

export const PlayerWarhammerPage: React.FC = () => {
  const { tableNumber } = useParams<{ tableNumber?: string }>();
  const parsedTable = tableNumber ? Number(tableNumber) : null;

  const [activeMatches, setActiveMatches] = useState<WhMatch[]>([]);
  const [timerState, setTimerState] = useState<TimerState | null>(null);
  const [activeSide, setActiveSide] = useState<'p1' | 'p2'>('p1');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [completedResult, setCompletedResult] = useState<WhMatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connected = useSocketStatus();
  const displaySeconds = useLiveTimer(timerState);

  const loadData = async () => {
    try {
      const snap = await api.getLiveSnapshot();
      setActiveMatches(snap.whActiveMatches);
      setTimerState(snap.timers.warhammer);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCompletedResult(null);
    setConfirmOpen(false);
    setActiveSide('p1');
  }, [tableNumber]);

  useEffect(() => {
    loadData();

    const onSnapshot = (snap: LiveSnapshot) => {
      setActiveMatches(snap.whActiveMatches);
      setTimerState(snap.timers.warhammer);
    };
    const onTimers = (t: TimersState) => setTimerState(t.warhammer);

    socket.on('live:snapshot', onSnapshot);
    socket.on('timers:state', onTimers);

    return () => {
      socket.off('live:snapshot', onSnapshot);
      socket.off('timers:state', onTimers);
    };
  }, []);

  const currentMatch = useMemo(() => {
    if (parsedTable === null || !Number.isFinite(parsedTable)) return null;
    return activeMatches.find((m) => m.table_number === parsedTable) ?? null;
  }, [activeMatches, parsedTable]);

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

  const handleComplete = async (match: WhMatch) => {
    setBusy(true);
    setError(null);
    try {
      const done = await api.completeWhMatch(match.id);
      setConfirmOpen(false);
      setCompletedResult(done);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const isWarning = displaySeconds > 0 && displaySeconds <= 900;
  const isExpired = displaySeconds <= 0;
  const timerBadgeClass = isExpired
    ? 'bg-red-950/80 border-red-500 text-red-300 animate-pulse'
    : isWarning
    ? 'bg-amber-950/70 border-amber-500 text-amber-300'
    : 'bg-zinc-900 border-zinc-700 text-emerald-300';

  const renderPlayerCard = (match: WhMatch, side: 'p1' | 'p2') => {
    const isP1 = side === 'p1';
    const name = isP1 ? match.player1_name : match.player2_name;
    const elo = isP1 ? match.player1_elo : match.player2_elo;
    const faction = isP1 ? match.player1_faction : match.player2_faction;
    const primary = isP1 ? match.p1_primary : match.p2_primary;
    const secondary = isP1 ? match.p1_secondary : match.p2_secondary;
    const br = isP1 ? match.p1_battle_ready : match.p2_battle_ready;
    const total = isP1 ? match.p1_total : match.p2_total;

    const primaryField = isP1 ? 'p1_primary' : 'p2_primary';
    const secondaryField = isP1 ? 'p1_secondary' : 'p2_secondary';
    const brField = isP1 ? 'p1_battle_ready' : 'p2_battle_ready';

    const accent = isP1
      ? 'border-cyan-500/40 bg-cyan-950/15'
      : 'border-rose-500/40 bg-rose-950/15';
    const badge = isP1
      ? 'bg-cyan-500/20 text-cyan-300'
      : 'bg-rose-500/20 text-rose-300';

    return (
      <div className={`rounded-2xl border p-4 space-y-3.5 ${accent}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-extrabold text-white truncate">
                {name}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-lg text-xs font-bold tabular-nums ${badge}`}
              >
                Elo {elo}
              </span>
            </div>
            <div className="text-xs sm:text-sm text-zinc-400 mt-0.5 truncate">
              {faction || 'Fazione non specificata'}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
              Totale
            </div>
            <div className="text-4xl sm:text-5xl font-black tabular-nums text-white leading-none">
              {total}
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
              {primary}
              <span className="text-xs text-zinc-500 font-normal">/50</span>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                adjustScore(match, primaryField, Math.max(0, primary - 1))
              }
              className="touch-btn min-h-[52px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 active:scale-95 text-white font-extrabold text-lg"
            >
              -1
            </button>
            <button
              type="button"
              onClick={() =>
                adjustScore(match, primaryField, Math.min(50, primary + 1))
              }
              className="touch-btn min-h-[52px] rounded-xl bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white font-extrabold text-lg"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() =>
                adjustScore(match, primaryField, Math.min(50, primary + 5))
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
              {secondary}
              <span className="text-xs text-zinc-500 font-normal">/40</span>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                adjustScore(match, secondaryField, Math.max(0, secondary - 1))
              }
              className="touch-btn min-h-[52px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 active:scale-95 text-white font-extrabold text-lg"
            >
              -1
            </button>
            <button
              type="button"
              onClick={() =>
                adjustScore(match, secondaryField, Math.min(40, secondary + 1))
              }
              className="touch-btn min-h-[52px] rounded-xl bg-cyan-700 hover:bg-cyan-600 active:scale-95 text-white font-extrabold text-lg"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() =>
                adjustScore(match, secondaryField, Math.min(40, secondary + 5))
              }
              className="touch-btn min-h-[52px] rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-black font-black text-lg"
            >
              +5
            </button>
          </div>
        </div>

        {/* Battle Ready */}
        <button
          type="button"
          onClick={() => adjustScore(match, brField, br === 10 ? 0 : 10)}
          className={`touch-btn w-full min-h-[52px] rounded-xl border font-bold text-sm sm:text-base flex items-center justify-between px-4 transition-all ${
            br === 10
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
              : 'bg-black/80 border-zinc-800 text-zinc-400 hover:border-zinc-600'
          }`}
        >
          <span>Battle Ready</span>
          <span className="font-black tabular-nums">
            {br === 10 ? '+10 PT (ATTIVO)' : '0 PT'}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex flex-col">
      {/* Compact Sticky Player Header */}
      <header className="sticky top-0 z-30 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {parsedTable !== null ? (
              <Link
                to="/play"
                className="touch-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs sm:text-sm font-bold shrink-0"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
                <span>Tavoli</span>
              </Link>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <Link
                  to="/"
                  className="touch-btn inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs sm:text-sm font-bold shrink-0"
                  title="Torna alla Home"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
                  <span>Home</span>
                </Link>
                <Link
                  to="/"
                  className="flex items-center gap-2 font-black text-white min-w-0"
                >
                  <img
                    src="/logo.png"
                    alt="CC-Events"
                    className="w-8 h-8 rounded-lg bg-white p-0.5 ring-1 ring-amber-400/70 object-contain shrink-0"
                  />
                  <span className="truncate text-sm sm:text-base">
                    <span className="hidden sm:inline">Warhammer </span>
                    <span className="text-amber-400">Giocatori</span>
                  </span>
                </Link>
              </div>
            )}

            {parsedTable !== null && (
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-500 text-black font-black text-xs sm:text-sm shrink-0">
                TAVOLO {parsedTable}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs sm:text-sm font-black tabular-nums ${timerBadgeClass}`}
              title="Timer di sala (sola lettura)"
            >
              <span>{formatTimerClock(displaySeconds)}</span>
            </div>

            <span
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-zinc-800 bg-zinc-900"
              title={connected ? 'Sincronizzato' : 'Offline'}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  connected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'
                }`}
              />
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-3 py-4 space-y-4">
        {error && (
          <div className="bg-red-950/70 border border-red-700 text-red-200 px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* TABLE SELECTOR (/play) */}
        {parsedTable === null && (
          <section className="space-y-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white">
                Seleziona il tuo Tavolo
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                Tocca il tavolo per segnare i punti Primary, Secondary, Battle
                Ready e aggiornare il proiettore in tempo reale.
              </p>
            </div>

            {loading ? (
              <div className="text-center py-12 text-zinc-400 text-sm">
                Caricamento tavoli...
              </div>
            ) : activeMatches.length === 0 ? (
              <div className="bg-zinc-950 border border-dashed border-zinc-800 rounded-2xl p-8 text-center space-y-2">
                <p className="text-zinc-300 font-semibold">
                  Nessun tavolo Warhammer attivo al momento.
                </p>
                <p className="text-xs text-zinc-500">
                  Chiedi al Tournament Organizer di aprire i tavoli dalla
                  console di sala.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeMatches.map((m) => (
                  <Link
                    key={m.id}
                    to={`/play/table/${m.table_number}`}
                    className="touch-btn bg-zinc-950 border border-zinc-800 hover:border-amber-500/70 active:scale-[0.99] rounded-2xl p-4 flex flex-col gap-3 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <span className="px-3 py-1 rounded-xl bg-amber-500 text-black font-black text-sm">
                        TAVOLO {m.table_number}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-bold">
                        Round {m.battle_round} / 5
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {m.player1_name}
                          </div>
                          <div className="text-xs text-zinc-400 truncate">
                            {m.player1_faction || 'Fazione N/D'}
                          </div>
                        </div>
                        <div className="text-2xl font-black tabular-nums text-cyan-300 shrink-0">
                          {m.p1_total}
                        </div>
                      </div>

                      <div className="border-t border-zinc-800/80" />

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {m.player2_name}
                          </div>
                          <div className="text-xs text-zinc-400 truncate">
                            {m.player2_faction || 'Fazione N/D'}
                          </div>
                        </div>
                        <div className="text-2xl font-black tabular-nums text-rose-300 shrink-0">
                          {m.p2_total}
                        </div>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* COMPLETED SUMMARY AFTER CLOSING */}
        {parsedTable !== null && completedResult && (
          <section className="bg-zinc-950 border border-emerald-500/50 rounded-2xl p-5 space-y-4">
            <h1 className="text-xl font-extrabold text-emerald-400">
              Partita Conclusa — Elo Assegnato
            </h1>

            <div className="bg-black border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    {completedResult.player1_name}
                  </div>
                  <div className="text-xs text-cyan-300 tabular-nums">
                    Elo: {completedResult.p1_elo_before} →{' '}
                    {completedResult.p1_elo_after} (
                    {formatDelta(completedResult.p1_elo_delta)})
                  </div>
                </div>
                <div className="text-3xl font-black tabular-nums text-amber-300 shrink-0">
                  {completedResult.p1_total}
                </div>
              </div>

              <div className="border-t border-zinc-800" />

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    {completedResult.player2_name}
                  </div>
                  <div className="text-xs text-rose-300 tabular-nums">
                    Elo: {completedResult.p2_elo_before} →{' '}
                    {completedResult.p2_elo_after} (
                    {formatDelta(completedResult.p2_elo_delta)})
                  </div>
                </div>
                <div className="text-3xl font-black tabular-nums text-amber-300 shrink-0">
                  {completedResult.p2_total}
                </div>
              </div>
            </div>

            <Link
              to="/play"
              className="touch-btn w-full min-h-[52px] rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black flex items-center justify-center"
            >
              Torna alla Lista Tavoli
            </Link>
          </section>
        )}

        {/* TABLE NOT FOUND */}
        {parsedTable !== null && !completedResult && !loading && !currentMatch && (
          <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-6 text-center space-y-3">
            <h1 className="text-lg font-bold text-white">
              Nessuna partita attiva al Tavolo {parsedTable}
            </h1>
            <p className="text-sm text-zinc-400">
              La partita potrebbe essere già stata chiusa oppure il tavolo non è
              stato ancora aperto dal TO.
            </p>
            <Link
              to="/play"
              className="touch-btn inline-flex items-center justify-center px-5 py-3 rounded-xl bg-amber-500 text-black font-black text-sm"
            >
              Vedi Tavoli Attivi
            </Link>
          </section>
        )}

        {/* ACTIVE MATCH SCOREBOARD (/play/table/:tableNumber) */}
        {parsedTable !== null && currentMatch && (
          <div className="space-y-4">
            {/* Compact Head-to-Head Summary Banner */}
            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 grid grid-cols-11 items-center gap-1">
              <div className="col-span-5 min-w-0">
                <div className="text-xs text-cyan-300 font-bold truncate">
                  {currentMatch.player1_name}
                </div>
                <div className="text-3xl font-black tabular-nums text-white leading-tight">
                  {currentMatch.p1_total}
                </div>
              </div>
              <div className="col-span-1 text-center text-xs font-black text-zinc-500">
                VS
              </div>
              <div className="col-span-5 min-w-0 text-right">
                <div className="text-xs text-rose-300 font-bold truncate">
                  {currentMatch.player2_name}
                </div>
                <div className="text-3xl font-black tabular-nums text-white leading-tight">
                  {currentMatch.p2_total}
                </div>
              </div>
            </div>

            {/* Battle Round & Undo Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-xl p-1">
                <span className="text-xs font-bold text-zinc-400 px-2">
                  Round
                </span>
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() =>
                      adjustScore(currentMatch, 'battle_round', r)
                    }
                    className={`touch-btn w-9 h-9 rounded-lg font-bold text-sm transition-colors ${
                      currentMatch.battle_round === r
                        ? 'bg-amber-500 text-black'
                        : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={currentMatch.undo_count === 0}
                onClick={() => handleUndo(currentMatch)}
                className="touch-btn flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-100 font-semibold text-xs sm:text-sm disabled:opacity-40"
              >
                <Undo2 className="w-4 h-4" strokeWidth={1.75} />
                <span>Annulla ({currentMatch.undo_count})</span>
              </button>
            </div>

            {/* Mobile Segmented Player Switcher (< md) */}
            <div className="grid grid-cols-2 gap-2 md:hidden">
              <button
                type="button"
                onClick={() => setActiveSide('p1')}
                className={`touch-btn min-h-[48px] rounded-xl px-3 py-2 text-left border transition-all ${
                  activeSide === 'p1'
                    ? 'bg-cyan-500/20 border-cyan-400 text-white'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                <div className="text-xs font-bold truncate">
                  {currentMatch.player1_name}
                </div>
                <div className="text-lg font-black tabular-nums text-cyan-300">
                  {currentMatch.p1_total} pt
                </div>
              </button>
              <button
                type="button"
                onClick={() => setActiveSide('p2')}
                className={`touch-btn min-h-[48px] rounded-xl px-3 py-2 text-left border transition-all ${
                  activeSide === 'p2'
                    ? 'bg-rose-500/20 border-rose-400 text-white'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                <div className="text-xs font-bold truncate">
                  {currentMatch.player2_name}
                </div>
                <div className="text-lg font-black tabular-nums text-rose-300">
                  {currentMatch.p2_total} pt
                </div>
              </button>
            </div>

            {/* Mobile Active Card */}
            <div className="md:hidden">
              {renderPlayerCard(currentMatch, activeSide)}
            </div>

            {/* Tablet/Desktop Side-by-Side Cards */}
            <div className="hidden md:grid md:grid-cols-2 gap-4">
              {renderPlayerCard(currentMatch, 'p1')}
              {renderPlayerCard(currentMatch, 'p2')}
            </div>

            {/* Elo Preview & Complete Button */}
            {currentMatch.elo_preview && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Posta in Palio Elo (MoV)
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  <span className="bg-black border border-zinc-800 px-2.5 py-1 rounded-lg">
                    {currentMatch.elo_preview.current.isDraw
                      ? 'Pareggio (|ΔP| ≤ 5)'
                      : currentMatch.p1_total > currentMatch.p2_total
                      ? `Vince ${currentMatch.player1_name.split(' ')[0]}`
                      : `Vince ${currentMatch.player2_name.split(' ')[0]}`}{' '}
                    ({currentMatch.elo_preview.current.multiplier.toFixed(2)}x)
                  </span>
                  <span className="text-cyan-300 font-bold tabular-nums">
                    {currentMatch.player1_name.split(' ')[0]}:{' '}
                    {formatDelta(currentMatch.elo_preview.current.p1Delta)}
                  </span>
                  <span className="text-rose-300 font-bold tabular-nums">
                    {currentMatch.player2_name.split(' ')[0]}:{' '}
                    {formatDelta(currentMatch.elo_preview.current.p2Delta)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className="touch-btn w-full min-h-[54px] rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-base"
                >
                  Chiudi Partita e Assegna Elo
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Confirmation Modal */}
      {confirmOpen && currentMatch && currentMatch.elo_preview && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-amber-500/50 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-lg font-bold text-white">
              Conferma Chiusura Tavolo {currentMatch.table_number}
            </h3>
            <div className="bg-black border border-zinc-800 rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between font-bold text-white text-base">
                <span className="truncate pr-2">{currentMatch.player1_name}</span>
                <span className="tabular-nums text-amber-300 shrink-0">
                  {currentMatch.p1_total} pt
                </span>
              </div>
              <div className="text-xs text-cyan-300 tabular-nums">
                Elo: {currentMatch.player1_elo} →{' '}
                {currentMatch.elo_preview.current.p1After} (
                {formatDelta(currentMatch.elo_preview.current.p1Delta)})
              </div>

              <div className="border-t border-zinc-800 my-2" />

              <div className="flex justify-between font-bold text-white text-base">
                <span className="truncate pr-2">{currentMatch.player2_name}</span>
                <span className="tabular-nums text-amber-300 shrink-0">
                  {currentMatch.p2_total} pt
                </span>
              </div>
              <div className="text-xs text-rose-300 tabular-nums">
                Elo: {currentMatch.player2_elo} →{' '}
                {currentMatch.elo_preview.current.p2After} (
                {formatDelta(currentMatch.elo_preview.current.p2Delta)})
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="touch-btn px-4 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-sm"
              >
                Annulla
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleComplete(currentMatch)}
                className="touch-btn px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm disabled:opacity-50"
              >
                Conferma e Salva Elo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
