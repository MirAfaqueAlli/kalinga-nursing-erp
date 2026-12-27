/**
 * Runtime SMS provider readiness flag. Kept free of full server env validation so
 * unit tests and edge/UI helpers can inspect SMS queue readiness safely.
 */
export function isSmsProviderConfigured(): boolean {
  // TODO: Return true when a live SmsProvider adapter (MSG91 / Twilio / NIC) is active.
  return false;
}
