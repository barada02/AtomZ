/** Direct use of Chrome's Prompt API, without Firebase. Measures what the local model can do. */
import { addRun, describeError } from './log';
import { SYSTEM, longInput } from './samples';
import { AVAILABILITY_TIMEOUT_MS, withTimeout } from './timeout';

interface Session {
  promptStreaming(input: unknown, options?: object): ReadableStream<string>;
  measureContextUsage?(input: unknown): Promise<number>;
  contextWindow?: number;
  contextUsage?: number;
  destroy(): void;
}

interface LanguageModelApi {
  availability(options?: object): Promise<string>;
  create(options?: object): Promise<Session>;
}

const api = () => (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;

const availability = (provider: LanguageModelApi, options: object) =>
  withTimeout(provider.availability(options), AVAILABILITY_TIMEOUT_MS, 'availability()');

export const TEXT_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export const IMAGE_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export async function deviceReport(): Promise<string> {
  const lines = [`User agent: ${navigator.userAgent}`, `LanguageModel API: ${api() ? 'present' : 'MISSING'}`];
  for (const [label, options] of [['text', TEXT_OPTIONS], ['text + image', IMAGE_OPTIONS]] as const) {
    try {
      lines.push(`availability (${label}): ${api() ? await availability(api()!, options) : 'n/a'}`);
    } catch (e) {
      lines.push(`availability (${label}): ${describeError(e)}`);
    }
  }
  return lines.join('\n');
}

/** Must be called from a click: Chrome needs user activation to start the download. */
export async function downloadModel(onProgress: (fraction: number) => void): Promise<void> {
  const provider = api();
  if (!provider) throw new Error('LanguageModel API is missing in this browser.');
  const session = await provider.create({
    ...IMAGE_OPTIONS,
    monitor(m: EventTarget) {
      m.addEventListener('downloadprogress', (e) => onProgress((e as ProgressEvent).loaded));
    },
  });
  session.destroy();
}

export interface LocalRequest {
  experiment: string;
  input: unknown;
  inputChars: number;
  options?: object;
  constraint?: object;
  validate?: (text: string) => boolean;
  onText: (text: string) => void;
}

export async function runLocal(req: LocalRequest): Promise<{ text: string; ok: boolean }> {
  const base = { experiment: req.experiment, path: 'chrome-direct' as const, inputChars: req.inputChars };
  let session: Session | undefined;
  try {
    const provider = api();
    if (!provider) throw new Error('LanguageModel API is missing in this browser.');
    const state = await availability(provider, req.options ?? TEXT_OPTIONS);
    if (state !== 'available') throw new Error(`Model is "${state}". Download it first.`);

    const created = performance.now();
    session = await provider.create({
      ...(req.options ?? TEXT_OPTIONS),
      initialPrompts: [{ role: 'system', content: SYSTEM }],
    });
    const createMs = Math.round(performance.now() - created);
    const tokens = await session.measureContextUsage?.(req.input).catch(() => undefined);

    const start = performance.now();
    let ttftMs: number | undefined;
    let text = '';
    const stream = session.promptStreaming(req.input, req.constraint ? { responseConstraint: req.constraint } : undefined);
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      ttftMs ??= Math.round(performance.now() - start);
      text += value;
      req.onText(text);
    }
    addRun({
      ...base,
      source: 'on_device',
      ttftMs,
      totalMs: Math.round(performance.now() - start),
      outputChars: text.length,
      jsonValid: req.validate?.(text),
      note: `session create ${createMs} ms; input tokens ${tokens ?? '?'} of ${session.contextWindow ?? '?'}`,
    });
    return { text, ok: true };
  } catch (e) {
    const error = describeError(e);
    addRun({ ...base, error });
    req.onText(error);
    return { text: error, ok: false };
  } finally {
    session?.destroy();
  }
}

/** Grows the input until the model fails or loses the code placed at the start. */
export async function inputLadder(onText: (text: string) => void): Promise<void> {
  const report: string[] = [];
  for (const words of [500, 1000, 2000, 3000, 4000, 6000, 8000]) {
    const { text, code } = longInput(words);
    const result = await runLocal({
      experiment: `ladder-${words}w`,
      input: text,
      inputChars: text.length,
      validate: undefined,
      onText: () => onText([...report, `${words} words: running...`].join('\n')),
    });
    const recalled = result.ok && result.text.includes(code);
    report.push(`${words} words: ${!result.ok ? result.text : recalled ? 'recalled the code' : 'answered, but LOST the code'}`);
    onText(report.join('\n'));
    if (!result.ok) break;
  }
}
