import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SiteFooter from '../ui/SiteFooter.jsx';
import stripePaymentLink from '../ui/stripePaymentLink.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('SiteFooter', () => {
  it('shows the LLC copyright and a Stripe donation link', () => {
    render(<SiteFooter donateUrl="https://buy.stripe.com/test_123" />);

    expect(screen.getByText(/Unfortunate Studios LLC\. All rights reserved\./)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Donate to support Idle Atlas/ });
    expect(link).toHaveAttribute('href', 'https://buy.stripe.com/test_123');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('uses the project Stripe link by default and opens it in a new tab', () => {
    vi.stubEnv('VITE_STRIPE_DONATE_URL', '');
    render(<SiteFooter />);

    const link = screen.getByRole('link', { name: /Donate to support Idle Atlas/ });
    expect(link).toHaveAttribute('href', 'https://buy.stripe.com/14A00i5cH1Eoa5DgBadjO00');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('disables donations for a non-Stripe link', () => {
    render(<SiteFooter donateUrl="https://example.com/not-stripe" />);

    expect(screen.queryByRole('link', { name: /Donate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Donate' })).toBeDisabled();
  });

  it('accepts only Stripe payment links', () => {
    expect(stripePaymentLink('https://buy.stripe.com/test_123')).toBe('https://buy.stripe.com/test_123');
    expect(stripePaymentLink(' https://donate.stripe.com/test_123 ')).toBe('https://donate.stripe.com/test_123');
    expect(stripePaymentLink('https://example.com/test_123')).toBe('');
    expect(stripePaymentLink('javascript:alert(1)')).toBe('');
    expect(stripePaymentLink('')).toBe('');
  });
});
