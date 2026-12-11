import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AfkPlannerWorkspace from '../workspaces/AfkPlanner.jsx';

const options = [
  { id: 'mine', name: 'Emerald Vein', skill: 'Mining', level: 65 },
  { id: 'smelt', name: 'Dawnsteel Bar', skill: 'Smithing', level: 70 },
  { id: 'gone', name: 'Removed Action', skill: 'Mining', level: 1 },
];

const autoSession = {
  actionId: 'mine',
  actionName: 'Emerald Vein',
  skill: 'Mining',
  level: 65,
  interval: 3,
  windowActions: 9600,
  actualActions: 9600,
  actualHours: 8,
  bottleneck: null,
  prepGatherHours: null,
  inputs: [],
  totalXp: 8400,
  startXp: 1200,
  endXp: 9600,
  startLevel: 10,
  endLevel: 28,
  levelsGained: 18,
  totalGp: 2400,
  pet: null,
  petChance: null,
};

const smeltSession = {
  ...autoSession,
  actionId: 'smelt',
  actionName: 'Dawnsteel Bar',
  skill: 'Smithing',
  level: 70,
  interval: 2,
  windowActions: 14400,
  actualActions: 200,
  actualHours: 400 / 3600,
  bottleneck: {
    itemId: 'coal',
    itemName: 'Coal',
    missing: 21300,
    depletionHrs: 400 / 3600,
  },
  inputs: [{
    itemId: 'coal',
    name: 'Coal',
    perAction: 1.5,
    owned: 300,
    neededForWindow: 21600,
    usedInSession: 300,
    remaining: 0,
    depletionHrs: 400 / 3600,
    shortForWindow: true,
  }],
  totalXp: 10000,
  endXp: 11200,
  totalGp: 2000,
};

const comparisonFor = (session) => ({
  actionId: session.actionId,
  actionName: session.actionName,
  skill: session.skill,
  level: session.level,
  interval: session.interval,
  actualHours: session.actualHours,
  actualActions: session.actualActions,
  totalXp: session.totalXp,
  startXp: session.startXp,
  endXp: session.endXp,
  startLevel: session.startLevel,
  endLevel: session.endLevel,
  levelsGained: session.levelsGained,
  totalGp: session.totalGp,
  bottleneck: session.bottleneck,
});

const resultFor = (session) => ({
  ok: true,
  hours: 8,
  auto: session.actionId === 'mine',
  options,
  comparisons: [comparisonFor(autoSession), comparisonFor(smeltSession)],
  session,
});

function liveSync(fetchAfk) {
  return { fetchAfk, selectedSaveId: 'save_1', lastSyncedAt: 1 };
}

describe('AfkPlannerWorkspace', () => {
  it('shows session details, input depletion, and comparison actions', async () => {
    const user = userEvent.setup();
    const fetchAfk = vi.fn(({ action }) => Promise.resolve(resultFor(action === 'smelt' ? smeltSession : autoSession)));
    render(<AfkPlannerWorkspace liveSync={liveSync(fetchAfk)} />);

    expect(await screen.findByText('Expected XP')).toBeInTheDocument();
    expect(screen.getByText('Actual AFK Time')).toBeInTheDocument();
    expect(screen.getByText(/end XP/)).toHaveTextContent('9.6k end XP');
    expect(screen.getByText('Input depletion')).toBeInTheDocument();
    expect(screen.getByText('This action consumes no bank inputs.')).toBeInTheDocument();
    expect(screen.getByText('Compare actions')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View Dawnsteel Bar AFK session' }));

    expect(await screen.findByText('Coal')).toBeInTheDocument();
    expect(screen.getByText('Needed for 8h')).toBeInTheDocument();
    expect(screen.getByText('Used in session')).toBeInTheDocument();
    expect(screen.getByText('Left after')).toBeInTheDocument();
    expect(screen.getByText('Runs out at 6m 40s')).toBeInTheDocument();
    expect(screen.getByLabelText('Activity')).toHaveValue('smelt');
    expect(fetchAfk).toHaveBeenCalledWith({ hours: 8, action: 'smelt' });
  });

  it('returns to Auto when the selected action disappears', async () => {
    const user = userEvent.setup();
    const fetchAfk = vi.fn(({ action }) => {
      if (action === 'gone') {
        const error = new Error('Not an unlocked action in this save: gone');
        error.code = 'unknown_action';
        return Promise.reject(error);
      }
      return Promise.resolve(resultFor(autoSession));
    });
    render(<AfkPlannerWorkspace liveSync={liveSync(fetchAfk)} />);

    expect(await screen.findByText('Expected XP')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Activity'), 'gone');

    expect(await screen.findByText('That action is no longer available in this save. Switched to Auto.'))
      .toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Activity')).toHaveValue('auto'));
    expect(fetchAfk).toHaveBeenCalledWith({ hours: 8, action: 'auto' });
  });
});
