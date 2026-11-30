/** Firebase AI Logic hybrid runs. */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema, type AI } from 'firebase/ai';
import { checkStrictlyLocal } from './guard';
import { TEXT_OPTIONS } from './chrome-local';
import { addRun, describeError } from './log';
import { AVAILABILITY_TIMEOUT_MS, withTimeout } from './timeout';
import { SYSTEM, TICKET_JSON_SCHEMA, isValidTicket } from './samples';

const env = import.meta.env;
export const CLOUD_MODEL: string = env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';
export const MODES = Object.values(InferenceMode);
export const isConfigured = Boolean(
  env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID,
);

let ai: AI | undefined;

export function getClient(): AI {
  if (ai) return ai;
  if (!isConfigured) throw new Error('Firebase is not configured. Copy .env.example to .env.local.');
  const app: FirebaseApp = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  // Dev only: prints a debug token to register in the console (App Check > Manage debug tokens).
  if (env.DEV) (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY || 'missing-site-key'),
    isTokenAutoRefreshEnabled: true,
  });
  ai = getAI(app, { backend: new GoogleAIBackend() });
  return ai;
}

function buildModel(mode: InferenceMode, structured: boolean) {
  // In hybrid mode, top-level settings are ignored: configure each side separately.
  return getGenerativeModel(getClient(), {
    mode,
    inCloudParams: {
      model: CLOUD_MODEL,
      systemInstruction: SYSTEM,
      generationConfig: structured
        ? {
            responseMimeType: 'application/json',
            responseSchema: Schema.object({
              properties: {
                category: Schema.enumString({ enum: ['bug', 'question', 'other'] }),
                urgent: Schema.boolean(),
                summary: Schema.string(),
              },
            }),
          }
        : undefined,
    },
    onDeviceParams: {
      createOptions: {
        ...(TEXT_OPTIONS as object),
        initialPrompts: [{ role: 'system', content: [{ type: 'text', value: SYSTEM }] }],
      },
      promptOptions: structured ? { responseConstraint: TICKET_JSON_SCHEMA } : undefined,
    },
  });
}

/** Must be called from a click. */
export async function initDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  await buildModel(InferenceMode.PREFER_ON_DEVICE, false).initializeDeviceModel(onProgress);
}

export async function runHybrid(
  mode: InferenceMode,
  prompt: string,
  structured: boolean,
  onText: (text: string) => void,
): Promise<void> {
  const base = {
    experiment: structured ? 'hybrid-json' : 'hybrid-text',
    path: 'firebase' as const,
    mode,
    inputChars: prompt.length,
  };
  try {
    if (mode === InferenceMode.ONLY_ON_DEVICE) {
      const check = await checkStrictlyLocal(TEXT_OPTIONS);
      if (!check.ok) throw new Error(`Blocked by local-only guard. ${check.reason}`);
    }
    const provider = (globalThis as { LanguageModel?: { availability(o: object): Promise<string> } }).LanguageModel;
    if (provider && mode !== InferenceMode.ONLY_IN_CLOUD) {
      // The SDK awaits availability() with no time limit; fail visibly instead of hanging.
      await withTimeout(provider.availability(TEXT_OPTIONS), AVAILABILITY_TIMEOUT_MS, 'availability()');
    }
    const model = buildModel(mode, structured);
    const start = performance.now();
    const { stream, response } = await model.generateContentStream(prompt);
    let ttftMs: number | undefined;
    let text = '';
    for await (const chunk of stream) {
      ttftMs ??= Math.round(performance.now() - start);
      text += chunk.text();
      onText(text);
    }
    const source = (await response).inferenceSource;
    addRun({
      ...base,
      source,
      ttftMs,
      totalMs: Math.round(performance.now() - start),
      outputChars: text.length,
      jsonValid: structured ? isValidTicket(text) : undefined,
      note: source === 'in_cloud' ? CLOUD_MODEL : undefined,
    });
    onText(`${text}\n\n— answered ${source}`);
  } catch (e) {
    const error = describeError(e);
    addRun({ ...base, error });
    onText(error);
  }
}
