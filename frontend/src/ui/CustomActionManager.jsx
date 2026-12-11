import { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import HelpTooltip from './HelpTooltip.jsx';

const blankRecipe = (skill) => ({
  name: '',
  skill,
  level: 1,
  xp: 25,
  interval: 2.5,
  directGp: 50,
  inputs: [],
  outputs: [],
});

const cleanEntries = (entries) => (entries || [])
  .filter((entry) => entry.item && Number.isFinite(Number(entry.qty)) && Number(entry.qty) >= 0)
  .map((entry) => ({ item: entry.item, qty: Number(entry.qty) }));

const inputClass = 'mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0f17] px-2.5 py-2 text-xs text-white';
const labelClass = 'text-[11px] font-semibold text-slate-400';
const actionInputClass = 'mt-1 w-full rounded border border-slate-700 bg-[#0b0f17] px-2 py-1.5 text-xs text-white';

function ItemQuantityRows({ label, entries, items, onChange }) {
  const options = useMemo(() => Object.values(items || {})
    .filter((item) => item?.id)
    .map((item) => ({ id: item.id, name: item.name || item.id }))
    .sort((a, b) => a.name.localeCompare(b.name)), [items]);

  const updateEntry = (index, patch) => {
    onChange(entries.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  };
  const removeEntry = (index) => {
    onChange(entries.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-1.5">
      {entries.map((entry, index) => (
        <div key={`${label}-${index}`} className="flex items-center gap-1.5">
          <select
            aria-label={`${label} item ${index + 1}`}
            value={entry.item}
            onChange={(event) => updateEntry(index, { item: event.target.value })}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0b0f17] px-2 py-1 text-xs text-white"
          >
            <option value="">Select item</option>
            {entry.item && !items[entry.item] && <option value={entry.item}>{entry.item}</option>}
            {options.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            step={0.1}
            aria-label={`${label} quantity ${index + 1}`}
            value={entry.qty}
            onChange={(event) => updateEntry(index, { qty: Number(event.target.value) || 0 })}
            className="w-20 rounded-lg border border-slate-700 bg-[#0b0f17] px-2 py-1 text-right text-xs text-white"
          />
          <button
            type="button"
            aria-label={`Remove ${label} ${index + 1}`}
            onClick={() => removeEntry(index)}
            className="rounded border border-slate-700 p-1 text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...entries, { item: '', qty: 1 }])}
        className="flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-amber-500/40 hover:text-amber-200"
      >
        <Plus size={11} aria-hidden="true" /> Add {label.toLowerCase()}
      </button>
    </div>
  );
}

function CustomActionManager({ customActions, setState, skills = [], items = {}, showToast }) {
  const [newRecipe, setNewRecipe] = useState(() => blankRecipe(skills[0]?.id || 'Smithing'));
  const actions = Array.isArray(customActions) ? customActions : [];
  const customSkill = skills.some((skill) => skill.id === newRecipe.skill)
    ? newRecipe.skill
    : skills[0]?.id || newRecipe.skill;

  const updateNew = (field, value) => setNewRecipe((prev) => ({ ...prev, [field]: value }));
  const addCustomAction = (event) => {
    event.preventDefault();
    if (!newRecipe.name.trim()) return;
    const action = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      skill: customSkill,
      name: newRecipe.name.trim(),
      level: Math.max(1, Number(newRecipe.level) || 1),
      xp: Math.max(0, Number(newRecipe.xp) || 0),
      interval: Math.max(0.1, Number(newRecipe.interval) || 0.1),
      directGp: Number(newRecipe.directGp) || 0,
      inputs: cleanEntries(newRecipe.inputs),
      outputs: cleanEntries(newRecipe.outputs),
    };
    setState((prev) => ({
      ...prev,
      customActions: [...(prev.customActions || []), action],
    }));
    setNewRecipe((prev) => ({ ...prev, name: '', inputs: [], outputs: [] }));
    showToast(`Added custom action: ${action.name}`);
  };

  const updateAction = (id, patch) => {
    setState((prev) => ({
      ...prev,
      customActions: (prev.customActions || []).map((action) => (
        action.id === id ? { ...action, ...patch } : action
      )),
    }));
  };
  const deleteAction = (id) => {
    setState((prev) => ({
      ...prev,
      customActions: (prev.customActions || []).filter((action) => action.id !== id),
    }));
  };

  return (
    <div className="space-y-4">
      <form onSubmit={addCustomAction} className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-white">Add Custom Action / Early Access Hotfix Override</h3>
            <HelpTooltip label="What are custom actions?">
              Use these manual recipe cards for actions missing after a game update or for what-if tests.
              Inputs and outputs are per completion; direct GP is coins awarded before selling outputs.
              Custom actions are saved only in Idle Atlas, never written to your save, and do not replace
              an existing action.
            </HelpTooltip>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Describe one completion of the action, then add any items it consumes or produces.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <label className={`${labelClass} col-span-2 md:col-span-1`}>
            Action name
            <input
              type="text"
              placeholder="Action name"
              aria-label="Custom action name"
              value={newRecipe.name}
              onChange={(event) => updateNew('name', event.target.value)}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Skill
            <select
              aria-label="Custom action skill"
              value={customSkill}
              onChange={(event) => updateNew('skill', event.target.value)}
              className={inputClass}
            >
              {skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.id}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Level
            <input
              type="number"
              min={1}
              placeholder="Level"
              aria-label="Custom action level"
              value={newRecipe.level}
              onChange={(event) => updateNew('level', Math.max(1, Number(event.target.value) || 1))}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            XP per action
            <input
              type="number"
              min={0}
              placeholder="XP"
              aria-label="Custom action XP"
              value={newRecipe.xp}
              onChange={(event) => updateNew('xp', Math.max(0, Number(event.target.value) || 0))}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Seconds per action
            <input
              type="number"
              min={0.1}
              step={0.1}
              placeholder="Seconds"
              aria-label="Custom action interval"
              value={newRecipe.interval}
              onChange={(event) => updateNew('interval', Math.max(0.1, Number(event.target.value) || 0.1))}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Direct GP per action
            <input
              type="number"
              placeholder="Direct GP"
              aria-label="Custom action direct GP"
              value={newRecipe.directGp}
              onChange={(event) => updateNew('directGp', Number(event.target.value) || 0)}
              className={inputClass}
            />
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="mb-1 font-semibold text-slate-300">Inputs per action</div>
            <ItemQuantityRows
              label="Input"
              entries={newRecipe.inputs}
              items={items}
              onChange={(entries) => updateNew('inputs', entries)}
            />
          </div>
          <div>
            <div className="mb-1 font-semibold text-slate-300">Outputs per action</div>
            <ItemQuantityRows
              label="Output"
              entries={newRecipe.outputs}
              items={items}
              onChange={(entries) => updateNew('outputs', entries)}
            />
          </div>
        </div>
        <button
          type="submit"
          className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg px-3 py-2 flex items-center justify-center gap-1 text-xs"
        >
          <Plus size={14} aria-hidden="true" /> Add custom action
        </button>
      </form>

      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-white">Custom Actions ({actions.length})</h3>
        {actions.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-[#0b0f17] px-3 py-4 text-center text-xs text-slate-400">
            No custom actions yet. Add one above with its inputs and outputs.
          </p>
        ) : (
          <div className="space-y-3">
            {actions.map((action) => (
              <section
                key={action.id}
                aria-label={`Custom action ${action.name}`}
                className="rounded-xl border border-slate-800 bg-[#0b0f17]/60 p-3"
              >
                <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
                  <div className="grid flex-1 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                    <label className={labelClass}>
                      Name
                      <input
                        type="text"
                        aria-label={`Name for custom action ${action.name}`}
                        value={action.name}
                        onChange={(event) => updateAction(action.id, { name: event.target.value })}
                        className={actionInputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      Skill
                      <select
                        aria-label={`Skill for custom action ${action.name}`}
                        value={action.skill}
                        onChange={(event) => updateAction(action.id, { skill: event.target.value })}
                        className={actionInputClass}
                      >
                        {skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.id}</option>)}
                      </select>
                    </label>
                    <label className={labelClass}>
                      Level
                      <input
                        type="number"
                        min={1}
                        aria-label={`Level for custom action ${action.name}`}
                        value={action.level}
                        onChange={(event) => updateAction(action.id, {
                          level: Math.max(1, Number(event.target.value) || 1),
                        })}
                        className={actionInputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      XP per action
                      <input
                        type="number"
                        min={0}
                        aria-label={`XP for custom action ${action.name}`}
                        value={action.xp}
                        onChange={(event) => updateAction(action.id, {
                          xp: Math.max(0, Number(event.target.value) || 0),
                        })}
                        className={actionInputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      Seconds per action
                      <input
                        type="number"
                        min={0.1}
                        step={0.1}
                        aria-label={`Interval for custom action ${action.name}`}
                        value={action.interval}
                        onChange={(event) => updateAction(action.id, {
                          interval: Math.max(0.1, Number(event.target.value) || 0.1),
                        })}
                        className={actionInputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      Direct GP per action
                      <input
                        type="number"
                        aria-label={`Direct GP for custom action ${action.name}`}
                        value={action.directGp}
                        onChange={(event) => updateAction(action.id, {
                          directGp: Number(event.target.value) || 0,
                        })}
                        className={actionInputClass}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete custom action ${action.name}`}
                    onClick={() => deleteAction(action.id)}
                    className="flex shrink-0 items-center justify-center gap-1 self-start rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-400 hover:border-rose-500/50 hover:text-rose-300 xl:self-auto"
                  >
                    <Trash2 size={13} aria-hidden="true" /> Delete
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-800 pt-3 md:grid-cols-2">
                  <div>
                    <div className="mb-1 text-xs font-semibold text-slate-300">Inputs per action</div>
                    <ItemQuantityRows
                      label={`${action.name} input`}
                      entries={action.inputs || []}
                      items={items}
                      onChange={(entries) => updateAction(action.id, { inputs: entries })}
                    />
                  </div>
                  <div>
                    <div className="mb-1 text-xs font-semibold text-slate-300">Outputs per action</div>
                    <ItemQuantityRows
                      label={`${action.name} output`}
                      entries={action.outputs || []}
                      items={items}
                      onChange={(entries) => updateAction(action.id, { outputs: entries })}
                    />
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default CustomActionManager;
