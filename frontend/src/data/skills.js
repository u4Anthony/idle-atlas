import { canonicalSkillId } from './defaults';
import { clampLevel, levelToXp, xpToLevel } from '../xpTable';

// Convert the profile's level map into the app's skill state. Unknown/renamed skills are kept.
function skillsFromLevels(levels, xpTable) {
  const skills = {};
  Object.entries(levels).forEach(([rawKey, val]) => {
    const skillId = canonicalSkillId(rawKey);
    if (!skillId) return;

    if (typeof val === 'number' && !Number.isNaN(val)) {
      const clamped = clampLevel(xpTable, val);
      skills[skillId] = { level: clamped, xp: levelToXp(xpTable, clamped) };
    } else if (val && typeof val === 'object') {
      const rawXp = typeof val.xp === 'number' && !Number.isNaN(val.xp)
        ? Math.max(0, Math.floor(val.xp))
        : null;
      const rawLvl = typeof val.level === 'number' && !Number.isNaN(val.level)
        ? clampLevel(xpTable, val.level)
        : rawXp !== null
        ? xpToLevel(xpTable, rawXp)
        : null;

      if (rawLvl !== null) {
        skills[skillId] = {
          level: rawLvl,
          xp: rawXp !== null ? rawXp : levelToXp(xpTable, rawLvl),
        };
      }
    }
  });
  return skills;
}

export { skillsFromLevels };
