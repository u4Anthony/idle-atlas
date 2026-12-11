import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import GoldOptimizerWorkspace from '../workspaces/GoldOptimizer.jsx';

const state = {
  gp: 1000,
  skills: { Mining: { level: 99 } },
  bank: { copper_ore: 10 },
  keepList: { copper_ore: true },
  keepReasons: { copper_ore: 'Keep for later' },
};

const items = {
  copper_ore: {
    id: 'copper_ore',
    name: 'Copper Ore',
    rawId: 'MelvorBase:CopperOre',
    sell: 5,
  },
};

const action = {
  id: 'test_loop',
  name: 'Test Loop',
  skill: 'Mining',
  level: 1,
  rates: {
    interval: 3,
    netGpHr: 5000,
    grossGpPerAction: 10,
    netGpPerAction: 10,
    selfSufficientXpHr: 1200,
    inputsPerAction: {},
  },
  goldRates: {
    activeGpHr: 5000,
    sustainedGpHr: 4000,
    activeCycleSec: 10,
  },
};

function renderGold() {
  return render(
    <GoldOptimizerWorkspace
      state={state}
      allActions={[action]}
      items={items}
      fetchGoldPlan={undefined}
      saveSkills={state.skills}
    />,
  );
}

describe('GoldOptimizerWorkspace', () => {
  it('renders sustainable loops and the target controls', () => {
    renderGold();

    expect(screen.getByRole('heading', { name: 'Gold-Making Optimizer' })).toBeInTheDocument();
    expect(screen.getByLabelText('Target GP:')).toHaveValue(500000);
    expect(screen.getAllByText('Test Loop')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Resources & path' })).toBeInTheDocument();
  });

  it('renders bank liquidation with protected items', async () => {
    const user = userEvent.setup();
    renderGold();

    await user.click(screen.getByRole('button', { name: 'Bank Liquidation' }));

    expect(screen.getByText('Copper Ore')).toBeInTheDocument();
    expect(screen.getByText('Keep (Protected)')).toBeInTheDocument();
    expect(screen.getByText('Keep reason: Keep for later')).toBeInTheDocument();
  });
});
