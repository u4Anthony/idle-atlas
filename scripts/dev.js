// `npm run dev`: the backend and the Vite dev app together. Both read the backend's port from
// IDLE_ATLAS_PORT (the backend listens on it, Vite proxies /api to it), so it is set here, once.
import process from 'node:process';
import concurrently from 'concurrently';

process.env.IDLE_ATLAS_PORT ||= '8787';

const { result } = concurrently(
  [
    { command: 'python -m backend', name: 'api' },
    { command: 'vite', name: 'web' },
  ],
  { killOthersOn: ['failure', 'success'] },
);
result.then(() => process.exit(0), () => process.exit(1));
