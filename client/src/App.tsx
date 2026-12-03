import React, { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { WarhammerPage } from './pages/WarhammerPage';
import { MagicPage } from './pages/MagicPage';
import { LivePage } from './pages/LivePage';
import { PlayerWarhammerPage } from './pages/PlayerWarhammerPage';
import { socket } from './lib/socket';
import { useIsHostPc } from './lib/useHostPc';

const ClientPresenceReporter: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    const report = () => {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((window.navigator as any).standalone);
      socket.emit('client:hello', {
        path: location.pathname,
        standalone,
      });
    };

    if (socket.connected) {
      report();
    }
    socket.on('connect', report);
    return () => {
      socket.off('connect', report);
    };
  }, [location.pathname]);

  return null;
};

const HomeRoute: React.FC = () => {
  const { isHostPc, resolved } = useIsHostPc();

  if (!resolved && !isHostPc) {
    return <div className="min-h-screen bg-black" />;
  }

  if (resolved && !isHostPc) {
    return <Navigate to="/warhammer" replace />;
  }

  return (
    <Layout>
      <HomePage />
    </Layout>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <ClientPresenceReporter />
      <Routes>
        <Route path="/live" element={<LivePage channel="selector" />} />
        <Route
          path="/live/warhammer"
          element={<LivePage channel="warhammer" />}
        />
        <Route path="/live/magic" element={<LivePage channel="magic" />} />
        <Route path="/live/split" element={<LivePage channel="split" />} />
        <Route path="/play" element={<PlayerWarhammerPage />} />
        <Route
          path="/play/table/:tableNumber"
          element={<PlayerWarhammerPage />}
        />
        <Route path="/" element={<HomeRoute />} />
        <Route
          path="/warhammer"
          element={
            <Layout>
              <WarhammerPage />
            </Layout>
          }
        />
        <Route
          path="/magic"
          element={
            <Layout>
              <MagicPage />
            </Layout>
          }
        />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
