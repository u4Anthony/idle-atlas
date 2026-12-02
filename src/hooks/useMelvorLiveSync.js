import { useEffect, useState, useCallback } from 'react';

export function useMelvorLiveSync({ onProfileUpdate, enabled = true }) {
  const [saves, setSaves] = useState([]);
  const [selectedSaveId, setSelectedSaveId] = useState('');
  const [status, setStatus] = useState('idle'); // idle | connected | error
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [decoderMode, setDecoderMode] = useState(null);
  const [error, setError] = useState(null);

  const fetchProfile = useCallback(
    async (id = selectedSaveId, force = false) => {
      try {
        const params = new URLSearchParams();
        if (id) params.set('id', id);
        if (force) params.set('force', '1');
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/melvor/profile${qs}`);
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to read save file');
        }
        setDecoderMode(data.decoderMode);
        setLastSyncedAt(new Date());
        setError(null);
        setStatus('connected');
        onProfileUpdate?.(data);
      } catch (err) {
        setError(err.message);
        setStatus('error');
      }
    },
    [selectedSaveId, onProfileUpdate]
  );

  const fetchPlan = useCallback(
    async ({ skill, target, mode = 'self_sufficient' }) => {
      const params = new URLSearchParams({
        skill,
        target: String(target),
        mode,
      });
      if (selectedSaveId) params.set('id', selectedSaveId);
      const res = await fetch(`/api/melvor/plan?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to compute dynamic plan');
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

  useEffect(() => {
    if (!enabled) return;
    fetch('/api/melvor/saves')
      .then((r) => r.json())
      .then((data) => {
        setSaves(data.saves || []);
        if (data.saves?.length) {
          setSelectedSaveId((currentId) => currentId || data.saves[0].id);
        }
      })
      .catch((err) => setError(err.message));
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !selectedSaveId) return;
    const timer = setTimeout(() => fetchProfile(selectedSaveId), 0);
    return () => clearTimeout(timer);
  }, [enabled, selectedSaveId, fetchProfile]);

  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource('/api/melvor/events');

    es.addEventListener('connected', () => {
      setStatus('connected');
      setError(null);
    });

    es.addEventListener('save-updated', (event) => {
      const data = JSON.parse(event.data);
      if (!selectedSaveId || data.meta?.id === selectedSaveId) {
        setDecoderMode(data.decoderMode);
        setLastSyncedAt(new Date());
        setError(null);
        setStatus('connected');
        onProfileUpdate?.(data);
      }
    });

    es.addEventListener('save-error', (event) => {
      const data = JSON.parse(event.data);
      setError(data.error);
      setStatus('error');
    });

    es.onerror = () => setStatus('error');

    return () => es.close();
  }, [enabled, selectedSaveId, onProfileUpdate]);

  return {
    saves,
    selectedSaveId,
    setSelectedSaveId,
    status,
    lastSyncedAt,
    decoderMode,
    error,
    syncNow: () => fetchProfile(selectedSaveId, true),
    fetchPlan,
    fetchSafety,
  };
}
