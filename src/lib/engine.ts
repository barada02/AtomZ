/**
 * Runs a task through Firebase AI Logic hybrid inference, with the router choosing where.
 *
 * - Local runs use InferenceMode.ONLY_ON_DEVICE behind the guard (Firebase 13.4.0 can send
 *   ONLY_ON_DEVICE prompts to the cloud when the browser lacks the API).
 * - Cloud runs use InferenceMode.ONLY_IN_CLOUD.
 * - Model objects are cached per task, so the SDK keeps a Chrome session alive and the
 *   model stays loaded (cold start was 5 to 6.5 s in the lab, warm about 0.5 s).
 */
import { getGenerativeModel, InferenceMode, type GenerativeModel, type Part } from 'firebase/ai';
import { checkStrictlyLocal } from './guard';
import { getClient, CLOUD_MODEL } from './hybrid';
import type { ImageData64 } from './images';
import { afterLocal, decideRoute, estimateTokens, type Limits, type Privacy, type Route } from './router';
import { firebaseSchema, jsonSchema, parseResult, type Fields, type Result } from './schema';
import { AVAILABILITY_TIMEOUT_MS, withTimeout } from './timeout';

export interface Task<F extends Fields> {
  name: string;
  system: string;
  prompt: string;
  fields: F;
  needsReasoning: boolean;
}

export interface RunRequest<F extends Fields> {
  task: Task<F>;
  text?: string;
  images?: ImageData64[];
  privacy: Privacy;
  cloudConsent: boolean;
  /** Skip the router, for side-by-side tests. Local still goes through the guard. */
  force?: 'local' | 'cloud';
  limits?: Limits;
}

export interface RunResult<F extends Fields> {
  status: 'ok' | 'invalid' | 'blocked' | 'error';
  data?: Result<F>;
  raw?: string;
  source?: 'on_device' | 'in_cloud';
  route: Route;
  escalated: boolean;
  ms?: number;
  error?: string;
}

const LANG = [{ type: 'text', languages: ['en'] }];
const deviceOptions = (images: boolean) => ({
  expectedInputs: images ? [...LANG, { type: 'image' }] : LANG,
  expectedOutputs: LANG,
});

const models = new Map<string, GenerativeModel>();

function modelFor<F extends Fields>(task: Task<F>, where: 'local' | 'cloud', images: boolean): GenerativeModel {
  const key = `${task.name}|${where}|${images}`;
  let model = models.get(key);
  if (!model) {
    model = getGenerativeModel(getClient(), {
      mode: where === 'local' ? InferenceMode.ONLY_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: CLOUD_MODEL,
        systemInstruction: task.system,
        generationConfig: { responseMimeType: 'application/json', responseSchema: firebaseSchema(task.fields) },
      },
      onDeviceParams: {
        createOptions: {
          ...deviceOptions(images),
          initialPrompts: [{ role: 'system', content: [{ type: 'text', value: task.system }] }],
        } as never,
        promptOptions: { responseConstraint: jsonSchema(task.fields) },
      },
    });
    models.set(key, model);
  }
  return model;
}

async function deviceReady(images: boolean): Promise<boolean> {
  return (await checkStrictlyLocal(deviceOptions(images))).ok;
}

/** Call from a click. Downloads if needed, then loads the model with a tiny prompt so the next real call is fast. */
export async function warmUp<F extends Fields>(task: Task<F>, images = true): Promise<number> {
  const model = modelFor(task, 'local', images);
  await model.initializeDeviceModel();
  const ready = await deviceReady(images);
  if (!ready) throw new Error('On-device model is not available yet.');
  const start = performance.now();
  await model.generateContent(['Reply with any valid JSON for the schema.']);
  return Math.round(performance.now() - start);
}

async function runOn<F extends Fields>(req: RunRequest<F>, where: 'local' | 'cloud') {
  const images = req.images ?? [];
  if (where === 'local') {
    const check = await checkStrictlyLocal(deviceOptions(images.length > 0));
    if (!check.ok) throw new Error(`Blocked by local-only guard. ${check.reason}`);
  }
  const parts: Part[] = [
    { type: 'text', text: [req.task.prompt, req.text].filter(Boolean).join('\n\n') },
    ...images.map((img): Part => ({ type: 'inlineData', inlineData: { mimeType: img.mimeType, data: img.base64 } })),
  ];
  const start = performance.now();
  const result = await modelFor(req.task, where, images.length > 0).generateContent(parts);
  const raw = result.response.text();
  return {
    raw,
    data: parseResult(req.task.fields, raw),
    source: result.response.inferenceSource as 'on_device' | 'in_cloud',
    ms: Math.round(performance.now() - start),
  };
}

export async function run<F extends Fields>(req: RunRequest<F>): Promise<RunResult<F>> {
  const images = req.images ?? [];
  const ready = await withTimeout(deviceReady(images.length > 0), AVAILABILITY_TIMEOUT_MS + 1000, 'device check').catch(
    () => false,
  );
  const route: Route = req.force
    ? { target: req.force, fallback: 'none', reason: `Forced to ${req.force} for testing.` }
    : decideRoute(
        {
          privacy: req.privacy,
          cloudConsent: req.cloudConsent,
          deviceReady: ready,
          estimatedTokens: estimateTokens(`${req.task.system}${req.task.prompt}${req.text ?? ''}`, images.length),
          imageCount: images.length,
          unsupportedParts: 0,
          needsReasoning: req.task.needsReasoning,
        },
        req.limits,
      );
  if (route.target === 'blocked') return { status: 'blocked', route, escalated: false, error: route.reason };

  try {
    let out = await runOn(req, route.target);
    let escalated = false;
    if (route.target === 'local' && afterLocal(route, Boolean(out.data)) === 'cloud') {
      out = await runOn(req, 'cloud');
      escalated = true;
    }
    return { status: out.data ? 'ok' : 'invalid', ...out, route, escalated };
  } catch (e) {
    return { status: 'error', route, escalated: false, error: (e as Error).message };
  }
}
