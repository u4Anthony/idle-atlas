export default function stripePaymentLink(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\/(?:buy|donate)\.stripe\.com\/\S+$/.test(url) ? url : '';
}
