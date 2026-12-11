// Validation and normalization for the state the app persists and imports. The live save owns
// levels/bank/GP; keep-list choices and custom actions are the user's own data.
export const EMPTY_STATE = {
  gp: 0,
  skills: {},
  bank: {},
  keepList: {},
  keepReasons: {},
  skillOverrides: {},
  keepListVersion: 1,
  customActions: [],
};

// State saved before the no-save screen carries presetKey: skills and bank were seeded from a starter
// preset, not the player, so they are dropped and the base state keeps its own. GP, keep list and custom
// actions are still the user's.
const PRESET_SEEDED = ['presetKey', 'skills', 'bank'];
// Hand-entered modifiers from before the save became their only source. Old state that has them still
// loads; they are dropped.
const RETIRED = ['masteryRank', 'modifiers', 'thugChestKey'];
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isSafeKey = (key) => typeof key === 'string' && key.length > 0 && !UNSAFE_KEYS.has(key);

function invalid(strict, message) {
  return strict ? { ok: false, error: message } : { ok: true, skip: true };
}

function normalizeGp(value, strict) {
  if (!isFiniteNumber(value) || value < 0) {
    return invalid(strict, 'gp must be a non-negative finite number.');
  }
  return { ok: true, value };
}

function normalizeSkills(value, strict) {
  if (!isRecord(value)) return invalid(strict, 'skills must be an object of skill entries.');
  const skills = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isSafeKey(key)) continue;
    if (typeof entry === 'number') {
      if (!Number.isFinite(entry) || entry < 1) {
        if (strict) return { ok: false, error: `skills.${key} must be a valid level.` };
        continue;
      }
      skills[key] = { level: Math.floor(entry), xp: 0 };
      continue;
    }
    if (!isRecord(entry)) {
      if (strict) return { ok: false, error: `skills.${key} must be an object with level and xp.` };
      continue;
    }
    const hasLevel = entry.level !== undefined;
    const hasXp = entry.xp !== undefined;
    if (!hasLevel && !hasXp) {
      if (strict) return { ok: false, error: `skills.${key} must include a numeric level or xp.` };
      continue;
    }
    if (hasLevel && (!isFiniteNumber(entry.level) || entry.level < 1)) {
      if (strict) return { ok: false, error: `skills.${key}.level must be a positive number.` };
      continue;
    }
    if (hasXp && (!isFiniteNumber(entry.xp) || entry.xp < 0)) {
      if (strict) return { ok: false, error: `skills.${key}.xp must be a non-negative number.` };
      continue;
    }
    skills[key] = {
      level: hasLevel ? Math.floor(entry.level) : 1,
      xp: hasXp ? Math.floor(entry.xp) : 0,
    };
  }
  return { ok: true, value: skills };
}

function normalizeSkillOverrides(value, strict) {
  if (!isRecord(value)) return invalid(strict, 'skillOverrides must be an object of override sources.');
  const overrides = {};
  for (const [key, source] of Object.entries(value)) {
    if (!isSafeKey(key)) continue;
    // Older exports stored `true`; those edits were sticky, so treat them as Profile & Bank edits.
    if (source === false) continue;
    const normalized = source === true ? 'profile' : source;
    if (normalized !== 'profile' && normalized !== 'leveling') {
      if (strict) return { ok: false, error: `skillOverrides.${key} must be "profile" or "leveling".` };
      continue;
    }
    overrides[key] = normalized;
  }
  return { ok: true, value: overrides };
}

function normalizeBank(value, strict) {
  if (!isRecord(value)) return invalid(strict, 'bank must be an object mapping item ids to quantities.');
  const bank = {};
  for (const [key, qty] of Object.entries(value)) {
    if (!isSafeKey(key)) continue;
    if (!isFiniteNumber(qty) || qty < 0) {
      if (strict) return { ok: false, error: `bank.${key} must be a non-negative finite number.` };
      continue;
    }
    bank[key] = Math.floor(qty);
  }
  return { ok: true, value: bank };
}

function normalizeKeepList(value, strict) {
  if (!isRecord(value)) return invalid(strict, 'keepList must be an object of true/false flags.');
  const keepList = {};
  for (const [key, protectedFlag] of Object.entries(value)) {
    if (!isSafeKey(key)) continue;
    if (typeof protectedFlag !== 'boolean') {
      if (strict) return { ok: false, error: `keepList.${key} must be true or false.` };
      continue;
    }
    keepList[key] = protectedFlag;
  }
  return { ok: true, value: keepList };
}

function normalizeKeepReasons(value, strict) {
  if (!isRecord(value)) return invalid(strict, 'keepReasons must be an object of text notes.');
  const reasons = {};
  for (const [key, reason] of Object.entries(value)) {
    if (!isSafeKey(key)) continue;
    if (typeof reason !== 'string' || reason.length > 200) {
      if (strict) return { ok: false, error: `keepReasons.${key} must be a string of at most 200 characters.` };
      continue;
    }
    if (reason.trim()) reasons[key] = reason;
  }
  return { ok: true, value: reasons };
}

function normalizeKeepListVersion(value, strict) {
  if (!isFiniteNumber(value) || value < 0) {
    return invalid(strict, 'keepListVersion must be a non-negative finite number.');
  }
  return { ok: true, value };
}

function normalizeItemQuantities(value, label, strict) {
  if (value === undefined) return { ok: true, value: [] };
  if (!Array.isArray(value)) {
    return strict ? { ok: false, error: `${label} must be an array of item quantities.` } : { ok: true, value: [] };
  }
  const entries = [];
  for (let i = 0; i < value.length; i += 1) {
    const entry = value[i];
    if (
      !isRecord(entry)
      || !isSafeKey(entry.item)
      || !isFiniteNumber(entry.qty)
      || entry.qty < 0
    ) {
      if (strict) {
        return { ok: false, error: `${label}[${i}] must have an item id and a non-negative quantity.` };
      }
      continue;
    }
    entries.push({ item: entry.item, qty: entry.qty });
  }
  return { ok: true, value: entries };
}

function normalizeCustomActions(value, strict) {
  if (!Array.isArray(value)) return invalid(strict, 'customActions must be an array.');
  const actions = [];
  for (let i = 0; i < value.length; i += 1) {
    const action = value[i];
    if (!isRecord(action)) {
      if (strict) return { ok: false, error: `customActions[${i}] must be an object.` };
      continue;
    }
    if (typeof action.id !== 'string' || !action.id) {
      if (strict) return { ok: false, error: `customActions[${i}].id must be a non-empty string.` };
      continue;
    }
    if (typeof action.name !== 'string') {
      if (strict) return { ok: false, error: `customActions[${i}].name must be a string.` };
      continue;
    }
    if (typeof action.skill !== 'string' || !action.skill) {
      if (strict) return { ok: false, error: `customActions[${i}].skill must be a non-empty string.` };
      continue;
    }
    const numbers = {};
    let badNumber = false;
    for (const key of ['level', 'xp', 'interval', 'directGp']) {
      const number = action[key];
      const min = key === 'level' ? 1 : key === 'directGp' ? -Infinity : 0;
      if (!isFiniteNumber(number) || number < min || (key === 'interval' && number <= 0)) {
        if (strict) return { ok: false, error: `customActions[${i}].${key} must be a valid number.` };
        badNumber = true;
        break;
      }
      numbers[key] = number;
    }
    if (badNumber) continue;
    if (action.inputs !== undefined && !Array.isArray(action.inputs)) {
      if (strict) return { ok: false, error: `customActions[${i}].inputs must be an array.` };
      continue;
    }
    if (action.outputs !== undefined && !Array.isArray(action.outputs)) {
      if (strict) return { ok: false, error: `customActions[${i}].outputs must be an array.` };
      continue;
    }
    const inputs = normalizeItemQuantities(action.inputs, `customActions[${i}].inputs`, strict);
    if (!inputs.ok) return inputs;
    const outputs = normalizeItemQuantities(action.outputs, `customActions[${i}].outputs`, strict);
    if (!outputs.ok) return outputs;
    actions.push({
      ...action,
      ...numbers,
      inputs: inputs.value,
      outputs: outputs.value,
    });
  }
  return { ok: true, value: actions };
}

const NORMALIZERS = {
  gp: normalizeGp,
  skills: normalizeSkills,
  bank: normalizeBank,
  keepList: normalizeKeepList,
  keepReasons: normalizeKeepReasons,
  skillOverrides: normalizeSkillOverrides,
  keepListVersion: normalizeKeepListVersion,
  customActions: normalizeCustomActions,
};

// Validate the own, known fields of a stored/imported object. Strict mode rejects a malformed field;
// lenient mode drops it so an old or damaged localStorage entry cannot crash the app. Unknown keys are
// never merged into state.
export function normalizeState(raw, { base = EMPTY_STATE, strict = false } = {}) {
  if (!isRecord(raw)) {
    return { ok: false, recognized: false, error: 'Expected a state object.', state: base, values: {} };
  }
  const dropped = new Set(hasOwn(raw, 'presetKey') ? [...PRESET_SEEDED, ...RETIRED] : RETIRED);
  const values = {};
  let recognized = false;

  for (const key of Object.keys(EMPTY_STATE)) {
    if (dropped.has(key) || !hasOwn(raw, key)) continue;
    recognized = true;
    const result = NORMALIZERS[key](raw[key], strict);
    if (!result.ok) {
      return { ok: false, recognized, error: result.error, state: base, values: {} };
    }
    if (!result.skip) values[key] = result.value;
  }

  return { ok: true, recognized, values, state: { ...base, ...values } };
}
