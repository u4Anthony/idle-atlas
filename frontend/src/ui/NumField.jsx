import { useId } from 'react';

function NumField({ label, value, onChange, step = 1 }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] text-slate-400 mb-1">{label}</label>
      <input
        id={id}
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-amber-500"
      />
    </div>
  );
}

export default NumField;
