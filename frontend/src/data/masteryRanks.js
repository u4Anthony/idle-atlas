const MASTERY_GUILD_RANKS = {
  None: { label: 'None', xpBonus: 0, presBonus: 0, doubleBonus: 0, desc: 'No guild bonuses' },
  Apprentice: { label: 'Apprentice', xpBonus: 10, presBonus: 0, doubleBonus: 0, desc: '+10% Skill XP' },
  Journeyman: { label: 'Journeyman', xpBonus: 10, presBonus: 5, doubleBonus: 5, desc: '+10% XP, +5% Pres/Double' },
  Veteran: { label: 'Veteran', xpBonus: 10, presBonus: 10, doubleBonus: 10, desc: '+10% XP, +10% Pres/Double, 2nd Utility' },
};

export { MASTERY_GUILD_RANKS };
