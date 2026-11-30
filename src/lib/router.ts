/**
 * Decides where a request runs. Pure logic, no browser or Firebase calls, so it can be unit tested.
 * Default limits come from docs/findings.md and can be overridden (later: Remote Config).
 */
export type Privacy = 'local-only' | 'cloud-ok';
export type Target = 'local' | 'cloud' | 'blocked';

export interface RouteInput {
  privacy: Privacy;
  /** The user agreed to send this request to the cloud. */
  cloudConsent: boolean;
  /** On-device model reported "available". */
  deviceReady: boolean;
  estimatedTokens: number;
  imageCount: number;
  /** Inputs the on-device model can't take: PDF, audio, video, non-JPEG/PNG images. */
  unsupportedParts: number;
  /** Open-ended reasoning, which the local model handled poorly in the lab. */
  needsReasoning: boolean;
}

export interface Limits {
  maxLocalTokens: number;
  maxLocalImages: number;
}

export interface Route {
  target: Target;
  /** What to do if the local result fails validation. */
  fallback: 'cloud' | 'none';
  reason: string;
}

/** Recall failed once at about 4,600 tokens in the lab, so stay well below that. */
export const DEFAULT_LIMITS: Limits = { maxLocalTokens: 3000, maxLocalImages: 1 };

/** Measured about 4.9 characters per token and 250 to 280 tokens per image; this rounds up. */
export function estimateTokens(text: string, imageCount = 0): number {
  return Math.ceil(text.length / 4) + imageCount * 300;
}

export function decideRoute(input: RouteInput, limits: Limits = DEFAULT_LIMITS): Route {
  const cloudAllowed = input.privacy === 'cloud-ok' && input.cloudConsent;
  const localProblem =
    !input.deviceReady ? 'the on-device model is not ready'
    : input.unsupportedParts > 0 ? 'the input includes a type the on-device model cannot read'
    : input.estimatedTokens > limits.maxLocalTokens
      ? `the input is about ${input.estimatedTokens} tokens, above the local limit of ${limits.maxLocalTokens}`
    : input.imageCount > limits.maxLocalImages
      ? `it has ${input.imageCount} images, above the local limit of ${limits.maxLocalImages}`
    : undefined;

  if (!cloudAllowed) {
    const why = input.privacy === 'local-only' ? 'This data must stay on the device' : 'Cloud use was not approved';
    return localProblem
      ? { target: 'blocked', fallback: 'none', reason: `${why}, but ${localProblem}.` }
      : { target: 'local', fallback: 'none', reason: `${why}; it fits the on-device model.` };
  }
  if (localProblem) return { target: 'cloud', fallback: 'none', reason: `Cloud, because ${localProblem}.` };
  if (input.needsReasoning) {
    return { target: 'cloud', fallback: 'none', reason: 'Cloud, because the task needs open-ended reasoning.' };
  }
  return { target: 'local', fallback: 'cloud', reason: 'On device first; the cloud is used if the result fails checks.' };
}

/** After a local run: keep the result, escalate to the cloud, or report failure. */
export function afterLocal(route: Route, resultValid: boolean): 'done' | 'cloud' | 'failed' {
  if (resultValid) return 'done';
  return route.fallback === 'cloud' ? 'cloud' : 'failed';
}
