import { useEffect, useState, useCallback, useRef } from 'react';

// `saveStatus.state` is the one value the app switches on (NoSaveScreen maps each one to a screen):
//   'checking'           before the first answer
//   'no_saves_found' | 'engine_data_missing' | 'decode_failed'
//                        from GET /api/melvor/status, with its detail (see backend/server.py)
//   'load_failed'        the backend answered with an error, for example /profile after a ready status
//                        ({ error, save? })
//   'unreachable'        the backend did not answer ({ error })
//   'ready'              status said ready and that save's profile has been applied ({ save })

// No answer, or one that isn't JSON (a proxy's error page): the backend is not reachable.
class Unreachable extends Error {}

async function getJson(url, { signal } = {}) {
  let res;
  let data;
  try {
    res = await fetch(url, { signal });
    data = await res.json();
  } catch (err) {
    throw new Unreachable(err.message);
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || `${url} answered ${res.status}`);
  return data;
}

export function useMelvorLiveSync({ onProfileUpdate, enabled = true }) {
  const [saves, setSaves] = useState([]);
  const [selectedSaveId, setSelectedSaveIdState] = useState('');
  const [saveStatus, setSaveStatus] = useState({ state: 'checking' });
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [decoderMode, setDecoderMode] = useState(null);
  // The id the next check asks about, readable from the event stream's handlers without re-subscribing.
  const selectedRef = useRef('');
  // Only the newest refresh may update state or choose a save; abort the request it replaced.
  const requestSeq = useRef(0);
  const abortRef = useRef(null);
  // Save ids whose deletion event arrived; stale list responses must not re-add them.
  const deletedIdsRef = useRef(new Set());

  const select = useCallback((id) => {
    selectedRef.current = id;
    setSelectedSaveIdState(id);
  }, []);

  // /saves (for the picker), /status, then, when ready, /profile, which the status check already cached.
  const refresh = useCallback(
    async ({ force = false } = {}) => {
      const requestId = ++requestSeq.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestedId = selectedRef.current;
      const isCurrent = () => requestSeq.current === requestId;
      let save;
      try {
        const list = await getJson('/api/melvor/saves', { signal: controller.signal });
        if (!isCurrent()) return;
        setSaves((list.saves || []).filter((save) => !deletedIdsRef.current.has(save.id)));
        const status = await getJson(
          `/api/melvor/status${requestedId ? `?id=${encodeURIComponent(requestedId)}` : ''}`,
          { signal: controller.signal }
        );
        if (!isCurrent()) return;
        if (status.state !== 'ready') {
          setSaveStatus(status);
          return;
        }
        save = status.save;
        const params = new URLSearchParams({ id: status.save.id });
        if (force) params.set('force', '1');
        const profile = await getJson(`/api/melvor/profile?${params.toString()}`, { signal: controller.signal });
        if (!isCurrent()) return;
        onProfileUpdate?.(profile);
        setDecoderMode(profile.decoderMode);
        setLastSyncedAt(new Date());
        select(status.save.id);
        setSaveStatus(status);
      } catch (err) {
        if (!isCurrent() || controller.signal.aborted || err?.name === 'AbortError') return;
        setSaveStatus(
          err instanceof Unreachable
            ? { state: 'unreachable', error: err.message }
            : { state: 'load_failed', error: err.message, save }
        );
      }
    },
    [onProfileUpdate, select]
  );

  const selectSave = useCallback((id) => {
    select(id);
    // Do not keep rendering the previous save while the new selection loads.
    setSaveStatus({ state: 'checking' });
    refresh();
  }, [refresh, select]);

  const fetchPlan = useCallback(
    async ({ skill, target, mode = 'self_sufficient', levels = null }) => {
      const params = new URLSearchParams({
        skill,
        target: String(target),
        mode,
      });
      if (selectedSaveId) params.set('id', selectedSaveId);
      if (levels && Object.keys(levels).length > 0) {
        params.set('levels', JSON.stringify(levels));
      }
      const res = await fetch(`/api/melvor/plan?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const err = new Error(data.error || 'Failed to compute dynamic plan');
        // A target outside what the planner accepts: { min, max }. The tab shows it as a validation message.
        err.validRange = data.validRange || null;
        throw err;
      }
      return data;
    },
    [selectedSaveId]
  );

  const fetchSafety = useCallback(
    async ({ activityId, foodId = '' }) => {
      const params = new URLSearchParams({ activity: activityId, food: foodId });
      if (selectedSaveId) params.set('id', selectedSaveId);
      const res = await fetch(`/api/melvor/safety?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to simulate idle safety');
      }
      return data;
    },
    [selectedSaveId]
  );

  // Engine rates for the player's custom actions: { [action id]: rates }.
  const fetchRates = useCallback(
    async (actions) => {
      const res = await fetch('/api/melvor/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedSaveId,
          actions: actions.map(({ id, name, skill, level, xp, interval, directGp, inputs, outputs }) => ({
            id, name, skill, level, xp, interval, directGp, inputs, outputs,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to compute custom action rates');
      }
      return data.rates;
    },
    [selectedSaveId]
  );

  // Gold target quantities and full resource paths for engine actions, optionally using free bank stock.
  const fetchGoldPlan = useCallback(
    async ({ actions, targetGp, bank }) => {
      const res = await fetch('/api/melvor/gold-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedSaveId, actions, targetGp, bank }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to compute gold plans');
      }
      return data.plans;
    },
    [selectedSaveId]
  );

  // The engine's offline session: `action` is an action id or 'auto'.
  const fetchAfk = useCallback(
    async ({ hours, action = 'auto' }) => {
      const params = new URLSearchParams({ hours: String(hours), action });
      if (selectedSaveId) params.set('id', selectedSaveId);
      const res = await fetch(`/api/melvor/afk?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const error = new Error(data.error || 'Failed to simulate the AFK session');
        error.code = data.code;
        throw error;
      }
      return data;
    },
    [selectedSaveId]
  );

  // The first check, and again whenever sync is resumed.
  useEffect(() => {
    if (!enabled) {
      requestSeq.current += 1;
      abortRef.current?.abort();
      return;
    }
    const timer = setTimeout(() => refresh(), 0);
    return () => clearTimeout(timer);
  }, [enabled, refresh]);

  useEffect(() => () => {
    requestSeq.current += 1;
    abortRef.current?.abort();
  }, []);

  // A save that changed, or failed to read, re-checks the status, so the screen follows the save.
  // A deleted save is removed from the picker immediately; if it was selected, refresh to the newest save.
  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource('/api/melvor/events');
    const eventSaveId = (event) => {
      try {
        const data = JSON.parse(event.data);
        return data.meta?.id || data.id || data.save?.id || '';
      } catch {
        return '';
      }
    };
    const recheck = (event) => {
      const id = eventSaveId(event);
      if (id) deletedIdsRef.current.delete(id);
      if (!selectedRef.current || id === selectedRef.current) refresh();
    };
    const removed = (event) => {
      const id = eventSaveId(event);
      if (!id) return;
      deletedIdsRef.current.add(id);
      setSaves((current) => current.filter((save) => save.id !== id));
      if (selectedRef.current === id) select('');
      // Always re-check: a fallback refresh may still be loading a save that disappeared too.
      refresh();
    };
    es.addEventListener('save-updated', recheck);
    es.addEventListener('save-error', recheck);
    es.addEventListener('save-deleted', removed);
    return () => es.close();
  }, [enabled, refresh, select]);

  return {
    saveStatus,
    saves,
    selectedSaveId,
    setSelectedSaveId: selectSave,
    lastSyncedAt,
    decoderMode,
    retry: () => refresh(),
    syncNow: () => refresh({ force: true }),
    fetchPlan,
    fetchSafety,
    fetchRates,
    fetchGoldPlan,
    fetchAfk,
  };
}
