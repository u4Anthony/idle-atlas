// Verification-only Vite config: the repo's own config, plus a per-run dependency cache so a
// verification server can run beside the developer's `npm run dev` (launch.sh passes
// --bypass-lock). Without a separate cacheDir, two servers would race on node_modules/.vite.
import { mergeConfig } from 'vite';
import process from 'node:process';
import base from '../../../../vite.config.js';

const cacheDir = process.env.VERIFY_VITE_CACHE_DIR;
if (!cacheDir) throw new Error('VERIFY_VITE_CACHE_DIR is not set; start this config through launch.sh');

export default mergeConfig(base, { cacheDir });
