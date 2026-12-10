import { useCallback } from 'react';
import { clampLevel, levelToXp } from '../xpTable';

// Persist explicit what-if level overrides while Live Sync keeps the other skills current.
// `profile` edits are sticky; `leveling` edits are temporary for the current Skill Leveling view.
export function useSkillOverrides(setState, xpTable, saveSkills) {
  const updateSkillLevel = useCallback((skillId, lvl, source = 'profile') => {
    const clamped = clampLevel(xpTable, lvl);
    setState((prev) => {
      const current = prev.skillOverrides?.[skillId];
      const nextSource = source === 'leveling' && current !== 'profile' ? 'leveling' : 'profile';
      return {
        ...prev,
        skills: {
          ...prev.skills,
          [skillId]: { level: clamped, xp: levelToXp(xpTable, clamped) },
        },
        skillOverrides: { ...(prev.skillOverrides || {}), [skillId]: nextSource },
      };
    });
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

  const resetEphemeralSkill = useCallback((skillId) => {
    const saveSkill = saveSkills?.[skillId];
    setState((prev) => {
      if (prev.skillOverrides?.[skillId] !== 'leveling') return prev;
      const skillOverrides = { ...prev.skillOverrides };
      delete skillOverrides[skillId];
      return {
        ...prev,
        skillOverrides,
        skills: saveSkill ? { ...prev.skills, [skillId]: saveSkill } : prev.skills,
      };
    });
  }, [saveSkills, setState]);

  const resetEphemeralSkills = useCallback(() => {
    setState((prev) => {
      const ephemeral = Object.keys(prev.skillOverrides || {})
        .filter((skillId) => prev.skillOverrides[skillId] === 'leveling');
      if (ephemeral.length === 0) return prev;
      const skillOverrides = { ...prev.skillOverrides };
      const skills = { ...prev.skills };
      for (const skillId of ephemeral) {
        delete skillOverrides[skillId];
        if (saveSkills?.[skillId]) skills[skillId] = saveSkills[skillId];
      }
      return { ...prev, skillOverrides, skills };
    });
  }, [saveSkills, setState]);

  return { updateSkillLevel, resetSkillLevel, resetEphemeralSkill, resetEphemeralSkills };
}
