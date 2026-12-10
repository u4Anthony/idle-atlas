import { useCallback } from 'react';
import { clampLevel, levelToXp } from '../xpTable';

// Persist explicit what-if level overrides while Live Sync keeps the other skills current.
export function useSkillOverrides(setState, xpTable, saveSkills) {
  const updateSkillLevel = useCallback((skillId, lvl) => {
    const clamped = clampLevel(xpTable, lvl);
    setState((prev) => ({
      ...prev,
      skills: {
        ...prev.skills,
        [skillId]: { level: clamped, xp: levelToXp(xpTable, clamped) },
      },
      skillOverrides: { ...(prev.skillOverrides || {}), [skillId]: true },
    }));
  }, [setState, xpTable]);

  const resetSkillLevel = useCallback((skillId) => {
    const saveSkill = saveSkills?.[skillId];
    setState((prev) => {
      const skillOverrides = { ...(prev.skillOverrides || {}) };
      delete skillOverrides[skillId];
      return {
        ...prev,
        skillOverrides,
        skills: saveSkill ? { ...prev.skills, [skillId]: saveSkill } : prev.skills,
      };
    });
  }, [saveSkills, setState]);

  return { updateSkillLevel, resetSkillLevel };
}
