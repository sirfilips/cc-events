import React, { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatTimerClock, socket, useLiveTimer } from '../lib/socket';
import {
  LiveSnapshot,
  MtgEventDetail,
  MtgEventSummary,
  MtgLeague,
  MtgLeagueDetail,
  MtgPairing,
  Player,
  TimerState,
  TimersState,
} from '../types';

const FORMAT_LABELS: Record<'draft' | 'cube' | 'constructed', string> = {
  draft: 'Draft',
  cube: 'Cubo',
  constructed: 'Costruito',
};

function formatEventDate(raw: string): string {
  if (!raw) return '';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const MagicPage: React.FC = () => {
  const [tab, setTab] = useState<'events' | 'leagues'>('events');
  const [events, setEvents] = useState<MtgEventSummary[]>([]);
  const [leagues, setLeagues] = useState<MtgLeague[]>([]);
  const [allPlayers, setAllPlayers] = useState<Player[]>([]);

  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [eventDetail, setEventDetail] = useState<MtgEventDetail | null>(null);
  const [viewRound, setViewRound] = useState<number>(1);

  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(null);
  const [leagueDetail, setLeagueDetail] = useState<MtgLeagueDetail | null>(null);
  const [expandedLeagueEventId, setExpandedLeagueEventId] = useState<
    number | null
  >(null);
  const [expandedLeagueEventDetail, setExpandedLeagueEventDetail] =
    useState<MtgEventDetail | null>(null);
  const [leagueEventRoundFilter, setLeagueEventRoundFilter] = useState<
    number | 'all'
  >('all');
  const [loadingLeagueEvent, setLoadingLeagueEvent] = useState(false);

  // Modals & forms
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [evName, setEvName] = useState('');
  const [evFormat, setEvFormat] = useState<'draft' | 'cube' | 'constructed'>(
    'draft'
  );
  const [evLeagueId, setEvLeagueId] = useState<string>('');

  const [newLeagueName, setNewLeagueName] = useState('');
  const [newLeagueSeason, setNewLeagueSeason] = useState('');
  const [quickPlayerName, setQuickPlayerName] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingPairingId, setEditingPairingId] = useState<number | null>(null);
  const [selectedOutcome, setSelectedOutcome] = useState<
    'p1' | 'draw' | 'p2' | null
  >(null);

  const [magicTimerState, setMagicTimerState] = useState<TimerState | null>(null);
  const [customMinutes, setCustomMinutes] = useState('50');
  const displaySeconds = useLiveTimer(magicTimerState);

  const loadLists = async () => {
    try {
      const [evs, lgs, pls, snap] = await Promise.all([
        api.getMtgEvents(),
        api.getMtgLeagues(),
        api.getPlayers('magic'),
        api.getLiveSnapshot(),
      ]);
      setEvents(evs);
      setLeagues(lgs);
      setAllPlayers(pls);
      setMagicTimerState(snap.timers.magic);

      setSelectedEventId((prev) => {
        if (prev && evs.some((e) => e.id === prev)) return prev;
        return evs[0]?.id ?? null;
      });
      setSelectedLeagueId((prev) => {
        if (prev && lgs.some((l) => l.id === prev)) return prev;
        return lgs[0]?.id ?? null;
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const loadEventDetail = async (id: number) => {
    try {
      const detail = await api.getMtgEvent(id);
      setEventDetail(detail);
      setViewRound(Math.max(1, detail.event.current_round));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const loadLeagueDetail = async (id: number) => {
    try {
      const detail = await api.getMtgLeague(id);
      setLeagueDetail(detail);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadLists();
    const onSnapshot = (snap: LiveSnapshot) => {
      setMagicTimerState(snap.timers.magic);
      if (selectedEventId) loadEventDetail(selectedEventId);
      if (selectedLeagueId) loadLeagueDetail(selectedLeagueId);
      if (expandedLeagueEventId) {
        api
          .getMtgEvent(expandedLeagueEventId)
          .then(setExpandedLeagueEventDetail)
          .catch(() => {});
      }
    };
    const onTimers = (t: TimersState) => setMagicTimerState(t.magic);
    socket.on('live:snapshot', onSnapshot);
    socket.on('timers:state', onTimers);
    return () => {
      socket.off('live:snapshot', onSnapshot);
      socket.off('timers:state', onTimers);
    };
  }, [selectedEventId, selectedLeagueId, expandedLeagueEventId]);

  useEffect(() => {
    if (selectedEventId) {
      loadEventDetail(selectedEventId);
    } else {
      setEventDetail(null);
    }
  }, [selectedEventId]);

  useEffect(() => {
    setEditingPairingId(null);
    setSelectedOutcome(null);
  }, [selectedEventId, viewRound]);

  useEffect(() => {
    setExpandedLeagueEventId(null);
    setExpandedLeagueEventDetail(null);
    setLeagueEventRoundFilter('all');
    if (selectedLeagueId) {
      loadLeagueDetail(selectedLeagueId);
    } else {
      setLeagueDetail(null);
    }
  }, [selectedLeagueId]);

  const toggleLeagueEventDetails = async (eventId: number) => {
    if (expandedLeagueEventId === eventId) {
      setExpandedLeagueEventId(null);
      setExpandedLeagueEventDetail(null);
      return;
    }
    setExpandedLeagueEventId(eventId);
    setLeagueEventRoundFilter('all');
    setLoadingLeagueEvent(true);
    try {
      const detail = await api.getMtgEvent(eventId);
      setExpandedLeagueEventDetail(detail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoadingLeagueEvent(false);
    }
  };

  const openEventFromLeague = (eventId: number) => {
    setSelectedEventId(eventId);
    setTab('events');
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createMtgEvent({
        name: evName.trim(),
        format: evFormat,
        league_id: evLeagueId ? Number(evLeagueId) : null,
      });
      setShowNewEvent(false);
      setEvName('');
      setEvLeagueId('');
      await loadLists();
      setSelectedEventId(created.event.id);
      setEventDetail(created);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEvent = async (id: number) => {
    if (!window.confirm('Eliminare definitivamente questo evento?')) return;
    setError(null);
    try {
      await api.deleteMtgEvent(id);
      await loadLists();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLeagueName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createMtgLeague({
        name: newLeagueName.trim(),
        season: newLeagueSeason.trim(),
      });
      setNewLeagueName('');
      setNewLeagueSeason('');
      await loadLists();
      setSelectedLeagueId(created.league.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollPlayer = async (playerId: number) => {
    if (!eventDetail) return;
    setError(null);
    try {
      const updated = await api.addEventPlayer(eventDetail.event.id, playerId);
      setEventDetail(updated);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleQuickCreateAndEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPlayerName.trim() || !eventDetail) return;
    setBusy(true);
    setError(null);
    try {
      const createdPlayer = await api.createPlayer({
        name: quickPlayerName.trim(),
        game: 'magic',
      });
      setQuickPlayerName('');
      setAllPlayers(await api.getPlayers('magic'));
      const updated = await api.addEventPlayer(
        eventDetail.event.id,
        createdPlayer.id
      );
      setEventDetail(updated);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePodSeating = async () => {
    if (!eventDetail) return;
    setError(null);
    try {
      const updated = await api.assignPodSeating(eventDetail.event.id);
      setEventDetail(updated);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleNextRound = async () => {
    if (!eventDetail) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const updated = await api.startNextRound(eventDetail.event.id);
      setEventDetail(updated);
      setViewRound(updated.event.current_round);
      if (updated.rematchForced) {
        setWarning(
          'Attenzione: tutti gli abbinamenti senza rematch erano esauriti, è stato necessario un rematch.'
        );
      }
      await loadLists();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordResult = async (
    pairing: MtgPairing,
    p1_wins: number,
    p2_wins: number,
    draws: number
  ) => {
    setError(null);
    try {
      const updated = await api.recordPairingResult(pairing.id, {
        p1_wins,
        p2_wins,
        draws,
      });
      setEventDetail(updated);
      setEditingPairingId(null);
      setSelectedOutcome(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleResetPairing = async (pairing: MtgPairing) => {
    setError(null);
    try {
      const updated = await api.recordPairingResult(pairing.id, {
        status: 'pending',
      });
      setEventDetail(updated);
      setEditingPairingId(null);
      setSelectedOutcome(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCompleteEvent = async () => {
    if (!eventDetail) return;
    setError(null);
    try {
      const updated = await api.completeMtgEvent(eventDetail.event.id);
      setEventDetail(updated);
      await loadLists();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const enrolledIds = useMemo(
    () => new Set(eventDetail?.players.map((p) => p.player_id) ?? []),
    [eventDetail]
  );

  const availablePlayers = useMemo(
    () => allPlayers.filter((p) => !enrolledIds.has(p.id)),
    [allPlayers, enrolledIds]
  );

  const roundPairings = useMemo(
    () =>
      eventDetail?.pairings.filter((p) => p.round_number === viewRound) ?? [],
    [eventDetail, viewRound]
  );

  const crossPodPreview = useMemo(() => {
    if (!eventDetail) return [];
    const seated = eventDetail.players
      .filter((p) => !p.dropped && p.seat_number !== null)
      .sort((a, b) => (a.seat_number ?? 0) - (b.seat_number ?? 0));
    if (seated.length < 2) return [];
    const pool =
      seated.length % 2 === 1 ? seated.slice(0, seated.length - 1) : seated;
    const half = pool.length / 2;
    const pairs: Array<{ left: string; right: string }> = [];
    for (let i = 0; i < half; i++) {
      pairs.push({
        left: `#${pool[i].seat_number} ${pool[i].name}`,
        right: `#${pool[i + half].seat_number} ${pool[i + half].name}`,
      });
    }
    if (seated.length % 2 === 1) {
      const byeP = seated[seated.length - 1];
      pairs.push({
        left: `#${byeP.seat_number} ${byeP.name}`,
        right: 'BYE (2-0)',
      });
    }
    return pairs;
  }, [eventDetail]);

  const magicTimerColorClass =
    displaySeconds <= 0
      ? 'text-red-400'
      : displaySeconds <= 300
      ? 'text-amber-300'
      : 'text-indigo-300';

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

      {warning && (
        <div className="bg-amber-950/70 border border-amber-600 text-amber-200 px-4 py-3 rounded-xl flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{warning}</span>
          <button type="button" onClick={() => setWarning(null)}>
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Timer Turno Magic */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Timer Turno Magic (1v1)
          </div>
          <div
            className={`text-3xl sm:text-4xl font-black tabular-nums leading-none mt-1 ${magicTimerColorClass}`}
          >
            {formatTimerClock(displaySeconds)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {magicTimerState?.isRunning ? (
            <button
              type="button"
              onClick={() => api.pauseTimer('magic')}
              className="touch-btn flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm"
            >
              <Pause className="w-4 h-4" strokeWidth={1.75} />
              <span>Pausa</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => api.startTimer('magic')}
              className="touch-btn flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm"
            >
              <Play className="w-4 h-4" strokeWidth={1.75} />
              <span>Avvia</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => api.resetTimer('magic')}
            className="touch-btn flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 font-semibold text-sm"
          >
            <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
            <span>Reset</span>
          </button>

          <div className="flex flex-wrap items-center gap-1 bg-black border border-zinc-800 rounded-xl p-1">
            {[40, 50, 60].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  setCustomMinutes(String(mins));
                  api.setTimerMinutes(mins, 'magic');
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
              aria-label="Minuti timer Magic"
            />
            <button
              type="button"
              onClick={() =>
                api.setTimerMinutes(Number(customMinutes) || 50, 'magic')
              }
              className="touch-btn px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Imposta
            </button>
          </div>
        </div>
      </section>

      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`touch-btn px-4 py-2.5 rounded-xl text-sm font-bold ${
              tab === 'events'
                ? 'bg-indigo-500 text-white'
                : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
            }`}
          >
            Eventi & Tornei ({events.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('leagues')}
            className={`touch-btn px-4 py-2.5 rounded-xl text-sm font-bold ${
              tab === 'leagues'
                ? 'bg-indigo-500 text-white'
                : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
            }`}
          >
            Leghe Stagionali ({leagues.length})
          </button>
        </div>

        {tab === 'events' && (
          <button
            type="button"
            onClick={() => setShowNewEvent(true)}
            className="touch-btn px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm"
          >
            + Nuovo Evento Magic
          </button>
        )}
      </div>

      {tab === 'events' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Event List Sidebar */}
          <aside className="lg:col-span-3 space-y-2">
            {events.length === 0 ? (
              <div className="bg-zinc-950 border border-dashed border-zinc-800 rounded-2xl p-5 text-center text-sm text-zinc-500">
                Nessun evento creato. Clicca &quot;+ Nuovo Evento Magic&quot;.
              </div>
            ) : (
              events.map((ev) => {
                const active = ev.id === selectedEventId;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEventId(ev.id)}
                    className={`touch-btn w-full text-left rounded-2xl border p-3.5 transition-all ${
                      active
                        ? 'bg-indigo-500/15 border-indigo-400 ring-2 ring-indigo-400/30'
                        : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-zinc-900 text-indigo-300 border border-zinc-800">
                        {FORMAT_LABELS[ev.format]}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          ev.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : ev.status === 'completed'
                            ? 'bg-zinc-900 text-zinc-400'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {ev.status === 'seating'
                          ? `Iscrizioni • ${ev.total_rounds}T`
                          : ev.status === 'active'
                          ? `Turno ${ev.current_round}/${ev.total_rounds}`
                          : 'Concluso'}
                      </span>
                    </div>
                    <div className="font-bold text-white mt-1.5 truncate">
                      {ev.name}
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5 flex items-center justify-between">
                      <span>{ev.player_count ?? 0} giocatori</span>
                      {ev.league_name && (
                        <span className="truncate max-w-[110px] text-amber-300">
                          {ev.league_name}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </aside>

          {/* Event Workspace */}
          <div className="lg:col-span-9 space-y-5">
            {!eventDetail ? (
              <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-10 text-center text-zinc-500">
                Seleziona o crea un evento Magic per iniziare.
              </div>
            ) : (
              <>
                {/* Event Header */}
                <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h1 className="text-xl font-extrabold text-white">
                        {eventDetail.event.name}
                      </h1>
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 text-xs font-bold uppercase">
                        {FORMAT_LABELS[eventDetail.event.format]}
                      </span>
                      {eventDetail.event.league_name && (
                        <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-bold">
                          Lega: {eventDetail.event.league_name}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">
                      Iscritti: {eventDetail.players.length} •{' '}
                      {eventDetail.event.current_round === 0
                        ? `Turni previsti: ${eventDetail.event.total_rounds}`
                        : `Turno: ${eventDetail.event.current_round} / ${eventDetail.event.total_rounds}`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        api.setProjector({
                          screen: 'magic',
                          mode: 'magic_event',
                          selectedEventId: eventDetail.event.id,
                        })
                      }
                      className="touch-btn px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold"
                    >
                      Proietta Evento
                    </button>

                    {eventDetail.event.status === 'active' && (
                      <button
                        type="button"
                        onClick={handleCompleteEvent}
                        className="touch-btn px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-emerald-700 border border-zinc-700 text-zinc-200 text-xs sm:text-sm font-bold"
                      >
                        Chiudi Evento
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(eventDetail.event.id)}
                      className="touch-btn p-2.5 rounded-xl bg-zinc-900 hover:bg-rose-950 border border-zinc-800 text-zinc-400 hover:text-rose-200"
                      title="Elimina evento"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </section>

                {/* SEATING / ENROLLMENT PHASE */}
                {eventDetail.event.status === 'seating' && (
                  <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-white">
                        Iscrizioni & Pod Seating ({eventDetail.players.length})
                      </h2>

                      <div className="flex flex-wrap items-center gap-2">
                        {(eventDetail.event.format === 'draft' ||
                          eventDetail.event.format === 'cube') && (
                          <button
                            type="button"
                            disabled={eventDetail.players.length < 2}
                            onClick={handlePodSeating}
                            className="touch-btn px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-sm disabled:opacity-40"
                          >
                            Assegna Posti Casuali
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy || eventDetail.players.length < 2}
                          onClick={handleNextRound}
                          className="touch-btn px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm disabled:opacity-40"
                        >
                          Avvia Turno 1 ({eventDetail.event.total_rounds} turni)
                        </button>
                      </div>
                    </div>

                    {/* Add Player from registry or quick create */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="bg-black/80 border border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="text-xs font-bold uppercase text-zinc-400">
                          Aggiungi dall&apos;Anagrafica ({availablePlayers.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                          {availablePlayers.length === 0 ? (
                            <span className="text-xs text-zinc-500">
                              Tutti i giocatori registrati sono già iscritti.
                            </span>
                          ) : (
                            availablePlayers.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleEnrollPlayer(p.id)}
                                className="touch-btn px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-indigo-600 text-zinc-200 hover:text-white border border-zinc-800 text-xs font-semibold transition-colors"
                              >
                                + {p.name}
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      <form
                        onSubmit={handleQuickCreateAndEnroll}
                        className="bg-black/80 border border-zinc-800 rounded-xl p-3 space-y-2"
                      >
                        <div className="text-xs font-bold uppercase text-zinc-400">
                          Nuovo Giocatore Rapido
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={quickPlayerName}
                            onChange={(e) => setQuickPlayerName(e.target.value)}
                            placeholder="Nome giocatore..."
                            className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
                          />
                          <button
                            type="submit"
                            disabled={busy || !quickPlayerName.trim()}
                            className="touch-btn px-3.5 py-2 rounded-xl bg-amber-500 text-black font-black text-xs disabled:opacity-50"
                          >
                            Crea & Iscrivi
                          </button>
                        </div>
                      </form>
                    </div>

                    {/* Enrolled list & Seat numbers */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {eventDetail.players.map((ep) => (
                        <div
                          key={ep.player_id}
                          className="bg-black/80 border border-zinc-800 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            {ep.seat_number !== null && (
                              <span className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-300 font-black text-xs flex items-center justify-center shrink-0">
                                #{ep.seat_number}
                              </span>
                            )}
                            <span className="font-semibold text-sm text-white truncate">
                              {ep.name}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              api
                                .removeEventPlayer(
                                  eventDetail.event.id,
                                  ep.player_id
                                )
                                .then(setEventDetail)
                            }
                            className="text-zinc-500 hover:text-rose-400 p-1"
                            title="Rimuovi"
                          >
                            <X className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Cross-Pod Round 1 Preview for Draft / Cube */}
                    {(eventDetail.event.format === 'draft' ||
                      eventDetail.event.format === 'cube') &&
                      crossPodPreview.length > 0 && (
                        <div className="bg-black/70 border border-cyan-500/30 rounded-xl p-3.5">
                          <div className="text-xs font-bold uppercase text-cyan-300 mb-2">
                            Anteprima Abbinamenti Incrociati Turno 1 (Posto i vs
                            Posto i + N/2)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            {crossPodPreview.map((pair, idx) => (
                              <div
                                key={idx}
                                className="bg-zinc-900 rounded-lg px-3 py-2 flex items-center justify-between text-zinc-200"
                              >
                                <span className="font-semibold truncate">
                                  {pair.left}
                                </span>
                                <span className="text-zinc-500 mx-2">vs</span>
                                <span className="font-semibold truncate text-right">
                                  {pair.right}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </section>
                )}

                {/* PAIRINGS SECTION (Active or Completed) */}
                {eventDetail.event.current_round > 0 && (
                  <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-zinc-300 mr-1">
                          Turni:
                        </span>
                        {Array.from(
                          { length: eventDetail.event.current_round },
                          (_, i) => i + 1
                        ).map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setViewRound(r)}
                            className={`touch-btn px-3.5 py-2 rounded-xl text-sm font-bold ${
                              viewRound === r
                                ? 'bg-indigo-500 text-white'
                                : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-800'
                            }`}
                          >
                            Turno {r}
                          </button>
                        ))}
                      </div>

                      {eventDetail.event.status === 'active' &&
                        (eventDetail.event.current_round <
                        eventDetail.event.total_rounds ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleNextRound}
                            className="touch-btn px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm disabled:opacity-50"
                          >
                            Genera Turno {eventDetail.event.current_round + 1}{' '}
                            / {eventDetail.event.total_rounds} (Svizzero)
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleCompleteEvent}
                            className="touch-btn px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm disabled:opacity-50"
                          >
                            Chiudi Evento (Ultimo Turno{' '}
                            {eventDetail.event.current_round}/
                            {eventDetail.event.total_rounds})
                          </button>
                        ))}
                    </div>

                    <div className="space-y-3">
                      {roundPairings.map((pr) => {
                        const isBye = Boolean(pr.is_bye);
                        const isEditing = editingPairingId === pr.id;
                        const p1Label = pr.player1_name;
                        const p2Label = pr.player2_name ?? 'Giocatore 2';
                        const openEditorForPairing = () => {
                          setEditingPairingId(pr.id);
                          if (pr.status === 'completed') {
                            if (pr.p1_wins > pr.p2_wins) setSelectedOutcome('p1');
                            else if (pr.p2_wins > pr.p1_wins)
                              setSelectedOutcome('p2');
                            else setSelectedOutcome('draw');
                          } else {
                            setSelectedOutcome(null);
                          }
                        };

                        const completedLabel = isBye
                          ? 'BYE (2-0)'
                          : pr.p1_wins > pr.p2_wins
                          ? `${p1Label} vince (${pr.p1_wins} - ${pr.p2_wins})`
                          : pr.p2_wins > pr.p1_wins
                          ? `${p2Label} vince (${pr.p2_wins} - ${pr.p1_wins})`
                          : `Pareggio (${pr.p1_wins} - ${pr.p2_wins})`;

                        const scoreOptions =
                          selectedOutcome === 'p1'
                            ? [
                                { label: '2 - 1', p1_wins: 2, p2_wins: 1, draws: 0 },
                                { label: '2 - 0', p1_wins: 2, p2_wins: 0, draws: 0 },
                                { label: '1 - 0', p1_wins: 1, p2_wins: 0, draws: 0 },
                              ]
                            : selectedOutcome === 'p2'
                            ? [
                                { label: '2 - 1', p1_wins: 1, p2_wins: 2, draws: 0 },
                                { label: '2 - 0', p1_wins: 0, p2_wins: 2, draws: 0 },
                                { label: '1 - 0', p1_wins: 0, p2_wins: 1, draws: 0 },
                              ]
                            : selectedOutcome === 'draw'
                            ? [
                                { label: '0 - 0', p1_wins: 0, p2_wins: 0, draws: 1 },
                                { label: '1 - 1', p1_wins: 1, p2_wins: 1, draws: 1 },
                              ]
                            : [];

                        return (
                          <div
                            key={pr.id}
                            className={`rounded-2xl border p-4 space-y-3 ${
                              pr.status === 'completed'
                                ? 'bg-black/70 border-emerald-700/40'
                                : 'bg-black border-zinc-700'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1 rounded-lg bg-zinc-900 text-amber-300 font-black text-xs border border-zinc-800">
                                  TAVOLO {pr.table_number}
                                </span>
                                {pr.status === 'completed' ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                                    {completedLabel}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-xs font-bold">
                                    In corso
                                  </span>
                                )}
                              </div>

                              {!isBye && pr.status === 'completed' && !isEditing && (
                                <button
                                  type="button"
                                  onClick={openEditorForPairing}
                                  className="text-xs text-zinc-400 hover:text-white font-semibold"
                                >
                                  Modifica
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-3">
                              <div className="md:col-span-5 text-base sm:text-lg font-extrabold text-white">
                                {pr.player1_name}
                              </div>
                              <div className="md:col-span-2 text-center text-xs font-black text-zinc-500 uppercase">
                                VS
                              </div>
                              <div className="md:col-span-5 text-base sm:text-lg font-extrabold text-white md:text-right">
                                {isBye ? (
                                  <span className="text-amber-300">
                                    BYE (3 pt automatici)
                                  </span>
                                ) : (
                                  pr.player2_name
                                )}
                              </div>
                            </div>

                            {!isBye && !isEditing && pr.status === 'pending' && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={openEditorForPairing}
                                  className="touch-btn w-full sm:w-auto min-h-[46px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition-colors"
                                >
                                  Inserisci risultati
                                </button>
                              </div>
                            )}

                            {!isBye && isEditing && (
                              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                                    Seleziona l&apos;esito
                                  </span>
                                  <div className="flex items-center gap-3">
                                    {pr.status === 'completed' && (
                                      <button
                                        type="button"
                                        onClick={() => handleResetPairing(pr)}
                                        className="text-xs font-semibold text-amber-300 hover:text-amber-200"
                                      >
                                        Rimetti in corso
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPairingId(null);
                                        setSelectedOutcome(null);
                                      }}
                                      className="text-xs font-semibold text-zinc-400 hover:text-white"
                                    >
                                      Annulla
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOutcome('p1')}
                                    className={`touch-btn min-h-[46px] px-3 rounded-xl font-bold text-sm transition-all truncate ${
                                      selectedOutcome === 'p1'
                                        ? 'bg-cyan-500 text-black ring-2 ring-cyan-300'
                                        : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100'
                                    }`}
                                  >
                                    {p1Label} vince
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedOutcome('draw')}
                                    className={`touch-btn min-h-[46px] px-3 rounded-xl font-bold text-sm transition-all ${
                                      selectedOutcome === 'draw'
                                        ? 'bg-amber-500 text-black ring-2 ring-amber-300'
                                        : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100'
                                    }`}
                                  >
                                    Pareggio
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedOutcome('p2')}
                                    className={`touch-btn min-h-[46px] px-3 rounded-xl font-bold text-sm transition-all truncate ${
                                      selectedOutcome === 'p2'
                                        ? 'bg-rose-500 text-black ring-2 ring-rose-300'
                                        : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100'
                                    }`}
                                  >
                                    {p2Label} vince
                                  </button>
                                </div>

                                {selectedOutcome && (
                                  <div className="pt-2 border-t border-zinc-800 space-y-2">
                                    <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                                      {selectedOutcome === 'p1'
                                        ? `Risultato vittoria ${p1Label}`
                                        : selectedOutcome === 'p2'
                                        ? `Risultato vittoria ${p2Label}`
                                        : 'Risultato pareggio'}
                                    </div>
                                    <div
                                      className={`grid gap-2 ${
                                        selectedOutcome === 'draw'
                                          ? 'grid-cols-2'
                                          : 'grid-cols-3'
                                      }`}
                                    >
                                      {scoreOptions.map((opt) => {
                                        const isSelectedScore =
                                          pr.status === 'completed' &&
                                          pr.p1_wins === opt.p1_wins &&
                                          pr.p2_wins === opt.p2_wins;
                                        return (
                                          <button
                                            key={opt.label}
                                            type="button"
                                            onClick={() =>
                                              handleRecordResult(
                                                pr,
                                                opt.p1_wins,
                                                opt.p2_wins,
                                                opt.draws
                                              )
                                            }
                                            className={`touch-btn min-h-[48px] rounded-xl font-black text-base transition-all ${
                                              isSelectedScore
                                                ? 'bg-emerald-500 text-black ring-2 ring-emerald-300'
                                                : 'bg-zinc-900 hover:bg-emerald-600 border border-zinc-700 text-white'
                                            }`}
                                          >
                                            {opt.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* LIVE STANDINGS */}
                <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
                  <h2 className="text-base font-bold text-white">
                    Classifica Live & Tiebreaker Ufficiali MTG
                  </h2>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400 text-xs uppercase">
                          <th className="py-2.5 px-2">#</th>
                          <th className="py-2.5 px-2">Giocatore</th>
                          <th className="py-2.5 px-2 text-right">MP</th>
                          <th className="py-2.5 px-2 text-right">W-L-D</th>
                          <th className="py-2.5 px-2 text-right">OMW%</th>
                          <th className="py-2.5 px-2 text-right">GW%</th>
                          <th className="py-2.5 px-2 text-right">OGW%</th>
                          <th className="py-2.5 px-2 text-right">Stato</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {eventDetail.standings.map((row) => (
                          <tr
                            key={row.player_id}
                            className={row.dropped ? 'opacity-50' : ''}
                          >
                            <td className="py-2.5 px-2 font-bold text-zinc-400">
                              {row.rank}
                            </td>
                            <td className="py-2.5 px-2 font-semibold text-white">
                              {row.name}
                              {row.seat_number !== null && (
                                <span className="ml-1.5 text-[11px] text-cyan-400">
                                  #{row.seat_number}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-black tabular-nums text-amber-300">
                              {row.match_points}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                              {row.match_wins}-{row.match_losses}-
                              {row.match_draws}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                              {row.omw_pct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                              {row.gw_pct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                              {row.ogw_pct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              {eventDetail.event.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    api
                                      .setEventPlayerDropped(
                                        eventDetail.event.id,
                                        row.player_id,
                                        !row.dropped
                                      )
                                      .then(setEventDetail)
                                  }
                                  className={`touch-btn px-2.5 py-1 rounded-lg text-xs font-semibold ${
                                    row.dropped
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-rose-950 hover:text-rose-200'
                                  }`}
                                >
                                  {row.dropped ? 'Rientra' : 'Drop'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'leagues' && (
        <div className="space-y-5">
          {/* Create League */}
          <form
            onSubmit={handleCreateLeague}
            className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
          >
            <input
              type="text"
              value={newLeagueName}
              onChange={(e) => setNewLeagueName(e.target.value)}
              placeholder="Nome Lega (es. Lega Pauper / Draft Invernale) *"
              required
              className="sm:col-span-5 bg-black border border-zinc-800 rounded-xl px-4 py-3 text-white placeholder-zinc-500"
            />
            <input
              type="text"
              value={newLeagueSeason}
              onChange={(e) => setNewLeagueSeason(e.target.value)}
              placeholder="Stagione (es. Inverno 2026)"
              className="sm:col-span-4 bg-black border border-zinc-800 rounded-xl px-4 py-3 text-white placeholder-zinc-500"
            />
            <button
              type="submit"
              disabled={busy || !newLeagueName.trim()}
              className="touch-btn sm:col-span-3 bg-amber-500 hover:bg-amber-400 text-black font-black rounded-xl px-4 py-3 disabled:opacity-50"
            >
              + Crea Lega
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <aside className="lg:col-span-4 space-y-2">
              {leagues.map((lg) => (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedLeagueId(lg.id)}
                  className={`touch-btn w-full text-left rounded-2xl border p-4 transition-all ${
                    lg.id === selectedLeagueId
                      ? 'bg-amber-500/15 border-amber-400'
                      : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{lg.name}</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded font-bold ${
                        lg.is_active
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {lg.is_active ? 'Attiva' : 'Archiviata'}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 mt-1">
                    {lg.season || 'Stagione unica'} • {lg.event_count ?? 0}{' '}
                    serate
                  </div>
                </button>
              ))}
            </aside>

            <div className="lg:col-span-8 space-y-5">
              {leagueDetail ? (
                <>
                  <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-extrabold text-white">
                          {leagueDetail.league.name}
                        </h2>
                        <p className="text-xs text-zinc-400">
                          {leagueDetail.league.season || 'Stagione unica'} •{' '}
                          {leagueDetail.events.length} eventi collegati
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            api.setProjector({
                              screen: 'magic',
                              mode: 'magic_league',
                              selectedLeagueId: leagueDetail.league.id,
                            })
                          }
                          className="touch-btn px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                        >
                          Proietta Lega
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            api
                              .updateMtgLeague(leagueDetail.league.id, {
                                is_active: !leagueDetail.league.is_active,
                              })
                              .then((upd) => {
                                setLeagueDetail(upd);
                                loadLists();
                              })
                          }
                          className="touch-btn px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-bold"
                        >
                          {leagueDetail.league.is_active
                            ? 'Archivia'
                            : 'Riattiva'}
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm whitespace-nowrap">
                        <thead>
                          <tr className="border-b border-zinc-800 text-zinc-400 text-xs uppercase">
                            <th className="py-2 px-2">#</th>
                            <th className="py-2 px-2">Giocatore</th>
                            <th className="py-2 px-2 text-right">Punti Lega</th>
                            <th className="py-2 px-2 text-right">Serate</th>
                            <th className="py-2 px-2 text-right">W-L-D</th>
                            <th className="py-2 px-2 text-right">OMW%</th>
                            <th className="py-2 px-2 text-right">GW%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/70">
                          {leagueDetail.standings.map((row) => (
                            <tr key={row.player_id}>
                              <td className="py-2.5 px-2 font-bold text-zinc-400">
                                {row.rank}
                              </td>
                              <td className="py-2.5 px-2 font-semibold text-white">
                                {row.name}
                              </td>
                              <td className="py-2.5 px-2 text-right font-black tabular-nums text-amber-300">
                                {row.match_points}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                                {row.events_played}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                                {row.match_wins}-{row.match_losses}-
                                {row.match_draws}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                                {row.omw_pct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums text-zinc-300">
                                {row.gw_pct.toFixed(1)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Eventi Collegati alla Lega */}
                  <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          Eventi della Lega ({leagueDetail.events.length})
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Espandi un evento per vedere classifica, tiebreaker,
                          pod seating e tutti gli abbinamenti turno per turno.
                        </p>
                      </div>

                      {Boolean(leagueDetail.league.is_active) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEvLeagueId(String(leagueDetail.league.id));
                            setShowNewEvent(true);
                          }}
                          className="touch-btn px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs"
                        >
                          + Nuovo Evento in Lega
                        </button>
                      )}
                    </div>

                    {leagueDetail.events.length === 0 ? (
                      <div className="border border-dashed border-zinc-800 rounded-xl p-6 text-center text-sm text-zinc-500">
                        Nessun evento collegato a questa lega. Crea un nuovo
                        evento selezionando &quot;{leagueDetail.league.name}
                        &quot;.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {leagueDetail.events.map((ev) => {
                          const isExpanded = expandedLeagueEventId === ev.id;
                          const detail =
                            isExpanded &&
                            expandedLeagueEventDetail?.event.id === ev.id
                              ? expandedLeagueEventDetail
                              : null;
                          const roundNumbers = detail
                            ? Array.from(
                                new Set(
                                  detail.pairings.map((p) => p.round_number)
                                )
                              ).sort((a, b) => a - b)
                            : [];
                          const visibleRounds =
                            leagueEventRoundFilter === 'all'
                              ? roundNumbers
                              : roundNumbers.filter(
                                  (r) => r === leagueEventRoundFilter
                                );

                          return (
                            <div
                              key={ev.id}
                              className={`rounded-2xl border transition-colors ${
                                isExpanded
                                  ? 'bg-black border-indigo-500/50'
                                  : 'bg-black/80 border-zinc-800'
                              }`}
                            >
                              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-extrabold text-white text-base">
                                      {ev.name}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-indigo-300 text-[11px] font-bold uppercase">
                                      {FORMAT_LABELS[ev.format]}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                        ev.status === 'active'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : ev.status === 'completed'
                                          ? 'bg-zinc-900 text-zinc-300 border border-zinc-800'
                                          : 'bg-amber-500/20 text-amber-300'
                                      }`}
                                    >
                                      {ev.status === 'seating'
                                        ? 'Iscrizioni'
                                        : ev.status === 'active'
                                        ? `Turno ${ev.current_round}/${ev.total_rounds}`
                                        : 'Concluso'}
                                    </span>
                                    {ev.winner_name && (
                                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold">
                                        1° {ev.winner_name}
                                      </span>
                                    )}
                                  </div>

                                  <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-3">
                                    <span>
                                      Data: {formatEventDate(ev.created_at)}
                                    </span>
                                    <span>
                                      Giocatori: {ev.player_count ?? 0}
                                    </span>
                                    <span>
                                      Turni: {ev.current_round}/{ev.total_rounds}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleLeagueEventDetails(ev.id)
                                    }
                                    className={`touch-btn px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                                      isExpanded
                                        ? 'bg-indigo-500 text-white'
                                        : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200'
                                    }`}
                                  >
                                    {isExpanded
                                      ? 'Nascondi dettagli'
                                      : 'Mostra dettagli'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openEventFromLeague(ev.id)}
                                    className="touch-btn px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-amber-300 text-xs font-bold"
                                  >
                                    Apri Evento
                                  </button>
                                </div>
                              </div>

                              {isExpanded && (
                                <div className="border-t border-zinc-800 p-4 space-y-5 bg-zinc-950/60 rounded-b-2xl">
                                  {loadingLeagueEvent && !detail ? (
                                    <div className="text-xs text-zinc-400 py-4 text-center">
                                      Caricamento dettagli evento...
                                    </div>
                                  ) : detail ? (
                                    <>
                                      {/* Pod Seating */}
                                      {detail.players.some(
                                        (p) => p.seat_number !== null
                                      ) && (
                                        <div className="space-y-2">
                                          <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                                            Pod Seating ({detail.players.length}{' '}
                                            giocatori)
                                          </div>
                                          <div className="flex flex-wrap gap-1.5">
                                            {detail.players.map((pl) => (
                                              <span
                                                key={pl.player_id}
                                                className={`px-2.5 py-1 rounded-lg bg-black border border-zinc-800 text-xs font-semibold flex items-center gap-1.5 ${
                                                  pl.dropped
                                                    ? 'opacity-50 text-zinc-400'
                                                    : 'text-zinc-200'
                                                }`}
                                              >
                                                {pl.seat_number !== null && (
                                                  <span className="text-cyan-300 font-black">
                                                    #{pl.seat_number}
                                                  </span>
                                                )}
                                                <span>{pl.name}</span>
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {/* Event Standings */}
                                      <div className="space-y-2">
                                        <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                                          Classifica Finale / Parziale Evento
                                        </div>
                                        {detail.standings.length === 0 ? (
                                          <div className="text-xs text-zinc-500">
                                            Nessun giocatore iscritto.
                                          </div>
                                        ) : (
                                          <div className="overflow-x-auto bg-black/70 border border-zinc-800 rounded-xl">
                                            <table className="w-full text-left text-xs whitespace-nowrap">
                                              <thead>
                                                <tr className="border-b border-zinc-800 text-zinc-400 uppercase">
                                                  <th className="py-2 px-2.5">
                                                    #
                                                  </th>
                                                  <th className="py-2 px-2.5">
                                                    Giocatore
                                                  </th>
                                                  <th className="py-2 px-2.5 text-right">
                                                    MP
                                                  </th>
                                                  <th className="py-2 px-2.5 text-right">
                                                    W-L-D
                                                  </th>
                                                  <th className="py-2 px-2.5 text-right">
                                                    OMW%
                                                  </th>
                                                  <th className="py-2 px-2.5 text-right">
                                                    GW%
                                                  </th>
                                                  <th className="py-2 px-2.5 text-right">
                                                    OGW%
                                                  </th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-zinc-800/70">
                                                {detail.standings.map((row) => (
                                                  <tr
                                                    key={row.player_id}
                                                    className={
                                                      row.dropped
                                                        ? 'opacity-50'
                                                        : ''
                                                    }
                                                  >
                                                    <td className="py-2 px-2.5 font-bold text-zinc-400">
                                                      {row.rank}
                                                    </td>
                                                    <td className="py-2 px-2.5 font-semibold text-white">
                                                      {row.name}
                                                      {row.dropped && (
                                                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300">
                                                          Drop
                                                        </span>
                                                      )}
                                                    </td>
                                                    <td className="py-2 px-2.5 text-right font-black tabular-nums text-amber-300">
                                                      {row.match_points}
                                                    </td>
                                                    <td className="py-2 px-2.5 text-right tabular-nums text-zinc-300">
                                                      {row.match_wins}-
                                                      {row.match_losses}-
                                                      {row.match_draws}
                                                    </td>
                                                    <td className="py-2 px-2.5 text-right tabular-nums text-zinc-300">
                                                      {row.omw_pct.toFixed(1)}%
                                                    </td>
                                                    <td className="py-2 px-2.5 text-right tabular-nums text-zinc-300">
                                                      {row.gw_pct.toFixed(1)}%
                                                    </td>
                                                    <td className="py-2 px-2.5 text-right tabular-nums text-zinc-300">
                                                      {row.ogw_pct.toFixed(1)}%
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>

                                      {/* Pairings & Results by Round */}
                                      {roundNumbers.length > 0 && (
                                        <div className="space-y-3">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                                              Turni & Risultati
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setLeagueEventRoundFilter(
                                                    'all'
                                                  )
                                                }
                                                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                                                  leagueEventRoundFilter ===
                                                  'all'
                                                    ? 'bg-indigo-500 text-white'
                                                    : 'bg-zinc-900 border border-zinc-800 text-zinc-300'
                                                }`}
                                              >
                                                Tutti ({roundNumbers.length})
                                              </button>
                                              {roundNumbers.map((rnd) => (
                                                <button
                                                  key={rnd}
                                                  type="button"
                                                  onClick={() =>
                                                    setLeagueEventRoundFilter(
                                                      rnd
                                                    )
                                                  }
                                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                                                    leagueEventRoundFilter ===
                                                    rnd
                                                      ? 'bg-indigo-500 text-white'
                                                      : 'bg-zinc-900 border border-zinc-800 text-zinc-300'
                                                  }`}
                                                >
                                                  Turno {rnd}
                                                </button>
                                              ))}
                                            </div>
                                          </div>

                                          <div className="space-y-3">
                                            {visibleRounds.map((rnd) => {
                                              const rndPairings =
                                                detail.pairings.filter(
                                                  (p) => p.round_number === rnd
                                                );
                                              return (
                                                <div
                                                  key={rnd}
                                                  className="bg-black/70 border border-zinc-800 rounded-xl p-3 space-y-2"
                                                >
                                                  <div className="text-xs font-black uppercase text-zinc-400">
                                                    Turno {rnd}
                                                  </div>
                                                  <div className="space-y-1.5">
                                                    {rndPairings.map((pr) => {
                                                      const isBye = Boolean(
                                                        pr.is_bye
                                                      );
                                                      const p1Won =
                                                        pr.status ===
                                                          'completed' &&
                                                        (isBye ||
                                                          pr.p1_wins >
                                                            pr.p2_wins);
                                                      const p2Won =
                                                        pr.status ===
                                                          'completed' &&
                                                        !isBye &&
                                                        pr.p2_wins > pr.p1_wins;
                                                      return (
                                                        <div
                                                          key={pr.id}
                                                          className="bg-zinc-950 border border-zinc-800/80 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                                        >
                                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                                            <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-amber-300 font-black shrink-0">
                                                              T{pr.table_number}
                                                            </span>
                                                            <span
                                                              className={`font-bold truncate ${
                                                                p1Won
                                                                  ? 'text-emerald-300'
                                                                  : 'text-white'
                                                              }`}
                                                            >
                                                              {pr.player1_name}
                                                            </span>
                                                            <span className="text-zinc-500 font-black shrink-0">
                                                              vs
                                                            </span>
                                                            <span
                                                              className={`font-bold truncate ${
                                                                p2Won
                                                                  ? 'text-emerald-300'
                                                                  : 'text-white'
                                                              }`}
                                                            >
                                                              {isBye ? (
                                                                <span className="text-amber-300">
                                                                  BYE
                                                                </span>
                                                              ) : (
                                                                pr.player2_name
                                                              )}
                                                            </span>
                                                          </div>
                                                          <div className="shrink-0 font-black tabular-nums">
                                                            {pr.status ===
                                                            'completed' ? (
                                                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                                                {isBye
                                                                  ? '2 - 0 (BYE)'
                                                                  : `${pr.p1_wins} - ${pr.p2_wins}`}
                                                              </span>
                                                            ) : (
                                                              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                                                                In corso
                                                              </span>
                                                            )}
                                                          </div>
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}
                                    </>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              ) : (
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-10 text-center text-zinc-500">
                  Crea o seleziona una lega stagionale.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Nuovo Evento Magic */}
      {showNewEvent && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-zinc-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">
                Nuovo Evento Magic 1v1
              </h3>
              <button
                type="button"
                onClick={() => setShowNewEvent(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleCreateEvent} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase text-zinc-400 mb-1">
                  Nome Evento *
                </label>
                <input
                  type="text"
                  value={evName}
                  onChange={(e) => setEvName(e.target.value)}
                  placeholder="es. FNM Draft Venerdì"
                  required
                  className="w-full bg-black border border-zinc-700 rounded-xl px-3.5 py-2.5 text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-zinc-400 mb-1">
                  Formato
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['draft', 'cube', 'constructed'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setEvFormat(fmt)}
                      className={`touch-btn py-2.5 rounded-xl text-sm font-bold border ${
                        evFormat === fmt
                          ? 'bg-indigo-500 border-indigo-400 text-white'
                          : 'bg-black border-zinc-700 text-zinc-300'
                      }`}
                    >
                      {FORMAT_LABELS[fmt]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-zinc-400 mb-1">
                  Collega a Lega Stagionale (opzionale)
                </label>
                <select
                  value={evLeagueId}
                  onChange={(e) => setEvLeagueId(e.target.value)}
                  className="w-full bg-black border border-zinc-700 rounded-xl px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="">Evento singolo (nessuna lega)</option>
                  {leagues
                    .filter((l) => l.is_active)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} {l.season ? `(${l.season})` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewEvent(false)}
                  className="touch-btn px-4 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-sm"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={busy || !evName.trim()}
                  className="touch-btn px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm disabled:opacity-50"
                >
                  Crea Evento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
