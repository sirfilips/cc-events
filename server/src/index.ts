import { getDb } from './db/database';
import { createServerApp } from './app';
import { getLanInterfaces, getLocalHostname } from './routes/live';

const PORT = Number(process.env.PORT || 3001);
const HOST = '0.0.0.0';

const db = getDb();
const { httpServer } = createServerApp(db, PORT);

httpServer.listen(PORT, HOST, () => {
  const interfaces = getLanInterfaces();
  const localHost = getLocalHostname();
  console.log(`\n==================================================`);
  console.log(`  CC-Events Server in ascolto su http://${HOST}:${PORT}`);
  console.log(`==================================================`);
  console.log(`  Locale:        http://localhost:${PORT}`);
  console.log(
    `  mDNS (.local): Prod: http://${localHost}:${PORT} | Dev: http://${localHost}:5173`
  );
  for (const iface of interfaces) {
    console.log(
      `  [${iface.name}] Prod: http://${iface.ip}:${PORT} | Dev: http://${iface.ip}:5173`
    );
  }
  console.log(`==================================================\n`);
});
