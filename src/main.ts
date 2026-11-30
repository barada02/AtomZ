import type { InferenceMode } from 'firebase/ai';
import { IMAGE_OPTIONS, deviceReport, downloadModel, inputLadder, runLocal } from './lib/chrome-local';
import { CLOUD_MODEL, MODES, initDeviceModel, isConfigured, runHybrid } from './lib/hybrid';
import { clearRuns, describeError, loadRuns, type Run } from './lib/log';
import { TICKET_JSON_SCHEMA, TICKET_PROMPT, isValidTicket } from './lib/samples';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string) => (text: string) => { $(id).textContent = text; };
const percent = (fraction: number) => show('progress')(`Download: ${Math.round(fraction * 100)}%`);

const modeSelect = $<HTMLSelectElement>('mode');
for (const mode of MODES) modeSelect.add(new Option(mode, mode));
show('config-state')(
  isConfigured ? `Firebase configured. Cloud model: ${CLOUD_MODEL}` : 'Firebase not configured yet. See .env.example.',
);

// Structured mode classifies whatever is in the box; fill it with a sample message to start.
const hybridPrompt = $<HTMLTextAreaElement>('hybrid-prompt');
const freeTextPrompt = hybridPrompt.value;
$<HTMLInputElement>('structured').addEventListener('change', (event) => {
  hybridPrompt.value = (event.target as HTMLInputElement).checked ? TICKET_PROMPT : freeTextPrompt;
});

const refresh = async () => show('report')(await deviceReport());

const actions: Record<string, () => Promise<unknown> | unknown> = {
  refresh,
  download: async () => {
    try {
      await downloadModel(percent);
      show('progress')('Model ready.');
    } catch (e) {
      show('progress')(describeError(e));
    }
    await refresh();
  },
  'local-text': () => {
    const prompt = $<HTMLTextAreaElement>('local-prompt').value;
    return runLocal({ experiment: 'local-text', input: prompt, inputChars: prompt.length, onText: show('local-out') });
  },
  'local-json': () =>
    runLocal({
      experiment: 'local-json',
      input: TICKET_PROMPT,
      inputChars: TICKET_PROMPT.length,
      constraint: TICKET_JSON_SCHEMA,
      validate: isValidTicket,
      onText: show('local-out'),
    }),
  'local-ladder': () => inputLadder(show('local-out')),
  'local-image': () => {
    const file = $<HTMLInputElement>('image').files?.[0];
    if (!file) return show('local-out')('Choose a PNG or JPEG first.');
    const prompt = $<HTMLTextAreaElement>('local-prompt').value;
    return runLocal({
      experiment: `local-image:${file.name}`,
      input: [{ role: 'user', content: [{ type: 'text', value: prompt }, { type: 'image', value: file }] }],
      inputChars: prompt.length,
      options: IMAGE_OPTIONS,
      onText: show('local-out'),
    });
  },
  'hybrid-init': async () => {
    try {
      await initDeviceModel(percent);
      show('hybrid-out')('initializeDeviceModel() returned. Run the device check to confirm the state.');
    } catch (e) {
      show('hybrid-out')(describeError(e));
    }
  },
  'hybrid-run': () => {
    const structured = $<HTMLInputElement>('structured').checked;
    const prompt = $<HTMLTextAreaElement>('hybrid-prompt').value;
    show('hybrid-out')('Running...');
    return runHybrid(modeSelect.value as InferenceMode, prompt, structured, show('hybrid-out'));
  },
  export: () => navigator.clipboard.writeText(JSON.stringify(loadRuns(), null, 2)),
  clear: clearRuns,
};

document.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  button.disabled = true;
  try {
    await actions[button.dataset.action!]?.();
  } finally {
    button.disabled = false;
  }
});

const COLUMNS: (keyof Run)[] = [
  'time', 'experiment', 'path', 'mode', 'source', 'ttftMs', 'totalMs',
  'inputChars', 'outputChars', 'jsonValid', 'error', 'note',
];

function renderRuns() {
  const table = $<HTMLTableElement>('runs');
  table.replaceChildren();
  const head = table.insertRow();
  for (const column of COLUMNS) head.append(Object.assign(document.createElement('th'), { textContent: column }));
  for (const run of loadRuns().reverse()) {
    const row = table.insertRow();
    for (const column of COLUMNS) {
      row.insertCell().textContent = column === 'time' ? run.time.slice(11, 19) : String(run[column] ?? '');
    }
  }
}

window.addEventListener('runs-changed', renderRuns);
renderRuns();
void refresh();
