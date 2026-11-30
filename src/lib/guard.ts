import { AVAILABILITY_TIMEOUT_MS, withTimeout } from './timeout';

/**
 * Guard for prompts that must never leave the device.
 *
 * firebase 13.4.0: if the browser has no `LanguageModel` global, the SDK creates
 * no on-device adapter and sends the request to the cloud in EVERY mode,
 * including ONLY_ON_DEVICE. See scripts/verify-routing.mjs.
 * So never rely on the mode alone: call this first and stop if it is not ok.
 */
export type LocalCheck = { ok: true } | { ok: false; reason: string };

interface AvailabilityProvider {
  availability(options?: object): Promise<string>;
}

export async function checkStrictlyLocal(options?: object): Promise<LocalCheck> {
  const provider = (globalThis as { LanguageModel?: AvailabilityProvider }).LanguageModel;
  if (!provider) {
    return { ok: false, reason: 'This browser has no on-device LanguageModel API.' };
  }
  try {
    const state = await withTimeout(provider.availability(options), AVAILABILITY_TIMEOUT_MS, 'availability()');
    return state === 'available'
      ? { ok: true }
      : { ok: false, reason: `On-device model is "${state}", not "available".` };
  } catch (e) {
    return { ok: false, reason: `Availability check failed: ${(e as Error).message}` };
  }
}
