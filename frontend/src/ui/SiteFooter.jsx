import { Heart } from 'lucide-react';
import stripePaymentLink, { DEFAULT_STRIPE_PAYMENT_LINK } from './stripePaymentLink.js';

export default function SiteFooter({
  donateUrl = import.meta.env.VITE_STRIPE_DONATE_URL || DEFAULT_STRIPE_PAYMENT_LINK,
}) {
  const paymentLink = stripePaymentLink(donateUrl);

  return (
    <footer className="mt-auto border-t border-slate-800/80 bg-[#0e141f] px-4 py-4">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-xs text-slate-400 sm:flex-row">
        <p>© {new Date().getFullYear()} Unfortunate Studios LLC. All rights reserved.</p>
        {paymentLink ? (
          <a
            href={paymentLink}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Donate to support Idle Atlas (opens Stripe in a new tab)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 transition hover:bg-amber-500/25"
          >
            <Heart size={13} aria-hidden="true" />
            Donate
          </a>
        ) : (
          <button
            type="button"
            disabled
            title="Donations will be available soon"
            className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 font-semibold text-slate-500"
          >
            <Heart size={13} aria-hidden="true" />
            Donate
          </button>
        )}
      </div>
    </footer>
  );
}
