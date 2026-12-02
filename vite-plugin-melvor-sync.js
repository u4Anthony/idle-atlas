// vite-plugin-melvor-sync.js
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function defaultSaveRoot() {
  const platformDataDir = process.platform === 'win32'
    ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    : process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support')
    : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');

  return path.join(platformDataDir, 'Games By Malcs', 'Melvor Idle 2', 'steam');
}

async function discoverSaveFiles(steamRoot = defaultSaveRoot()) {
  const results = [];
  let entries;
  try {
    entries = await fsp.readdir(steamRoot, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const savesDir = path.join(steamRoot, entry.name, 'saves');
    try {
      const files = await fsp.readdir(savesDir, { withFileTypes: true });
      for (const file of files) {
        if (file.isFile() && /^save_.*\.sav$/i.test(file.name)) {
          const fullPath = path.join(savesDir, file.name);
          const stat = await fsp.stat(fullPath);
          results.push({
            id: `${entry.name}/${file.name}`,
            steamId: entry.name,
            fileName: file.name,
            fullPath,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            updatedAt: stat.mtime.toISOString(),
          });
        }
      }
    } catch {
      // Directory has no saves subfolder; skip
    }
  }

  return results.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

async function runEngine(projectRoot, args) {
  const engineScript = path.join(projectRoot, 'scripts', 'melvor_engine.py');
  const legacyScript = path.join(projectRoot, 'scripts', 'decode_save.py');
  const pythonBin = process.env.MELVOR_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

  if (fs.existsSync(engineScript)) {
    const { stdout } = await execFileAsync(pythonBin, [engineScript, ...args], {
      maxBuffer: 50 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  }

  if (fs.existsSync(legacyScript) && args[1] === 'profile') {
    const saveArgIdx = args.indexOf('--save');
    const { stdout } = await execFileAsync(pythonBin, [legacyScript, args[saveArgIdx + 1]], {
      maxBuffer: 20 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  }

  throw new Error('scripts/melvor_engine.py not found');
}

export function melvorLiveSyncPlugin(options = {}) {
  const steamRoot = options.saveRoot || options.steamRoot || process.env.MELVOR_SAVES_ROOT || defaultSaveRoot();

  return {
    name: 'vite-plugin-melvor-sync',
    configureServer(server) {
      const projectRoot = server.config.root;
      const sseClients = new Set();
      const lastMtimes = new Map();
      const profileCache = new Map();
      let engineQueue = Promise.resolve();
      let pollTimer = null;
      let debounceTimer = null;

      function broadcast(eventName, payload) {
        const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
        for (const res of sseClients) {
          res.write(msg);
        }
      }

      // ponytail: serialize access to melvor2sim's shared data/save cache; use per-save caches if parallel throughput becomes necessary.
      function queueEngine(args) {
        const result = engineQueue.then(() => runEngine(projectRoot, args));
        engineQueue = result.catch(() => {});
        return result;
      }

      async function getProfile(saveMeta, force = false) {
        const cacheKey = `${saveMeta.id}:${saveMeta.mtimeMs}`;
        if (!force && profileCache.has(cacheKey)) {
          return profileCache.get(cacheKey);
        }
        const parsed = await queueEngine(['--cmd', 'profile', '--save', saveMeta.fullPath]);
        const result = { ok: true, meta: saveMeta, ...parsed };
        profileCache.clear();
        profileCache.set(cacheKey, result);
        return result;
      }

      async function checkForChanges() {
        const saves = await discoverSaveFiles(steamRoot);
        for (const save of saves) {
          const prev = lastMtimes.get(save.id);
          if (prev !== undefined && prev !== save.mtimeMs) {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(async () => {
              try {
                const decoded = await getProfile(save, true);
                broadcast('save-updated', decoded);
              } catch (err) {
                broadcast('save-error', {
                  id: save.id,
                  error: err.message,
                });
              }
            }, 500);
          }
          lastMtimes.set(save.id, save.mtimeMs);
        }
      }

      checkForChanges();
      pollTimer = setInterval(checkForChanges, 2500);

      server.httpServer?.once('close', () => {
        clearInterval(pollTimer);
        clearTimeout(debounceTimer);
      });

      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/melvor/')) return next();

        const url = new URL(req.url, 'http://localhost');

        // 1) List discovered local .sav files
        if (url.pathname === '/api/melvor/saves') {
          const saves = await discoverSaveFiles(steamRoot);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ steamRoot, saves }));
          return;
        }

        // 2) Full dynamic profile + unpacked catalog + live bonuses & rates
        if (url.pathname === '/api/melvor/profile') {
          try {
            const saves = await discoverSaveFiles(steamRoot);
            const requestedId = url.searchParams.get('id');
            const force = url.searchParams.get('force') === '1';
            const target = requestedId ? saves.find((s) => s.id === requestedId) : saves[0];

            if (!target) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: `No save_*.sav files found under ${steamRoot}` }));
              return;
            }

            const decoded = await getProfile(target, force);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(decoded));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        // 3) Dynamic multi-stage leveling planner via melvor2sim
        if (url.pathname === '/api/melvor/plan') {
          try {
            const saves = await discoverSaveFiles(steamRoot);
            const requestedId = url.searchParams.get('id');
            const targetSave = requestedId ? saves.find((s) => s.id === requestedId) : saves[0];

            if (!targetSave) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'No save file found' }));
              return;
            }

            const skill = url.searchParams.get('skill') || 'Woodcutting';
            const targetLevel = url.searchParams.get('target') || '80';
            const mode = url.searchParams.get('mode') || 'self_sufficient';

            const plan = await queueEngine([
              '--cmd', 'plan',
              '--save', targetSave.fullPath,
              '--skill', skill,
              '--target', String(targetLevel),
              '--mode', mode,
            ]);

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(plan));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        // 4) On-demand combat survival simulation for the selected target.
        if (url.pathname === '/api/melvor/safety') {
          try {
            const saves = await discoverSaveFiles(steamRoot);
            const requestedId = url.searchParams.get('id');
            const targetSave = requestedId ? saves.find((s) => s.id === requestedId) : saves[0];

            if (!targetSave) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'No save file found' }));
              return;
            }

            const activityId = url.searchParams.get('activity') || '';
            const food = url.searchParams.get('food') || '';
            const result = await queueEngine([
              '--cmd', 'safety',
              '--save', targetSave.fullPath,
              '--activity-id', activityId,
              '--food', food,
            ]);

            if (!result.ok) res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        // 5) Server-Sent Events (SSE) live stream
        if (url.pathname === '/api/melvor/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(`event: connected\ndata: ${JSON.stringify({ status: 'watching', steamRoot })}\n\n`);
          sseClients.add(res);

          req.on('close', () => {
            sseClients.delete(res);
          });
          return;
        }

        next();
      });
    },
  };
}
