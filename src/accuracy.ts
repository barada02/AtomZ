import { run, warmUp, type RunResult } from './lib/engine';
import { isConfigured } from './lib/hybrid';
import { toJpeg } from './lib/images';
import { describeError } from './lib/log';
import { expectedFromName, photoCheck, PHOTO_FIELDS, type Expected } from './lib/tasks/photo-check';

type Where = 'local' | 'cloud';
type Scored = keyof Expected;
const SCORED: Scored[] = ['sharp', 'damageVisible', 'labelReadable'];

interface Photo {
  name: string;
  url: string;
  expected: Expected;
  results: Partial<Record<Where, RunResult<typeof PHOTO_FIELDS>>>;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => ($('status').textContent = text);
let photos: Photo[] = [];

$<HTMLInputElement>('files').addEventListener('change', (event) => {
  for (const p of photos) URL.revokeObjectURL(p.url);
  const files = [...((event.target as HTMLInputElement).files ?? [])];
  photos = files.map((f) => ({ name: f.name, url: URL.createObjectURL(f), expected: expectedFromName(f.name), results: {} }));
  fileMap = new Map(files.map((f) => [f.name, f]));
  const unlabeled = photos.filter((p) => Object.keys(p.expected).length === 0).length;
  $('file-state').textContent = `${photos.length} photos${unlabeled ? `, ${unlabeled} with no expected answers in the name` : ''}.`;
  render();
});
let fileMap = new Map<string, File>();

async function runAll(where: Where[]) {
  if (!isConfigured) return status('Firebase is not configured. See .env.example.');
  if (photos.length === 0) return status('Choose photos first.');
  let done = 0;
  for (const photo of photos) {
    let image;
    try {
      image = await toJpeg(fileMap.get(photo.name)!);
    } catch (e) {
      for (const w of where) photo.results[w] = { status: 'error', route: { target: w, fallback: 'none', reason: '' }, escalated: false, error: `Could not read image: ${describeError(e)}` };
      continue;
    }
    for (const w of where) {
      status(`Running ${w}: ${photo.name} (${++done} of ${photos.length * where.length})`);
      photo.results[w] = await run({ task: photoCheck, images: [image], privacy: 'cloud-ok', cloudConsent: true, force: w });
      render();
    }
  }
  status(`Finished ${done} runs.`);
}

const actions: Record<string, () => Promise<unknown> | unknown> = {
  warm: async () => {
    status('Warming up...');
    try {
      status(`Warm. A test prompt took ${await warmUp(photoCheck)} ms.`);
    } catch (e) {
      status(describeError(e));
    }
  },
  local: () => runAll(['local']),
  cloud: () => runAll(['cloud']),
  both: () => runAll(['local', 'cloud']),
  export: () =>
    navigator.clipboard.writeText(
      JSON.stringify(
        { summary: summarize(), photos: photos.map(({ name, expected, results }) => ({ name, expected, results })) },
        null,
        2,
      ),
    ),
};

document.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));
  try {
    await actions[button.dataset.action!]?.();
  } finally {
    document.querySelectorAll('button').forEach((b) => (b.disabled = false));
  }
});

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function summarize() {
  return (['local', 'cloud'] as Where[]).map((where) => {
    const runs = photos.map((p) => ({ p, r: p.results[where] })).filter((x) => x.r);
    const fields = Object.fromEntries(
      SCORED.map((field) => {
        const compared = runs.filter(({ p, r }) => p.expected[field] !== undefined && r!.data);
        const correct = compared.filter(({ p, r }) => r!.data![field] === p.expected[field]).length;
        return [field, { correct, compared: compared.length }];
      }),
    );
    return {
      where,
      runs: runs.length,
      validJson: runs.filter(({ r }) => r!.status === 'ok').length,
      wrongSource: runs.filter(({ r }) => r!.source && r!.source !== (where === 'local' ? 'on_device' : 'in_cloud')).length,
      medianMs: median(runs.flatMap(({ r }) => (r!.ms ? [r!.ms] : []))),
      fields,
    };
  });
}

function cell(row: HTMLTableRowElement, text: string, color?: string) {
  const td = row.insertCell();
  td.textContent = text;
  if (color) td.style.color = color;
  return td;
}

function header(table: HTMLTableElement, names: string[]) {
  const row = table.insertRow();
  for (const n of names) row.append(Object.assign(document.createElement('th'), { textContent: n }));
}

const pct = (c: number, n: number) => (n ? `${c}/${n} (${Math.round((c / n) * 100)}%)` : '—');

function render() {
  const summary = $<HTMLTableElement>('summary');
  summary.replaceChildren();
  header(summary, ['', 'runs', 'valid JSON', ...SCORED, 'median ms', 'wrong source']);
  for (const s of summarize()) {
    const row = summary.insertRow();
    cell(row, s.where);
    cell(row, String(s.runs));
    cell(row, pct(s.validJson, s.runs));
    for (const f of SCORED) cell(row, pct(s.fields[f].correct, s.fields[f].compared));
    cell(row, s.medianMs === undefined ? '—' : String(s.medianMs));
    cell(row, String(s.wrongSource), s.wrongSource ? 'crimson' : undefined);
  }

  const detail = $<HTMLTableElement>('detail');
  detail.replaceChildren();
  header(detail, ['photo', 'engine', ...SCORED, 'item', 'problem', 'ms', 'source / error']);
  for (const p of photos) {
    for (const where of ['local', 'cloud'] as Where[]) {
      const r = p.results[where];
      const row = detail.insertRow();
      if (where === 'local') {
        const td = row.insertCell();
        td.rowSpan = 2;
        td.append(Object.assign(document.createElement('img'), { src: p.url, width: 96 }), document.createElement('br'), p.name);
      }
      cell(row, where);
      for (const f of SCORED) {
        const got = r?.data?.[f];
        const want = p.expected[f];
        const text = got === undefined ? '' : `${got ? 'yes' : 'no'}${want === undefined ? '' : got === want ? ' ✓' : ' ✗'}`;
        cell(row, text, want === undefined || got === undefined ? undefined : got === want ? 'seagreen' : 'crimson');
      }
      cell(row, r?.data ? (r.data.itemVisible ? 'yes' : 'no') : '');
      cell(row, r?.data?.problem ?? '');
      cell(row, r?.ms ? String(r.ms) : '');
      cell(row, r ? (r.error ?? (r.status === 'invalid' ? `invalid JSON: ${r.raw?.slice(0, 80)}` : r.source ?? '')) : '');
    }
  }
}

render();
