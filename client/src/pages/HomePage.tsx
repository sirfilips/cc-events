import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Search, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import {
  buildHostOptions,
  formatLanUrl,
  getActivePort,
} from '../lib/lanUrls';
import { formatTimerClock, socket, useLiveTimer } from '../lib/socket';
import { QrCodeModal } from '../components/QrCodeModal';
import {
  ConnectedClientInfo,
  LiveSnapshot,
  NetworkInfo,
  Player,
  PlayerGame,
  TimersState,
} from '../types';

function roleBadgeStyle(role: string): string {
  if (role.includes('TV Warhammer')) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  if (role.includes('TV Magic')) {
    return 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40';
  }
  if (role.includes('TV Split') || role.includes('Hub')) {
    return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  }
  if (role.includes('Giocator')) {
    return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
  }
  return 'bg-zinc-900 text-zinc-200 border-zinc-700';
}

function formatTimeShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const HomePage: React.FC = () => {
  const [players, setPlayers] = useState<Player[]>([]);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [connectedClients, setConnectedClients] = useState<
    ConnectedClientInfo[]
  >([]);
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [timersState, setTimersState] = useState<TimersState | null>(null);
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newNick, setNewNick] = useState('');
  const [rosterGame, setRosterGame] = useState<PlayerGame>('warhammer');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editNick, setEditNick] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qrState, setQrState] = useState<{
    title: string;
    subtitle: string;
    path: string;
    host: string;
  } | null>(null);

  const whSeconds = useLiveTimer(timersState?.warhammer ?? null);
  const mtgSeconds = useLiveTimer(timersState?.magic ?? null);

  const loadAll = async () => {
    try {
      const [pls, net, cls, snap] = await Promise.all([
        api.getPlayers(),
        api.getNetworkInfo(),
        api.getConnectedClients(),
        api.getLiveSnapshot(),
      ]);
      setPlayers(pls);
      setNetwork(net);
      setConnectedClients(cls.clients);
      setSnapshot(snap);
      setTimersState(snap.timers);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();

    const onSnapshot = (snap: LiveSnapshot) => {
      setSnapshot(snap);
      setTimersState(snap.timers);
    };
    const onTimers = (t: TimersState) => setTimersState(t);
    const onClients = (clients: ConnectedClientInfo[]) =>
      setConnectedClients(clients);

    socket.on('live:snapshot', onSnapshot);
    socket.on('timers:state', onTimers);
    socket.on('clients:state', onClients);

    return () => {
      socket.off('live:snapshot', onSnapshot);
      socket.off('timers:state', onTimers);
      socket.off('clients:state', onClients);
    };
  }, []);

  const whPlayers = useMemo(
    () => players.filter((p) => p.game === 'warhammer'),
    [players]
  );
  const mtgPlayers = useMemo(
    () => players.filter((p) => p.game === 'magic'),
    [players]
  );
  const activeRosterPlayers =
    rosterGame === 'warhammer' ? whPlayers : mtgPlayers;

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeRosterPlayers;
    return activeRosterPlayers.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.nickname.toLowerCase().includes(q)
    );
  }, [activeRosterPlayers, search]);

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createPlayer({
        name: newName.trim(),
        nickname: newNick.trim(),
        game: rosterGame,
      });
      setNewName('');
      setNewNick('');
      setPlayers(await api.getPlayers());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.seedDemoPlayers(rosterGame);
      setPlayers(await api.getPlayers());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (p: Player) => {
    setEditingId(p.id);
    setEditName(p.name);
    setEditNick(p.nickname);
  };

  const saveEdit = async (id: number) => {
    if (!editName.trim()) return;
    setError(null);
    try {
      await api.updatePlayer(id, {
        name: editName.trim(),
        nickname: editNick.trim(),
      });
      setEditingId(null);
      setPlayers(await api.getPlayers());
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    try {
      await api.deletePlayer(id);
      setPlayers(await api.getPlayers());
    } catch (err: any) {
      setError(err.message);
    }
  };

  const activePort = getActivePort(network);

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-950/70 border border-red-700 text-red-200 px-4 py-3 rounded-xl flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-300 hover:text-white"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Link
          to="/warhammer"
          className="bg-zinc-950 border border-zinc-800 hover:border-amber-500/60 rounded-2xl p-4 transition-colors"
        >
          <div className="text-zinc-400 text-xs font-bold uppercase tracking-wider">
            Tavoli Warhammer
          </div>
          <div className="mt-2 text-3xl font-black tabular-nums text-amber-400">
            {snapshot?.whActiveMatches.length ?? 0}
          </div>
          <div className="mt-1 text-xs text-zinc-500">Partite attive in sala</div>
        </Link>

        <Link
          to="/warhammer"
          className="bg-zinc-950 border border-zinc-800 hover:border-amber-500/60 rounded-2xl p-4 transition-colors"
        >
          <div className="text-zinc-400 text-xs font-bold uppercase tracking-wider">
            Timer Sala
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-black tabular-nums ${
                whSeconds <= 0 ? 'text-red-400' : 'text-emerald-300'
              }`}
            >
              {formatTimerClock(whSeconds)}
            </span>
            <span className="text-xs text-zinc-500 font-bold">WH</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
            <span
              className={`font-bold tabular-nums ${
                mtgSeconds <= 0 ? 'text-red-400' : 'text-indigo-300'
              }`}
            >
              {formatTimerClock(mtgSeconds)}
            </span>
            <span>MTG ({timersState?.magic.isRunning ? 'attivo' : 'pausa'})</span>
          </div>
        </Link>

        <Link
          to="/magic"
          className="bg-zinc-950 border border-zinc-800 hover:border-indigo-500/60 rounded-2xl p-4 transition-colors"
        >
          <div className="text-zinc-400 text-xs font-bold uppercase tracking-wider">
            Torneo Magic
          </div>
          <div className="mt-2 text-lg font-bold text-white truncate">
            {snapshot?.magicEvent?.event.name ?? 'Nessun evento'}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {snapshot?.magicEvent
              ? `Turno ${snapshot.magicEvent.event.current_round} • ${snapshot.magicEvent.players.length} giocatori`
              : 'Apri modulo Magic 1v1'}
          </div>
        </Link>

        <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
          <div className="text-zinc-400 text-xs font-bold uppercase tracking-wider">
            Giocatori Club
          </div>
          <div className="mt-2 text-3xl font-black tabular-nums text-cyan-300">
            {players.length}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            Warhammer: {whPlayers.length} • Magic: {mtgPlayers.length}
          </div>
        </div>
      </div>

      {/* LAN Quick Connect */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5">
        <div className="text-sm font-bold text-zinc-200 mb-3 uppercase tracking-wider">
          Connessione Rapida Rete Locale (LAN Offline)
        </div>
        {network &&
        ((network.interfaces && network.interfaces.length > 0) ||
          network.ips.length > 0 ||
          Boolean(network.localHost)) ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              ...(network.interfaces ??
                network.ips.map((ip) => ({ name: 'Rete locale', ip }))),
              ...(network.localHost
                ? [{ name: 'mDNS (.local)', ip: network.localHost }]
                : []),
            ].map(({ name, ip }) => (
              <div
                key={`${name}-${ip}`}
                className="bg-black/80 border border-zinc-800 rounded-xl p-3 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold">
                    {name}
                  </span>
                  <span className="text-zinc-200 font-mono font-bold">
                    {ip}
                  </span>
                </div>
                <div className="text-xs sm:text-sm font-mono text-emerald-300 break-all">
                  Console TO (Tablet): {formatLanUrl(ip, activePort, '/')}
                </div>
                <div className="text-xs sm:text-sm font-mono text-cyan-300 break-all">
                  Giocatori WH (Telefono):{' '}
                  {formatLanUrl(ip, activePort, '/play')}
                </div>
                <div className="text-xs sm:text-sm font-mono text-amber-300 break-all">
                  TV Warhammer:{' '}
                  {formatLanUrl(ip, activePort, '/live/warhammer')}
                </div>
                <div className="text-xs sm:text-sm font-mono text-indigo-300 break-all">
                  TV Magic: {formatLanUrl(ip, activePort, '/live/magic')}
                </div>
                <div className="text-xs font-mono text-zinc-500 break-all">
                  Hub / Split: {formatLanUrl(ip, activePort, '/live')} •
                  /live/split
                </div>

                <div className="pt-2 mt-1 border-t border-zinc-800/80 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setQrState({
                        title: 'QR Console TO (Tablet)',
                        subtitle: `${name} • ${ip}`,
                        path: '/',
                        host: ip,
                      })
                    }
                    className="touch-btn px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-emerald-300"
                  >
                    QR Tablet
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQrState({
                        title: 'QR Giocatori Warhammer',
                        subtitle: `${name} • Selezione Tavoli (/play)`,
                        path: '/play',
                        host: ip,
                      })
                    }
                    className="touch-btn px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-cyan-300"
                  >
                    QR /play
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQrState({
                        title: 'QR TV Warhammer',
                        subtitle: `${name} • Proiettore Warhammer`,
                        path: '/live/warhammer',
                        host: ip,
                      })
                    }
                    className="touch-btn px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-amber-300"
                  >
                    QR TV WH
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQrState({
                        title: 'QR TV Magic',
                        subtitle: `${name} • Proiettore Magic`,
                        path: '/live/magic',
                        host: ip,
                      })
                    }
                    className="touch-btn px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-indigo-300"
                  >
                    QR TV MTG
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-400">
            Nessun indirizzo LAN IPv4 esterno rilevato. Usa{' '}
            <code className="text-amber-300">http://localhost:{activePort}</code>{' '}
            su questo PC.
          </p>
        )}
      </section>

      {/* Dispositivi Connessi in Tempo Reale */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-zinc-200 uppercase tracking-wider">
            Dispositivi Connessi ({connectedClients.length})
          </div>
          <div className="text-xs text-zinc-400 font-semibold">
            {connectedClients.filter((c) => !c.isLocal).length} remoti •{' '}
            {connectedClients.filter((c) => c.isLocal).length} locali
          </div>
        </div>

        {connectedClients.length === 0 ? (
          <div className="text-sm text-zinc-500 border border-dashed border-zinc-800 rounded-xl py-4 text-center">
            Nessun client Socket.IO attivo al momento.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {connectedClients.map((client) => (
              <div
                key={client.id}
                className="bg-black/80 border border-zinc-800 rounded-xl p-3 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="font-mono text-sm font-bold text-white truncate">
                      {client.ip}
                    </span>
                    {client.isLocal && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-400 shrink-0">
                        Questo PC
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                    {formatTimeShort(client.connectedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${roleBadgeStyle(
                      client.role
                    )}`}
                  >
                    {client.role}
                  </span>
                  {client.standalone && (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-bold text-emerald-300">
                      PWA
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="truncate">{client.device}</span>
                  <span className="font-mono text-zinc-500 truncate max-w-[120px]">
                    {client.path}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Anagrafica Giocatori */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white">
              Anagrafiche Giocatori Separate
            </h1>
            <p className="text-sm text-zinc-400">
              {rosterGame === 'warhammer'
                ? 'Database giocatori Warhammer (Elo iniziale 1500 e segnapunti ai tavoli).'
                : 'Database giocatori Magic 1v1 (iscrizioni a Draft, Cubo, Costruito e Leghe).'}
            </p>
          </div>

          {activeRosterPlayers.length === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSeedDemo}
              className="touch-btn px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold disabled:opacity-50"
            >
              Carica 8 Giocatori Demo (
              {rosterGame === 'warhammer' ? 'WH' : 'Magic'})
            </button>
          )}
        </div>

        {/* Game Roster Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRosterGame('warhammer');
              setEditingId(null);
            }}
            className={`touch-btn px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
              rosterGame === 'warhammer'
                ? 'bg-amber-500 text-black'
                : 'bg-black border border-zinc-800 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            Warhammer ({whPlayers.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setRosterGame('magic');
              setEditingId(null);
            }}
            className={`touch-btn px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
              rosterGame === 'magic'
                ? 'bg-indigo-500 text-white'
                : 'bg-black border border-zinc-800 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            Magic 1v1 ({mtgPlayers.length})
          </button>
        </div>

        {/* Add Player Form */}
        <form
          onSubmit={handleAddPlayer}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome e Cognome *"
            required
            className="sm:col-span-5 bg-black border border-zinc-800 rounded-xl px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <input
            type="text"
            value={newNick}
            onChange={(e) => setNewNick(e.target.value)}
            placeholder="Nickname / Tag (opzionale)"
            className="sm:col-span-4 bg-black border border-zinc-800 rounded-xl px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className={`touch-btn sm:col-span-3 font-black rounded-xl px-4 py-3 disabled:opacity-50 ${
              rosterGame === 'warhammer'
                ? 'bg-amber-500 hover:bg-amber-400 text-black'
                : 'bg-indigo-500 hover:bg-indigo-400 text-white'
            }`}
          >
            + Aggiungi in {rosterGame === 'warhammer' ? 'WH' : 'Magic'}
          </button>
        </form>

        {/* Search */}
        <div className="relative">
          <Search
            className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Cerca giocatore ${
              rosterGame === 'warhammer' ? 'Warhammer' : 'Magic'
            } per nome o nickname...`}
            className="w-full bg-black border border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
          />
        </div>

        {/* Players List */}
        {filteredPlayers.length === 0 ? (
          <div className="text-center py-10 text-zinc-500 text-sm border border-dashed border-zinc-800 rounded-xl">
            {activeRosterPlayers.length === 0
              ? `Nessun giocatore ${
                  rosterGame === 'warhammer' ? 'Warhammer' : 'Magic'
                } registrato. Aggiungi il primo giocatore o carica gli 8 giocatori demo.`
              : 'Nessun giocatore trovato per la ricerca.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {filteredPlayers.map((p) => {
              const isEditing = editingId === p.id;
              return (
                <div
                  key={p.id}
                  className="bg-black/80 border border-zinc-800 rounded-xl px-4 py-3 flex items-center justify-between gap-3"
                >
                  {isEditing ? (
                    <div className="flex-1 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 min-w-[120px] bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-white"
                      />
                      <input
                        type="text"
                        value={editNick}
                        onChange={(e) => setEditNick(e.target.value)}
                        placeholder="Nickname"
                        className="w-32 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-white"
                      />
                      <button
                        type="button"
                        onClick={() => saveEdit(p.id)}
                        className="p-2 rounded-lg bg-emerald-600 text-white"
                        aria-label="Salva"
                      >
                        <Check className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-2 rounded-lg bg-zinc-800 text-zinc-300"
                        aria-label="Annulla"
                      >
                        <X className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {p.name}{' '}
                          {p.nickname && (
                            <span className="text-amber-400 text-xs font-normal ml-1">
                              &quot;{p.nickname}&quot;
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-400 flex items-center gap-3 mt-0.5">
                          {p.game === 'warhammer' ? (
                            <>
                              <span>
                                Elo WH:{' '}
                                <strong className="text-amber-300 tabular-nums">
                                  {p.elo_rating}
                                </strong>
                              </span>
                              <span>Partite WH: {p.matches_played}</span>
                            </>
                          ) : (
                            <span className="text-indigo-300 font-semibold">
                              Giocatore Magic 1v1
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(p)}
                          className="touch-btn p-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800"
                          title="Modifica"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(p.id)}
                          className="touch-btn p-2.5 rounded-lg bg-zinc-900 hover:bg-rose-950 text-zinc-400 hover:text-rose-300 border border-zinc-800"
                          title="Elimina"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <QrCodeModal
        open={qrState !== null}
        title={qrState?.title ?? ''}
        subtitle={qrState?.subtitle}
        path={qrState?.path ?? '/'}
        initialHost={qrState?.host ?? 'localhost'}
        hostOptions={buildHostOptions(network)}
        port={activePort}
        onClose={() => setQrState(null)}
      />
    </div>
  );
};
