import KpiCard from './KpiCard.jsx';
import { fmtNum } from '../format';

// The engine's chance of the skill's pet (`pet`: id, name, owned, scaleFactor; `chance`: percent). When the save
// already has the pet, the card says so instead of a chance.
function PetKpi({ pet, chance, decimals = 1 }) {
  if (!pet) {
    return <KpiCard label="Pet Drop Chance" value="—" sub="No pet for this skill" accent="text-purple-400" />;
  }
  if (pet.owned) {
    return <KpiCard label="Pet Drop Chance" value="Owned" sub={`${pet.name} is already in your save`} accent="text-purple-400" />;
  }
  return (
    <KpiCard
      label="Pet Drop Chance"
      value={`${(chance || 0).toFixed(decimals)}%`}
      sub={`${pet.name} · 1 / ${fmtNum(pet.scaleFactor, 2)} XP`}
      accent="text-purple-400"
    />
  );
}

export default PetKpi;
