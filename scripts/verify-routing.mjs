/**
 * Checks where each inference mode sends a prompt in the installed Firebase
 * browser build. fetch is replaced, so nothing leaves the machine.
 * Run: npm run verify:routing
 */
import { readFileSync } from 'node:fs';

const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), body: String(init?.body) });
  throw new Error('blocked by verify-routing');
};

const { initializeApp } = await import('firebase/app');
// Import the browser file directly: Node would otherwise load the server build,
// which has no on-device adapter and would make this check meaningless.
const { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } = await import(
  new URL('../node_modules/@firebase/ai/dist/esm/index.esm.js', import.meta.url).href
);

const version = JSON.parse(readFileSync(new URL('../node_modules/firebase/package.json', import.meta.url))).version;
const ai = getAI(initializeApp({ apiKey: 'fake', projectId: 'fake', appId: 'fake' }), {
  backend: new GoogleAIBackend(),
});
if (typeof ai.chromeAdapterFactory !== 'function') throw new Error('Wrong build loaded: no chromeAdapterFactory.');

async function probe(label) {
  console.log(`\n== ${label}`);
  const sent = {};
  for (const mode of Object.values(InferenceMode)) {
    calls.length = 0;
    let code = 'ok';
    try {
      await getGenerativeModel(ai, { mode }).generateContent('PRIVATE-MARKER');
    } catch (e) {
      code = e.code ?? e.name;
    }
    sent[mode] = calls.some((c) => c.body.includes('PRIVATE-MARKER'));
    console.log(`${mode.padEnd(18)} prompt sent to cloud: ${String(sent[mode]).padEnd(6)} (${code})`);
  }
  return sent;
}

console.log(`firebase ${version}`);
const noApi = await probe('Browser without the LanguageModel API');
globalThis.LanguageModel = {
  availability: async () => 'unavailable',
  create: async () => { throw new Error('no model'); },
};
const control = await probe('Control: API present, model "unavailable"');

if (control.only_on_device) {
  console.error('\nFAIL: control leaked. ONLY_ON_DEVICE sent the prompt even with the API present.');
  process.exit(1);
}
console.log(
  noApi.only_on_device
    ? '\nWARNING: ONLY_ON_DEVICE sends the prompt to the cloud when the API is missing.\nKeep src/lib/guard.ts in front of every local-only call.'
    : '\nOK: ONLY_ON_DEVICE no longer sends the prompt when the API is missing.',
);
process.exit(0);
