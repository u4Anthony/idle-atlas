import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import CustomActionManager from '../ui/CustomActionManager.jsx';

const skills = [{ id: 'Smithing' }, { id: 'Crafting' }];
const items = {
  copper_ore: { id: 'copper_ore', name: 'Copper Ore' },
  iron_bar: { id: 'iron_bar', name: 'Iron Bar' },
};

const existingAction = {
  id: 'custom_1',
  name: 'Test action',
  skill: 'Smithing',
  level: 10,
  xp: 25,
  interval: 2.5,
  directGp: 5,
  inputs: [{ item: 'copper_ore', qty: 2 }],
  outputs: [{ item: 'iron_bar', qty: 1 }],
};

function Harness({ initialActions = [] }) {
  const [state, setState] = useState({ customActions: initialActions });
  return (
    <CustomActionManager
      customActions={state.customActions}
      setState={setState}
      skills={skills}
      items={items}
      showToast={vi.fn()}
    />
  );
}

const replace = async (user, element, value) => {
  await user.tripleClick(element);
  await user.keyboard(value);
};

describe('CustomActionManager', () => {
  it('adds an action with its inputs and outputs', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('Custom action name'), 'Special bar');
    await user.selectOptions(screen.getByLabelText('Custom action skill'), 'Crafting');
    await replace(user, screen.getByLabelText('Custom action level'), '40');
    await replace(user, screen.getByLabelText('Custom action XP'), '30');
    await replace(user, screen.getByLabelText('Custom action interval'), '4');
    await replace(user, screen.getByLabelText('Custom action direct GP'), '7');

    await user.click(screen.getByRole('button', { name: 'Add input' }));
    await user.selectOptions(screen.getByLabelText('Input item 1'), 'copper_ore');
    await replace(user, screen.getByLabelText('Input quantity 1'), '2');

    await user.click(screen.getByRole('button', { name: 'Add output' }));
    await user.selectOptions(screen.getByLabelText('Output item 1'), 'iron_bar');
    await replace(user, screen.getByLabelText('Output quantity 1'), '1');

    await user.click(screen.getByRole('button', { name: 'Add custom action' }));

    expect(screen.getByText('Custom Actions (1)')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Special bar')).toBeInTheDocument();
    expect(screen.getByLabelText('Special bar input item 1')).toHaveValue('copper_ore');
    expect(screen.getByLabelText('Special bar output item 1')).toHaveValue('iron_bar');
  });

  it('edits an existing action and its item rows', async () => {
    const user = userEvent.setup();
    render(<Harness initialActions={[existingAction]} />);

    const name = screen.getByLabelText('Name for custom action Test action');
    await user.clear(name);
    await user.type(name, 'Renamed action');

    expect(screen.getByDisplayValue('Renamed action')).toBeInTheDocument();
    expect(screen.getByLabelText('Renamed action input item 1')).toHaveValue('copper_ore');
    expect(screen.getByLabelText('Renamed action output item 1')).toHaveValue('iron_bar');

    await user.selectOptions(screen.getByLabelText('Renamed action input item 1'), 'iron_bar');
    expect(screen.getByLabelText('Renamed action input item 1')).toHaveValue('iron_bar');
  });

  it('deletes an action', async () => {
    const user = userEvent.setup();
    render(<Harness initialActions={[existingAction]} />);

    await user.click(screen.getByRole('button', { name: 'Delete custom action Test action' }));

    expect(screen.getByText('Custom Actions (0)')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Test action')).not.toBeInTheDocument();
  });
});
