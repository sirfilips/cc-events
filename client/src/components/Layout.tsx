import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { socket, useSocketStatus } from '../lib/socket';
import { useIsHostPc } from '../lib/useHostPc';
import {
  LiveSnapshot,
  MtgEventSummary,
  MtgLeague,
  ProjectorScreensState,
  ProjectorUpdatePayload,
} from '../types';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const location = useLocation();
  const connected = useSocketStatus();
  const { isHostPc } = useIsHostPc();
  const [screens, setScreens] = useState<ProjectorScreensState>({
    warhammer: { mode: 'warhammer_live' },
    magic: {
      mode: 'magic_event',
      selectedEventId: null,
      selectedLeagueId: null,
    },
  });
  const [events, setEvents] = useState<MtgEventSummary[]>([]);
  const [leagues, setLeagues] = useState<MtgLeague[]>([]);
  const [projectorBarOpen, setProjectorBarOpen] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const loadMeta = async () => {
    try {
      const [snap, evs, lgs] = await Promise.all([
        api.getLiveSnapshot(),
        api.getMtgEvents(),
        api.getMtgLeagues(),
      ]);
      setScreens(snap.screens);
      setEvents(evs);
      setLeagues(lgs);
    } catch {
      // ignore transient network errors on bar
    }
  };

  useEffect(() => {
    loadMeta();

    const onProjector = (state: ProjectorScreensState) => {
      setScreens(state);
    };
    const onSnapshot = (snap: LiveSnapshot) => {
      setScreens(snap.screens);
      Promise.all([api.getMtgEvents(), api.getMtgLeagues()])
        .then(([evs, lgs]) => {
          setEvents(evs);
          setLeagues(lgs);
        })
        .catch(() => {});
    };

    socket.on('projector:state', onProjector);
    socket.on('live:snapshot', onSnapshot);

    return () => {
      socket.off('projector:state', onProjector);
      socket.off('live:snapshot', onSnapshot);
    };
  }, []);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const updateScreen = async (payload: ProjectorUpdatePayload) => {
    try {
      const updated = await api.setProjector(payload);
      setScreens(updated);
    } catch {
      // ignore
    }
  };

  const navItems = isHostPc
    ? [
        { path: '/', label: 'Sala & Giocatori', shortLabel: 'Home' },
        { path: '/warhammer', label: 'Warhammer', shortLabel: 'WH' },
        { path: '/magic', label: 'Magic 1v1', shortLabel: 'Magic' },
      ]
    : [
        { path: '/warhammer', label: 'Warhammer', shortLabel: 'WH' },
        { path: '/magic', label: 'Magic 1v1', shortLabel: 'Magic' },
      ];

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex flex-col">
      {/* Main Header Navigation */}
      <header className="bg-zinc-950 border-b border-zinc-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto min-w-0">
            <Link
              to={isHostPc ? '/' : '/warhammer'}
              className="flex items-center gap-2.5 font-black text-white tracking-tight whitespace-nowrap pr-1 sm:pr-2 shrink-0"
            >
              <img
                src="/logo.png"
                alt="CC-Events"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white p-0.5 ring-1 ring-amber-400/70 object-contain shrink-0"
              />
              <span className="hidden sm:inline text-lg tracking-tight">
                CC-<span className="text-amber-400">Events</span>
              </span>
            </Link>

            <nav className="flex items-center gap-1 sm:gap-1.5">
              {navItems.map((item) => {
                const active = location.pathname === item.path;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`touch-btn px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-amber-500 text-black shadow-sm'
                        : 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                    }`}
                  >
                    <span className="sm:hidden">{item.shortLabel}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="touch-btn px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
                title="Installa CC-Events come app sul dispositivo"
              >
                Installa App
              </button>
            )}

            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-zinc-800 bg-zinc-900 text-zinc-300"
              title={connected ? 'Sincronizzazione LAN attiva' : 'Riconnessione...'}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'
                }`}
              />
              <span className="hidden md:inline">
                {connected ? 'LAN' : 'Offline'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setProjectorBarOpen((v) => !v)}
              className={`md:hidden touch-btn px-2.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                projectorBarOpen
                  ? 'bg-indigo-600 text-white border-indigo-400'
                  : 'bg-zinc-900 text-zinc-200 border-zinc-700'
              }`}
              aria-expanded={projectorBarOpen}
              aria-label="Controllo schermi proiettore"
            >
              TV
            </button>

            <Link
              to="/live"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden md:flex touch-btn items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              <span>Proiettori /live</span>
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Link>
          </div>
        </div>

        {/* Barra Controllo Schermi Indipendenti */}
        <div
          className={`${
            projectorBarOpen ? 'block' : 'hidden'
          } md:block bg-zinc-950/95 border-t border-zinc-800/90`}
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5">
            {/* Schermo Warhammer */}
            <div className="flex flex-wrap items-center gap-1.5 bg-black/80 border border-zinc-800 rounded-xl px-2.5 py-1.5">
              <Link
                to="/live/warhammer"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-amber-400 hover:text-amber-300 pr-1.5"
                title="Apri schermo Warhammer in una nuova scheda"
              >
                <span>TV Warhammer</span>
                <ExternalLink className="w-3 h-3 opacity-80" strokeWidth={1.75} />
              </Link>

              <button
                type="button"
                onClick={() =>
                  updateScreen({ screen: 'warhammer', mode: 'warhammer_live' })
                }
                className={`touch-btn px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                  screens.warhammer.mode === 'warhammer_live'
                    ? 'bg-amber-500 text-black'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Tavoli Live
              </button>

              <button
                type="button"
                onClick={() =>
                  updateScreen({ screen: 'warhammer', mode: 'warhammer_elo' })
                }
                className={`touch-btn px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                  screens.warhammer.mode === 'warhammer_elo'
                    ? 'bg-amber-500 text-black'
                    : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Classifica Elo
              </button>
            </div>

            {/* Schermo Magic */}
            <div className="flex flex-wrap items-center gap-1.5 bg-black/80 border border-zinc-800 rounded-xl px-2.5 py-1.5">
              <Link
                to="/live/magic"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-indigo-400 hover:text-indigo-300 pr-1.5"
                title="Apri schermo Magic in una nuova scheda"
              >
                <span>TV Magic</span>
                <ExternalLink className="w-3 h-3 opacity-80" strokeWidth={1.75} />
              </Link>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    updateScreen({ screen: 'magic', mode: 'magic_event' })
                  }
                  className={`touch-btn px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                    screens.magic.mode === 'magic_event'
                      ? 'bg-indigo-500 text-white'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  Torneo
                </button>
                {events.length > 0 && (
                  <select
                    aria-label="Seleziona evento Magic per schermo Magic"
                    value={screens.magic.selectedEventId ?? ''}
                    onChange={(e) =>
                      updateScreen({
                        screen: 'magic',
                        mode: 'magic_event',
                        selectedEventId: e.target.value
                          ? Number(e.target.value)
                          : null,
                      })
                    }
                    className="bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs rounded-lg px-2 py-1 max-w-[140px]"
                  >
                    <option value="">Auto</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    updateScreen({ screen: 'magic', mode: 'magic_league' })
                  }
                  className={`touch-btn px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                    screens.magic.mode === 'magic_league'
                      ? 'bg-indigo-500 text-white'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  Lega
                </button>
                {leagues.length > 0 && (
                  <select
                    aria-label="Seleziona lega Magic per schermo Magic"
                    value={screens.magic.selectedLeagueId ?? ''}
                    onChange={(e) =>
                      updateScreen({
                        screen: 'magic',
                        mode: 'magic_league',
                        selectedLeagueId: e.target.value
                          ? Number(e.target.value)
                          : null,
                      })
                    }
                    className="bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs rounded-lg px-2 py-1 max-w-[140px]"
                  >
                    <option value="">Auto</option>
                    {leagues.map((lg) => (
                      <option key={lg.id} value={lg.id}>
                        {lg.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5">
        {children}
      </main>
    </div>
  );
};
