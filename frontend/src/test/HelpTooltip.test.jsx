import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import HelpTooltip from '../ui/HelpTooltip.jsx';

describe('HelpTooltip', () => {
  it('opens on click and exposes the tooltip to assistive technology', async () => {
    const user = userEvent.setup();
    render(<HelpTooltip label="More information">Helpful explanation</HelpTooltip>);
    const button = screen.getByRole('button', { name: 'More information' });

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await user.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Helpful explanation');
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);

    await user.click(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens from the keyboard and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<HelpTooltip label="More information">Helpful explanation</HelpTooltip>);

    await user.tab();
    expect(screen.getByRole('button', { name: 'More information' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes when the user clicks outside', async () => {
    const user = userEvent.setup();
    render(
      <>
        <HelpTooltip label="More information">Helpful explanation</HelpTooltip>
        <button type="button">Elsewhere</button>
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'More information' }));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
