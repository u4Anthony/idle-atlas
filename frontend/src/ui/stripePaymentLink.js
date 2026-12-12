export const DEFAULT_STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/14A00i5cH1Eoa5DgBadjO00';

export default function stripePaymentLink(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\/(?:buy|donate)\.stripe\.com\/\S+$/.test(url) ? url : '';
}
