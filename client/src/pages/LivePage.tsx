import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';
import {
  buildSplitMagicSlides,
  computeFitItems,
  paginateItems,
  useAutoPagination,
  useAutoSlideIndex,
  useElementHeight,
} from '../lib/pagination';
import {
  formatTimerClock,
  socket,
  useLiveTimer,
  useSocketStatus,
} from '../lib/socket';
import {
  LiveSnapshot,
  ProjectorScreensState,
  TimerState,
  TimersState,
} from '../types';

export type LiveChannel = 'selector' | 'warhammer' | 'magic' | 'split';

interface LivePageProps {
  channel: LiveChannel;
}

function formatDelta(delta: number | null): string {
  if (delta === null) return '—';
  return delta > 0 ? `+${delta}` : `${delta}`;
}

interface PageIndicatorProps {
  pageIndex: number;
  totalPages: number;
  accent?: 'amber' | 'indigo' | 'cyan';
  hint?: string;
}

const PageIndicator: React.FC<PageIndicatorProps> = ({
  pageIndex,
  totalPages,
  accent = 'amber',
  hint,
}) => {
  if (totalPages <= 1 && !hint) return null;

  const activeDot =
    accent === 'indigo'
      ? 'bg-indigo-400'
      : accent === 'cyan'
      ? 'bg-cyan-400'
      : 'bg-amber-400';

  return (
    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 shrink-0">
      {totalPages > 1 && (
        <>
          <span className="tabular-nums">
            Pag. {pageIndex + 1}/{totalPages}
          </span>
          <span className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === pageIndex ? `w-3 ${activeDot}` : 'w-1.5 bg-zinc-600'
                }`}
              />
            ))}
          </span>
        </>
      )}
      {hint && <span className="text-zinc-400 font-semibold">• {hint}</span>}
    </div>
  );
};

interface WarhammerScreenProps {
  snapshot: LiveSnapshot;
  displaySeconds: number;
  timerState: TimerState | null;
  connected: boolean;
  compact?: boolean;
}

const WarhammerScreen: React.FC<WarhammerScreenProps> = ({
  snapshot,
  displaySeconds,
  timerState,
  connected,
  compact = false,
}) => {
  const mode = snapshot.screens.warhammer.mode;
  const isWarning = displaySeconds > 0 && displaySeconds <= 900;
  const isExpired = displaySeconds <= 0;

  const [eloBodyRef, eloHeight] = useElementHeight();
  const eloPageSize = computeFitItems(
    eloHeight,
    compact
      ? { headerHeight: 40, rowHeight: 45, min: 4, max: 16, fallback: 8 }
      : { headerHeight: 50, rowHeight: 61, min: 4, max: 16, fallback: 8 }
  );

  const matchesPage = useAutoPagination(
    snapshot.whActiveMatches,
    compact ? 4 : 8,
    9000
  );
  const eloPage = useAutoPagination(snapshot.whLeaderboard, eloPageSize, 9000);

  const timerStyle = isExpired
    ? 'text-red-400 border-red-500/80 bg-red-950/60 animate-pulse'
    : isWarning
    ? 'text-amber-300 border-amber-400/80 bg-amber-950/50'
    : 'text-emerald-300 border-emerald-500/40 bg-zinc-950';

  if (mode === 'warhammer_elo') {
    return (
      <div className="flex flex-col gap-3 h-full min-h-0">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.png"
              alt="CC-Events"
              className={`${
                compact ? 'w-10 h-10' : 'w-12 h-12'
              } rounded-xl bg-white p-0.5 ring-2 ring-amber-400/80 object-contain shrink-0`}
            />
            <div className="min-w-0">
              <h1
                className={`${
                  compact ? 'text-2xl' : 'text-4xl'
                } font-black uppercase tracking-tight text-white truncate`}
              >
                Classifica Elo Warhammer
              </h1>
              <p
                className={`${
                  compact ? 'text-xs' : 'text-lg'
                } text-zinc-400 font-semibold`}
              >
                {snapshot.whLeaderboard.length} Giocatori in Ranking (MoV)
              </p>
            </div>
          </div>
          <PageIndicator
            pageIndex={eloPage.pageIndex}
            totalPages={eloPage.totalPages}
            accent="amber"
          />
        </header>

        <div
          ref={eloBodyRef}
          className="bg-zinc-950 border-2 border-zinc-800 rounded-3xl overflow-hidden flex-1 min-h-0"
        >
          <table className="w-full text-left">
            <thead>
              <tr
                className={`bg-black border-b border-zinc-800 text-zinc-400 uppercase tracking-wider ${
                  compact ? 'h-[40px] text-xs' : 'h-[50px] text-base'
                }`}
              >
                <th className={compact ? 'py-0 px-3' : 'py-0 px-6'}>Pos.</th>
                <th className={compact ? 'py-0 px-3' : 'py-0 px-6'}>
                  Giocatore
                </th>
                <th
                  className={`${
                    compact ? 'py-0 px-3' : 'py-0 px-6'
                  } text-right`}
                >
                  Partite
                </th>
                <th
                  className={`${
                    compact ? 'py-0 px-3' : 'py-0 px-6'
                  } text-right`}
                >
                  Var.
                </th>
                <th
                  className={`${
                    compact ? 'py-0 px-3' : 'py-0 px-6'
                  } text-right`}
                >
                  Elo
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {eloPage.pageItems.map((p, idx) => {
                const globalRank = eloPage.startIndex + idx + 1;
                const rankBadge =
                  globalRank === 1
                    ? 'bg-amber-400 text-black'
                    : globalRank === 2
                    ? 'bg-zinc-300 text-black'
                    : globalRank === 3
                    ? 'bg-amber-700 text-white'
                    : 'bg-zinc-900 border border-zinc-800 text-zinc-300';
                return (
                  <tr
                    key={p.id}
                    className={`whitespace-nowrap ${
                      compact ? 'h-[44px] text-base' : 'h-[60px] text-2xl'
                    }`}
                  >
                    <td className={compact ? 'py-0 px-3' : 'py-0 px-6'}>
                      <span
                        className={`inline-flex ${
                          compact ? 'w-7 h-7 text-xs' : 'w-10 h-10'
                        } rounded-xl items-center justify-center font-black ${rankBadge}`}
                      >
                        {globalRank}
                      </span>
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-6'
                      } font-extrabold text-white`}
                    >
                      <div className="truncate max-w-[260px]">
                        {p.name}{' '}
                        {!compact && p.nickname && (
                          <span className="text-lg text-amber-400 font-semibold ml-2">
                            &quot;{p.nickname}&quot;
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-6'
                      } text-right tabular-nums text-zinc-300 font-bold`}
                    >
                      {p.matches_played}
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-6'
                      } text-right tabular-nums font-black`}
                    >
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
                    <td
                      className={`${
                        compact ? 'py-0 px-3 text-lg' : 'py-0 px-6 text-3xl'
                      } text-right font-black tabular-nums text-amber-300`}
                    >
                      {p.elo_rating}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/logo.png"
            alt="CC-Events"
            className={`${
              compact ? 'w-10 h-10' : 'w-12 h-12'
            } rounded-xl bg-white p-0.5 ring-2 ring-amber-400/80 object-contain shrink-0`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1
                className={`${
                  compact ? 'text-2xl' : 'text-3xl sm:text-4xl'
                } font-black tracking-tight text-white uppercase`}
              >
                Warhammer <span className="text-amber-400">Live</span>
              </h1>
              <PageIndicator
                pageIndex={matchesPage.pageIndex}
                totalPages={matchesPage.totalPages}
                accent="amber"
              />
            </div>
            <p
              className={`${
                compact ? 'text-xs' : 'text-base'
              } text-zinc-400 font-semibold flex items-center gap-2`}
            >
              <span>{snapshot.whActiveMatches.length} Tavoli Attivi</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    connected ? 'bg-emerald-500' : 'bg-red-500'
                  }`}
                />
                {connected ? 'Live' : 'Offline'}
              </span>
            </p>
          </div>
        </div>

        <div
          className={`${
            compact ? 'px-4 py-2' : 'px-7 py-3'
          } rounded-2xl border-2 shrink-0 text-right ${timerStyle}`}
        >
          <div className="text-[11px] uppercase font-black tracking-widest opacity-80">
            {isExpired
              ? 'TEMPO SCADUTO'
              : timerState?.isRunning
              ? 'TEMPO DI SALA'
              : 'TIMER IN PAUSA'}
          </div>
          <div
            className={`${
              compact ? 'text-3xl sm:text-4xl' : 'text-5xl sm:text-7xl'
            } font-black tabular-nums leading-none`}
          >
            {formatTimerClock(displaySeconds)}
          </div>
        </div>
      </header>

      {snapshot.whActiveMatches.length === 0 ? (
        <div className="flex-1 flex items-center justify-center min-h-0">
          <div className="text-center space-y-2 border border-dashed border-zinc-800 rounded-3xl px-8 py-12">
            <div
              className={`${
                compact ? 'text-xl' : 'text-3xl'
              } font-bold text-zinc-400`}
            >
              Nessun tavolo Warhammer attivo
            </div>
            <div
              className={`${compact ? 'text-sm' : 'text-lg'} text-zinc-500`}
            >
              Apri un tavolo dal tablet per visualizzare i punteggi in diretta.
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`grid gap-3 flex-1 min-h-0 content-start ${
            compact
              ? matchesPage.pageItems.length === 1
                ? 'grid-cols-1'
                : 'grid-cols-1 sm:grid-cols-2'
              : matchesPage.pageItems.length === 1
              ? 'grid-cols-1 max-w-4xl mx-auto w-full'
              : matchesPage.pageItems.length <= 4
              ? 'grid-cols-1 md:grid-cols-2'
              : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
          }`}
        >
          {matchesPage.pageItems.map((m) => (
            <div
              key={m.id}
              className={`bg-zinc-950 border-2 border-zinc-800 rounded-2xl ${
                compact ? 'p-3 gap-2' : 'p-3.5 gap-2.5'
              } flex flex-col justify-between shadow-lg`}
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span
                  className={`px-2.5 py-0.5 rounded-xl bg-amber-500 text-black font-black ${
                    compact ? 'text-xs' : 'text-lg'
                  }`}
                >
                  TAVOLO {m.table_number}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 font-bold ${
                    compact ? 'text-xs' : 'text-base'
                  }`}
                >
                  Round {m.battle_round} / 5
                </span>
              </div>

              {/* Player 1 */}
              <div
                className={`bg-black/80 border border-cyan-500/35 rounded-xl ${
                  compact ? 'p-2' : 'p-2.5'
                } flex items-center justify-between gap-2`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`${
                        compact ? 'text-sm' : 'text-xl'
                      } font-black text-white truncate`}
                    >
                      {m.player1_name}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[11px] font-extrabold tabular-nums shrink-0">
                      {m.player1_elo}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {m.player1_faction || 'Fazione N/D'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 flex gap-2.5 tabular-nums font-semibold">
                    <span>P:{m.p1_primary}</span>
                    <span>S:{m.p1_secondary}</span>
                    <span>BR:{m.p1_battle_ready}</span>
                  </div>
                </div>
                <div
                  className={`${
                    compact ? 'text-3xl' : 'text-5xl'
                  } font-black tabular-nums text-cyan-300 shrink-0`}
                >
                  {m.p1_total}
                </div>
              </div>

              {/* Player 2 */}
              <div
                className={`bg-black/80 border border-rose-500/35 rounded-xl ${
                  compact ? 'p-2' : 'p-2.5'
                } flex items-center justify-between gap-2`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`${
                        compact ? 'text-sm' : 'text-xl'
                      } font-black text-white truncate`}
                    >
                      {m.player2_name}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[11px] font-extrabold tabular-nums shrink-0">
                      {m.player2_elo}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {m.player2_faction || 'Fazione N/D'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 flex gap-2.5 tabular-nums font-semibold">
                    <span>P:{m.p2_primary}</span>
                    <span>S:{m.p2_secondary}</span>
                    <span>BR:{m.p2_battle_ready}</span>
                  </div>
                </div>
                <div
                  className={`${
                    compact ? 'text-3xl' : 'text-5xl'
                  } font-black tabular-nums text-rose-300 shrink-0`}
                >
                  {m.p2_total}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface MagicScreenProps {
  snapshot: LiveSnapshot;
  mtgSeconds: number;
  mtgTimerState: TimerState | null;
  compact?: boolean;
}

const MagicScreen: React.FC<MagicScreenProps> = ({
  snapshot,
  mtgSeconds,
  mtgTimerState,
  compact = false,
}) => {
  const mode = snapshot.screens.magic.mode;
  const mtgIsWarning = mtgSeconds > 0 && mtgSeconds <= 300;
  const mtgIsExpired = mtgSeconds <= 0;
  const mtgTimerStyle = mtgIsExpired
    ? 'text-red-400 border-red-500/80 bg-red-950/60 animate-pulse'
    : mtgIsWarning
    ? 'text-amber-300 border-amber-400/80 bg-amber-950/50'
    : 'text-indigo-200 border-indigo-500/40 bg-zinc-950';

  const [leagueBodyRef, leagueHeight] = useElementHeight();
  const [splitBodyRef, splitHeight] = useElementHeight();
  const [leftBodyRef, leftHeight] = useElementHeight();
  const [rightBodyRef, rightHeight] = useElementHeight();

  const leaguePageSize = computeFitItems(
    leagueHeight,
    compact
      ? { headerHeight: 40, rowHeight: 43, min: 4, max: 16, fallback: 8 }
      : { headerHeight: 50, rowHeight: 57, min: 4, max: 16, fallback: 8 }
  );
  const seatingPageSize = computeFitItems(
    compact ? splitHeight : leftHeight,
    compact
      ? { rowHeight: 44, gap: 8, columns: 2, min: 2, max: 10, fallback: 10 }
      : { rowHeight: 48, gap: 10, columns: 2, min: 2, max: 12, fallback: 12 }
  );
  const pairingsPageSize = computeFitItems(leftHeight, {
    rowHeight: 54,
    gap: 8,
    min: 3,
    max: 12,
    fallback: 7,
  });
  const standingsPageSize = computeFitItems(rightHeight, {
    headerHeight: 38,
    rowHeight: 47,
    min: 4,
    max: 16,
    fallback: 8,
  });
  const splitPairingsPageSize = computeFitItems(splitHeight, {
    rowHeight: 48,
    gap: 8,
    min: 3,
    max: 10,
    fallback: 7,
  });
  const splitStandingsPageSize = computeFitItems(splitHeight, {
    headerHeight: 36,
    rowHeight: 41,
    min: 4,
    max: 14,
    fallback: 8,
  });

  const leagueStandings = snapshot.magicLeague?.standings ?? [];
  const leaguePage = useAutoPagination(leagueStandings, leaguePageSize, 9000);

  const magicEvent = snapshot.magicEvent;
  const eventPlayers = magicEvent?.players ?? [];
  const currentRound = magicEvent?.event.current_round ?? 0;
  const currentRoundPairings = useMemo(
    () =>
      (magicEvent?.pairings ?? []).filter(
        (pr) => pr.round_number === currentRound
      ),
    [magicEvent?.pairings, currentRound]
  );
  const eventStandings = magicEvent?.standings ?? [];

  const seatingPage = useAutoPagination(eventPlayers, seatingPageSize, 9000);
  const pairingsPage = useAutoPagination(
    currentRoundPairings,
    pairingsPageSize,
    9000
  );
  const standingsPage = useAutoPagination(
    eventStandings,
    standingsPageSize,
    9000
  );

  const splitSlides = useMemo(
    () =>
      buildSplitMagicSlides(
        currentRoundPairings.length,
        eventStandings.length,
        splitPairingsPageSize,
        splitStandingsPageSize
      ),
    [
      currentRoundPairings.length,
      eventStandings.length,
      splitPairingsPageSize,
      splitStandingsPageSize,
    ]
  );
  const splitSlideIdx = useAutoSlideIndex(splitSlides.length, 9000);
  const activeSplitSlide = splitSlides[splitSlideIdx] ?? null;

  if (mode === 'magic_league') {
    return (
      <div className="flex flex-col gap-3 h-full min-h-0">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.png"
              alt="CC-Events"
              className={`${
                compact ? 'w-10 h-10' : 'w-12 h-12'
              } rounded-xl bg-white p-0.5 ring-2 ring-indigo-400/80 object-contain shrink-0`}
            />
            <div className="min-w-0">
              <h1
                className={`${
                  compact ? 'text-2xl' : 'text-4xl'
                } font-black uppercase tracking-tight text-white truncate`}
              >
                {snapshot.magicLeague?.league.name ??
                  'Lega Magic: The Gathering'}
              </h1>
              <p
                className={`${
                  compact ? 'text-xs' : 'text-lg'
                } text-zinc-400 font-semibold`}
              >
                {snapshot.magicLeague
                  ? `${snapshot.magicLeague.league.season || 'Stagione'} • ${
                      snapshot.magicLeague.events.length
                    } Serate • ${leagueStandings.length} Giocatori`
                  : 'Nessuna lega attiva'}
              </p>
            </div>
          </div>
          <PageIndicator
            pageIndex={leaguePage.pageIndex}
            totalPages={leaguePage.totalPages}
            accent="indigo"
          />
        </header>

        {!snapshot.magicLeague ? (
          <div className="flex-1 flex items-center justify-center text-xl text-zinc-500">
            Crea una lega Magic dal tablet per mostrarla qui.
          </div>
        ) : (
          <div
            ref={leagueBodyRef}
            className="bg-zinc-950 border-2 border-zinc-800 rounded-3xl overflow-hidden flex-1 min-h-0"
          >
            <table className="w-full text-left">
              <thead>
                <tr
                  className={`bg-black border-b border-zinc-800 text-zinc-400 uppercase ${
                    compact ? 'h-[40px] text-xs' : 'h-[50px] text-base'
                  }`}
                >
                  <th className={compact ? 'py-0 px-3' : 'py-0 px-5'}>#</th>
                  <th className={compact ? 'py-0 px-3' : 'py-0 px-5'}>
                    Giocatore
                  </th>
                  <th
                    className={`${
                      compact ? 'py-0 px-3' : 'py-0 px-5'
                    } text-right`}
                  >
                    Serate
                  </th>
                  <th
                    className={`${
                      compact ? 'py-0 px-3' : 'py-0 px-5'
                    } text-right`}
                  >
                    W-L-D
                  </th>
                  <th
                    className={`${
                      compact ? 'py-0 px-3' : 'py-0 px-5'
                    } text-right`}
                  >
                    OMW%
                  </th>
                  <th
                    className={`${
                      compact ? 'py-0 px-3' : 'py-0 px-5'
                    } text-right`}
                  >
                    Punti
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {leaguePage.pageItems.map((row) => (
                  <tr
                    key={row.player_id}
                    className={`whitespace-nowrap ${
                      compact ? 'h-[42px] text-base' : 'h-[56px] text-2xl'
                    }`}
                  >
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-5'
                      } font-black text-zinc-400`}
                    >
                      {row.rank}
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-5'
                      } font-extrabold text-white`}
                    >
                      <div className="truncate max-w-[240px]">{row.name}</div>
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-5'
                      } text-right tabular-nums text-zinc-300`}
                    >
                      {row.events_played}
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-5'
                      } text-right tabular-nums text-zinc-300`}
                    >
                      {row.match_wins}-{row.match_losses}-{row.match_draws}
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3' : 'py-0 px-5'
                      } text-right tabular-nums text-zinc-300`}
                    >
                      {row.omw_pct.toFixed(1)}%
                    </td>
                    <td
                      className={`${
                        compact ? 'py-0 px-3 text-xl' : 'py-0 px-5 text-3xl'
                      } text-right font-black tabular-nums text-amber-300`}
                    >
                      {row.match_points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  const splitPairingsSlice =
    activeSplitSlide?.kind === 'pairings'
      ? paginateItems(
          currentRoundPairings,
          splitPairingsPageSize,
          activeSplitSlide.pageIndex
        )
      : null;
  const splitStandingsSlice =
    activeSplitSlide?.kind === 'standings'
      ? paginateItems(
          eventStandings,
          splitStandingsPageSize,
          activeSplitSlide.pageIndex
        )
      : null;

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-800 pb-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/logo.png"
            alt="CC-Events"
            className={`${
              compact ? 'w-10 h-10' : 'w-12 h-12'
            } rounded-xl bg-white p-0.5 ring-2 ring-indigo-400/80 object-contain shrink-0`}
          />
          <div className="min-w-0">
            <h1
              className={`${
                compact ? 'text-2xl' : 'text-3xl sm:text-4xl'
              } font-black uppercase tracking-tight text-white truncate`}
            >
              {magicEvent?.event.name ?? 'Torneo Magic: The Gathering'}
            </h1>
            <p
              className={`${
                compact ? 'text-xs' : 'text-lg'
              } text-zinc-400 font-semibold`}
            >
              {magicEvent
                ? `Formato: ${magicEvent.event.format.toUpperCase()} • ${
                    magicEvent.event.current_round > 0
                      ? `Turno ${magicEvent.event.current_round}/${magicEvent.event.total_rounds}`
                      : `Iscrizioni (${magicEvent.event.total_rounds} Turni)`
                  } • ${magicEvent.players.length} Giocatori`
                : 'Nessun evento Magic selezionato'}
            </p>
          </div>
        </div>

        <div
          className={`${
            compact ? 'px-4 py-2' : 'px-6 py-2.5'
          } rounded-2xl border-2 shrink-0 text-right ${mtgTimerStyle}`}
        >
          <div className="text-[11px] uppercase font-black tracking-widest opacity-80">
            {mtgIsExpired
              ? 'TEMPO SCADUTO — 5 TURNI'
              : mtgTimerState?.isRunning
              ? 'TIMER TURNO'
              : 'TIMER IN PAUSA'}
          </div>
          <div
            className={`${
              compact ? 'text-3xl sm:text-4xl' : 'text-5xl sm:text-6xl'
            } font-black tabular-nums leading-none`}
          >
            {formatTimerClock(mtgSeconds)}
          </div>
        </div>
      </header>

      {!magicEvent ? (
        <div className="flex-1 flex items-center justify-center text-xl text-zinc-500">
          Crea un evento Magic dal tablet per mostrarlo qui.
        </div>
      ) : compact ? (
        /* SPLIT SCREEN RIGHT PANEL: Full-height rotating Pairings -> Standings */
        <div className="flex-1 min-h-0 flex flex-col">
          {currentRound === 0 ? (
            <div className="bg-zinc-950 border-2 border-zinc-800 rounded-3xl p-4 flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <h2 className="text-lg font-black text-indigo-300 uppercase">
                  Posti al Tavolo (Pod Seating)
                </h2>
                <PageIndicator
                  pageIndex={seatingPage.pageIndex}
                  totalPages={seatingPage.totalPages}
                  accent="cyan"
                />
              </div>
              <div
                ref={splitBodyRef}
                className="flex-1 min-h-0 overflow-hidden"
              >
                <div className="grid grid-cols-2 gap-2 content-start">
                  {seatingPage.pageItems.map((p) => (
                    <div
                      key={p.player_id}
                      className="h-[44px] bg-black border border-zinc-800 rounded-xl px-3 flex items-center gap-2 font-bold text-sm"
                    >
                      <span className="px-2 py-0.5 rounded-lg bg-cyan-500/20 text-cyan-300 font-black shrink-0">
                        #{p.seat_number ?? '?'}
                      </span>
                      <span className="truncate">{p.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : activeSplitSlide?.kind === 'standings' && splitStandingsSlice ? (
            <div className="bg-zinc-950 border-2 border-zinc-800 rounded-3xl p-4 flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <h2 className="text-lg font-black text-amber-300 uppercase">
                  Classifica Live
                </h2>
                <PageIndicator
                  pageIndex={splitStandingsSlice.pageIndex}
                  totalPages={splitStandingsSlice.totalPages}
                  accent="amber"
                  hint={
                    currentRoundPairings.length > 0 ? 'poi Abbinamenti' : undefined
                  }
                />
              </div>
              <div
                ref={splitBodyRef}
                className="flex-1 min-h-0 overflow-hidden"
              >
                <table className="w-full text-left">
                  <thead>
                    <tr className="h-[34px] border-b border-zinc-800 text-zinc-400 uppercase text-xs whitespace-nowrap">
                      <th className="py-0 px-2">#</th>
                      <th className="py-0 px-2">Giocatore</th>
                      <th className="py-0 px-2 text-right">MP</th>
                      <th className="py-0 px-2 text-right">OMW%</th>
                      <th className="py-0 px-2 text-right">GW%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/80 text-base">
                    {splitStandingsSlice.pageItems.map((row) => (
                      <tr
                        key={row.player_id}
                        className={`h-[40px] whitespace-nowrap ${
                          row.dropped ? 'opacity-50' : ''
                        }`}
                      >
                        <td className="py-0 px-2 font-black text-zinc-400">
                          {row.rank}
                        </td>
                        <td className="py-0 px-2 font-bold text-white">
                          <div className="truncate max-w-[180px]">
                            {row.name}
                          </div>
                        </td>
                        <td className="py-0 px-2 text-right font-black tabular-nums text-amber-300">
                          {row.match_points}
                        </td>
                        <td className="py-0 px-2 text-right tabular-nums text-zinc-300 text-sm">
                          {row.omw_pct.toFixed(1)}%
                        </td>
                        <td className="py-0 px-2 text-right tabular-nums text-zinc-300 text-sm">
                          {row.gw_pct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-zinc-950 border-2 border-zinc-800 rounded-3xl p-4 flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <h2 className="text-lg font-black text-indigo-300 uppercase">
                  Abbinamenti Turno {currentRound}/{magicEvent.event.total_rounds}
                </h2>
                <PageIndicator
                  pageIndex={splitPairingsSlice?.pageIndex ?? 0}
                  totalPages={splitPairingsSlice?.totalPages ?? 1}
                  accent="indigo"
                  hint={eventStandings.length > 0 ? 'poi Classifica' : undefined}
                />
              </div>
              <div
                ref={splitBodyRef}
                className="flex-1 min-h-0 overflow-hidden space-y-2"
              >
                {(splitPairingsSlice?.pageItems ?? []).map((pr) => (
                  <div
                    key={pr.id}
                    className={`h-[48px] rounded-2xl border px-3.5 flex items-center justify-between gap-2 ${
                      pr.status === 'completed'
                        ? 'bg-black/70 border-emerald-700/50'
                        : 'bg-black border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="px-2 py-0.5 rounded-lg bg-zinc-900 text-amber-300 font-black text-xs shrink-0 border border-zinc-800">
                        T{pr.table_number}
                      </span>
                      <span className="text-base font-bold text-white truncate">
                        {pr.player1_name}
                      </span>
                      <span className="text-xs text-zinc-500 font-black shrink-0">
                        vs
                      </span>
                      <span className="text-base font-bold text-white truncate">
                        {pr.is_bye ? (
                          <span className="text-amber-300">BYE</span>
                        ) : (
                          pr.player2_name
                        )}
                      </span>
                    </div>
                    <div className="shrink-0 text-base font-black tabular-nums">
                      {pr.status === 'completed' ? (
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-300">
                          {pr.p1_wins} - {pr.p2_wins}
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-300 text-xs uppercase">
                          In corso
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* FULL SCREEN MAGIC EVENT: Two independent paginated columns */
        <div className="grid grid-cols-1 grid-rows-2 lg:grid-rows-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
          {/* Left: Current Round Pairings or Seating */}
          <div className="lg:col-span-6 bg-zinc-950 border-2 border-zinc-800 rounded-3xl p-4 flex flex-col gap-3 min-h-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-2xl font-black text-indigo-300 uppercase">
                {currentRound === 0
                  ? 'Posti al Tavolo (Pod Seating)'
                  : `Abbinamenti Turno ${currentRound}/${magicEvent.event.total_rounds}`}
              </h2>
              {currentRound === 0 ? (
                <PageIndicator
                  pageIndex={seatingPage.pageIndex}
                  totalPages={seatingPage.totalPages}
                  accent="cyan"
                />
              ) : (
                <PageIndicator
                  pageIndex={pairingsPage.pageIndex}
                  totalPages={pairingsPage.totalPages}
                  accent="indigo"
                />
              )}
            </div>

            <div
              ref={leftBodyRef}
              className="flex-1 min-h-0 overflow-hidden"
            >
              {currentRound === 0 ? (
                <div className="grid grid-cols-2 gap-2.5 content-start">
                  {seatingPage.pageItems.map((p) => (
                    <div
                      key={p.player_id}
                      className="h-[48px] bg-black border border-zinc-800 rounded-xl px-3 flex items-center gap-2 font-bold text-xl"
                    >
                      <span className="px-2 py-0.5 rounded-lg bg-cyan-500/20 text-cyan-300 font-black shrink-0">
                        #{p.seat_number ?? '?'}
                      </span>
                      <span className="truncate">{p.name}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {pairingsPage.pageItems.map((pr) => (
                    <div
                      key={pr.id}
                      className={`h-[54px] rounded-2xl border px-3.5 flex items-center justify-between gap-2 ${
                        pr.status === 'completed'
                          ? 'bg-black/70 border-emerald-700/50'
                          : 'bg-black border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="px-2 py-0.5 rounded-lg bg-zinc-900 text-amber-300 font-black text-xs shrink-0 border border-zinc-800">
                          T{pr.table_number}
                        </span>
                        <span className="text-xl font-bold text-white truncate">
                          {pr.player1_name}
                        </span>
                        <span className="text-xs text-zinc-500 font-black shrink-0">
                          vs
                        </span>
                        <span className="text-xl font-bold text-white truncate">
                          {pr.is_bye ? (
                            <span className="text-amber-300">BYE</span>
                          ) : (
                            pr.player2_name
                          )}
                        </span>
                      </div>
                      <div className="shrink-0 text-xl font-black tabular-nums">
                        {pr.status === 'completed' ? (
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-300">
                            {pr.p1_wins} - {pr.p2_wins}
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-300 text-xs uppercase">
                            In corso
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Standings */}
          <div className="lg:col-span-6 bg-zinc-950 border-2 border-zinc-800 rounded-3xl p-4 flex flex-col gap-3 min-h-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-2xl font-black text-amber-300 uppercase">
                Classifica Live
              </h2>
              <PageIndicator
                pageIndex={standingsPage.pageIndex}
                totalPages={standingsPage.totalPages}
                accent="amber"
              />
            </div>
            <div
              ref={rightBodyRef}
              className="flex-1 min-h-0 overflow-hidden"
            >
              <table className="w-full text-left">
                <thead>
                  <tr className="h-[36px] border-b border-zinc-800 text-zinc-400 uppercase text-sm whitespace-nowrap">
                    <th className="py-0 px-2">#</th>
                    <th className="py-0 px-2">Giocatore</th>
                    <th className="py-0 px-2 text-right">MP</th>
                    <th className="py-0 px-2 text-right">OMW%</th>
                    <th className="py-0 px-2 text-right">GW%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 text-xl">
                  {standingsPage.pageItems.map((row) => (
                    <tr
                      key={row.player_id}
                      className={`h-[46px] whitespace-nowrap ${
                        row.dropped ? 'opacity-50' : ''
                      }`}
                    >
                      <td className="py-0 px-2 font-black text-zinc-400">
                        {row.rank}
                      </td>
                      <td className="py-0 px-2 font-bold text-white">
                        <div className="truncate max-w-[200px]">
                          {row.name}
                        </div>
                      </td>
                      <td className="py-0 px-2 text-right font-black tabular-nums text-amber-300">
                        {row.match_points}
                      </td>
                      <td className="py-0 px-2 text-right tabular-nums text-zinc-300 text-lg">
                        {row.omw_pct.toFixed(1)}%
                      </td>
                      <td className="py-0 px-2 text-right tabular-nums text-zinc-300 text-lg">
                        {row.gw_pct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const LivePage: React.FC<LivePageProps> = ({ channel }) => {
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [timersState, setTimersState] = useState<TimersState | null>(null);
  const connected = useSocketStatus();

  const whSeconds = useLiveTimer(timersState?.warhammer ?? null);
  const mtgSeconds = useLiveTimer(timersState?.magic ?? null);

  useEffect(() => {
    if (channel === 'selector') return;

    api
      .getLiveSnapshot()
      .then((snap) => {
        setSnapshot(snap);
        setTimersState(snap.timers);
      })
      .catch(() => {});

    const onSnapshot = (snap: LiveSnapshot) => {
      setSnapshot(snap);
      setTimersState(snap.timers);
    };
    const onTimers = (t: TimersState) => {
      setTimersState(t);
    };
    const onProjector = (screens: ProjectorScreensState) => {
      setSnapshot((prev) => (prev ? { ...prev, screens } : prev));
    };

    socket.on('live:snapshot', onSnapshot);
    socket.on('timers:state', onTimers);
    socket.on('projector:state', onProjector);

    return () => {
      socket.off('live:snapshot', onSnapshot);
      socket.off('timers:state', onTimers);
      socket.off('projector:state', onProjector);
    };
  }, [channel]);

  if (channel === 'selector') {
    return (
      <div className="min-h-screen bg-black text-white p-8 flex flex-col items-center justify-center gap-8">
        <div className="text-center space-y-3">
          <img
            src="/logo.png"
            alt="CC-Events"
            className="w-20 h-20 rounded-2xl bg-white p-1 ring-2 ring-amber-400 mx-auto object-contain"
          />
          <div className="text-xs font-bold uppercase tracking-widest text-indigo-300">
            Schermi Proiettori LAN
          </div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight">
            Seleziona il Canale dello Schermo
          </h1>
          <p className="text-zinc-400 text-lg">
            Ogni proiettore o TV può restare su un canale dedicato controllato
            dal tablet in tempo reale.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl w-full">
          <Link
            to="/live/warhammer"
            className="bg-zinc-950 border-2 border-amber-500/45 hover:border-amber-400 rounded-3xl p-7 flex flex-col gap-4 transition-all hover:scale-[1.01]"
          >
            <div className="text-xs font-black uppercase tracking-widest text-amber-400">
              Canale 01
            </div>
            <div>
              <h2 className="text-2xl font-black text-white">
                Schermo Warhammer
              </h2>
              <p className="text-zinc-400 text-sm mt-1">
                Tavoli live + timer gigante di sala oppure classifica Elo con
                rotazione automatica.
              </p>
            </div>
            <div className="mt-auto text-xs font-mono text-amber-300">
              /live/warhammer
            </div>
          </Link>

          <Link
            to="/live/magic"
            className="bg-zinc-950 border-2 border-indigo-500/45 hover:border-indigo-400 rounded-3xl p-7 flex flex-col gap-4 transition-all hover:scale-[1.01]"
          >
            <div className="text-xs font-black uppercase tracking-widest text-indigo-400">
              Canale 02
            </div>
            <div>
              <h2 className="text-2xl font-black text-white">Schermo Magic</h2>
              <p className="text-zinc-400 text-sm mt-1">
                Abbinamenti, timer turno e classifica live con rotazione
                automatica delle pagine.
              </p>
            </div>
            <div className="mt-auto text-xs font-mono text-indigo-300">
              /live/magic
            </div>
          </Link>

          <Link
            to="/live/split"
            className="bg-zinc-950 border-2 border-emerald-500/45 hover:border-emerald-400 rounded-3xl p-7 flex flex-col gap-4 transition-all hover:scale-[1.01]"
          >
            <div className="text-xs font-black uppercase tracking-widest text-emerald-400">
              Canale Combinato
            </div>
            <div>
              <h2 className="text-2xl font-black text-white">
                Vista Combinata (Split)
              </h2>
              <p className="text-zinc-400 text-sm mt-1">
                Warhammer a sinistra e Magic a destra su un unico grande
                schermo 16:9 senza tagli.
              </p>
            </div>
            <div className="mt-auto text-xs font-mono text-emerald-300">
              /live/split
            </div>
          </Link>
        </div>

        <div>
          <Link
            to="/"
            className="touch-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-sm font-bold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>Torna alla Home</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="h-screen bg-black text-white flex items-center justify-center text-2xl font-bold">
        Connessione a CC-Events...
      </div>
    );
  }

  if (channel === 'split') {
    return (
      <div className="h-screen overflow-hidden bg-black text-white p-4 grid grid-cols-1 xl:grid-cols-2 gap-5 select-none">
        <div className="bg-zinc-950/60 border border-zinc-800 rounded-3xl p-4 min-h-0 flex flex-col">
          <WarhammerScreen
            snapshot={snapshot}
            displaySeconds={whSeconds}
            timerState={timersState?.warhammer ?? null}
            connected={connected}
            compact
          />
        </div>
        <div className="bg-zinc-950/60 border border-zinc-800 rounded-3xl p-4 min-h-0 flex flex-col">
          <MagicScreen
            snapshot={snapshot}
            mtgSeconds={mtgSeconds}
            mtgTimerState={timersState?.magic ?? null}
            compact
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-black text-white p-5 sm:p-6 flex flex-col select-none">
      {channel === 'warhammer' ? (
        <WarhammerScreen
          snapshot={snapshot}
          displaySeconds={whSeconds}
          timerState={timersState?.warhammer ?? null}
          connected={connected}
        />
      ) : (
        <MagicScreen
          snapshot={snapshot}
          mtgSeconds={mtgSeconds}
          mtgTimerState={timersState?.magic ?? null}
        />
      )}
    </div>
  );
};
