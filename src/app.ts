/**
 * ProofPass: guided photo evidence for any industry.
 *
 * Each photo gets two checks as soon as it is taken, both through Firebase AI Logic:
 *   1. Privacy scan, on device only (behind the guard). Photos with personal details never leave the device.
 *   2. Shot check, on device first; the cloud only if the local answer fails validation and the user allowed it.
 * The finished evidence set goes to the cloud for the reviewer summary (reasoning plus several photos are
 * above the on-device limits), or, if the user declines, a text-only draft is made on device.
 */
import { run, warmUp, type RunResult } from './lib/engine';
import { CLOUD_MODEL, isConfigured } from './lib/hybrid';
import { toJpeg, type ImageData64 } from './lib/images';
import { describeError } from './lib/log';
import type { Fields, Result } from './lib/schema';
import {
  evidenceReview, hasPersonalDetails, privacyScan, reviewBrief, shotCheck, shotPassed, shotRequest,
  type REVIEW_FIELDS, type SHOT_FIELDS, type ShotFinding,
} from './lib/tasks/evidence';
import { TEMPLATES, type Shot, type Template } from './lib/templates';

// ---------- state ----------

type ShotStatus = 'empty' | 'checking' | 'pass' | 'fix' | 'error';
type Where = 'on_device' | 'in_cloud' | 'blocked' | 'error';
type Privacy = 'clear' | 'private' | 'unscanned';

interface ShotState {
  status: ShotStatus;
  url?: string;
  image?: ImageData64;
  step?: string;
  checks?: Result<typeof SHOT_FIELDS>;
  checkRun?: RunResult<Fields>;
  privacy?: Privacy;
  privacyNote?: string;
  error?: string;
  token: number;
}

interface Activity {
  time: Date;
  step: string;
  subject: string;
  where: Where;
  ms?: number;
  reason: string;
  escalated: boolean;
}

const state = {
  screen: 'home' as 'home' | 'capture' | 'review',
  template: undefined as Template | undefined,
  shots: {} as Record<string, ShotState>,
  current: '',
  note: '',
  cloudFallback: true,
  reviewing: false,
  review: undefined as RunResult<typeof REVIEW_FIELDS> | undefined,
  reviewMode: undefined as 'cloud' | 'device' | undefined,
  ai: (isConfigured ? 'idle' : 'unconfigured') as 'idle' | 'warming' | 'ready' | 'unavailable' | 'unconfigured',
  aiDetail: '',
  activity: [] as Activity[],
};

// ---------- helpers ----------

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const secs = (ms?: number) => (ms === undefined ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
/** Short, actionable messages for the errors seen in testing; anything else is shown as is. */
function friendly(error: string) {
  if (/App Check/i.test(error)) return 'The cloud refused the request: App Check token is invalid. In development, register the debug token from the console.';
  if (/Failed to fetch|NetworkError|network/i.test(error)) return 'Could not reach the cloud. Check the connection, or keep working on device.';
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(error)) return 'The cloud model is over its quota right now. Try again in a minute.';
  return error;
}
const shotsOf = () => state.template?.shots ?? [];
const shotState = (id: string) => state.shots[id];

/** One AI call at a time: the on-device model serves one prompt at a time anyway, and order stays clear in the log. */
let chain: Promise<unknown> = Promise.resolve();
function queue<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

function whereOf(r: RunResult<Fields>): Where {
  if (r.status === 'blocked') return 'blocked';
  if (r.source) return r.source;
  return r.status === 'error' ? 'error' : r.route.target === 'cloud' ? 'in_cloud' : 'on_device';
}

function log(step: string, subject: string, r: RunResult<Fields>) {
  state.activity.unshift({
    time: new Date(), step, subject, where: whereOf(r), ms: r.ms, escalated: r.escalated,
    reason: r.escalated ? 'The on-device answer failed validation, so it was retried in the cloud.' : r.error && r.status !== 'blocked' ? friendly(r.error) : r.route.reason,
  });
  renderActivity();
}

const WHERE_LABEL: Record<Where, string> = {
  on_device: '⚡ On device',
  in_cloud: '☁️ Cloud',
  blocked: '🔒 Local only, not run',
  error: '⚠️ Failed',
};

function badge(r: RunResult<Fields> | undefined, extra = '') {
  if (!r) return '';
  const w = whereOf(r);
  const label = r.escalated ? '☁️ Cloud (retry)' : WHERE_LABEL[w];
  const reason = r.escalated ? 'The on-device answer failed validation, so it was retried in the cloud.' : r.route.reason;
  return `<span class="badge badge-${w}" title="${esc(reason)}">${label}${r.ms ? ` · ${secs(r.ms)}` : ''}${extra}</span>`;
}

// ---------- AI flows ----------

function warm() {
  if (state.ai !== 'idle' && state.ai !== 'unavailable') return;
  state.ai = 'warming';
  renderChips();
  void queue(async () => {
    try {
      const ms = await warmUp(shotCheck);
      await warmUp(privacyScan);
      state.ai = 'ready';
      state.aiDetail = `On-device model loaded (test prompt ${secs(ms)}).`;
    } catch (e) {
      state.ai = 'unavailable';
      state.aiDetail = describeError(e);
    }
    renderChips();
  });
}

async function checkPhoto(shot: Shot, blob: Blob) {
  const s = shotState(shot.id);
  const token = ++s.token;
  const stale = () => s.token !== token;
  if (s.url) URL.revokeObjectURL(s.url);
  Object.assign(s, {
    url: URL.createObjectURL(blob), status: 'checking', step: 'Preparing photo…',
    checks: undefined, checkRun: undefined, privacy: undefined, privacyNote: undefined, error: undefined,
  });
  render();
  try {
    s.image = await toJpeg(blob);
  } catch (e) {
    Object.assign(s, { status: 'error', error: `Could not read this image: ${describeError(e)}` });
    return render();
  }
  const image = s.image;

  await queue(async () => {
    if (stale()) return;
    s.step = 'Scanning for personal details, on device…';
    render();
    const p = await run({ task: privacyScan, images: [image], privacy: 'local-only', cloudConsent: false });
    if (stale()) return;
    log('Privacy scan', shot.title, p);
    if (p.status === 'ok' && p.data) {
      s.privacy = hasPersonalDetails(p.data) ? 'private' : 'clear';
      s.privacyNote = p.data.what || (s.privacy === 'private' ? 'personal details' : '');
    } else {
      s.privacy = 'unscanned';
    }

    s.step = 'Checking the photo…';
    render();
    // A photo that may hold personal details is checked on device or not at all.
    const keepLocal = s.privacy !== 'clear' && !(s.privacy === 'unscanned' && state.cloudFallback);
    const c = await run({
      task: shotCheck,
      text: shotRequest(shot),
      images: [image],
      privacy: keepLocal ? 'local-only' : 'cloud-ok',
      cloudConsent: state.cloudFallback,
    });
    if (stale()) return;
    log('Photo check', shot.title, c);
    s.checkRun = c as RunResult<Fields>;
    if (c.status === 'ok' && c.data) {
      s.checks = c.data;
      s.status = shotPassed(c.data) ? 'pass' : 'fix';
    } else {
      s.status = 'error';
      s.error =
        c.status === 'blocked' ? `Not checked: ${c.route.reason}`
        : c.status === 'invalid' ? 'The model answered in an unexpected format. Try again.'
        : friendly(c.error ?? 'Something went wrong.');
    }
    render();
  });
}

function findings(): ShotFinding[] {
  return shotsOf().map((shot) => {
    const s = shotState(shot.id);
    return { shot, checks: s.checks, keptOnDevice: s.privacy === 'private', privacyNote: s.privacyNote };
  });
}

async function review(mode: 'cloud' | 'device') {
  const template = state.template!;
  state.reviewing = true;
  state.review = undefined;
  state.reviewMode = mode;
  render();
  const text = reviewBrief(template, state.note, findings());
  const images = shotsOf().flatMap((shot) => {
    const s = shotState(shot.id);
    return s.image && s.checks && s.privacy !== 'private' ? [s.image] : [];
  });
  const r = await queue(() =>
    mode === 'cloud'
      ? run({ task: evidenceReview, text, images, privacy: 'cloud-ok', cloudConsent: true })
      : run({ task: evidenceReview, text, privacy: 'local-only', cloudConsent: false }),
  );
  log(mode === 'cloud' ? 'Evidence review' : 'Draft review (text only)', template.name, r);
  state.review = r;
  state.reviewing = false;
  render();
}

// ---------- camera ----------

let stream: MediaStream | undefined;

async function openCamera() {
  const dialog = $<HTMLDialogElement>('camera');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
    $<HTMLVideoElement>('camera-video').srcObject = stream;
    dialog.showModal();
  } catch (e) {
    alert(`Camera not available: ${describeError(e)}. Upload a photo instead.`);
  }
}

function closeCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = undefined;
  $<HTMLDialogElement>('camera').close();
}

async function shoot() {
  const video = $<HTMLVideoElement>('camera-video');
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d')!.drawImage(video, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
  closeCamera();
  const shot = shotsOf().find((s) => s.id === state.current);
  if (blob && shot) void checkPhoto(shot, blob);
}

$<HTMLDialogElement>('camera').addEventListener('close', () => stream && closeCamera());

// ---------- navigation ----------

function start(templateId: string) {
  const template = TEMPLATES.find((t) => t.id === templateId)!;
  for (const s of Object.values(state.shots)) if (s.url) URL.revokeObjectURL(s.url);
  Object.assign(state, {
    screen: 'capture', template, current: template.shots[0].id, note: '', review: undefined, reviewMode: undefined,
    shots: Object.fromEntries(template.shots.map((s) => [s.id, { status: 'empty', token: 0 } satisfies ShotState])),
  });
  warm(); // inside the click, so Chrome allows a model download if one is needed
  render();
}

function go(screen: typeof state.screen) {
  state.screen = screen;
  render();
  $('main').focus();
  window.scrollTo({ top: 0 });
}

const actions: Record<string, (el: HTMLElement) => unknown> = {
  home: () => go('home'),
  start: (el) => start(el.dataset.id!),
  shot: (el) => { state.current = el.dataset.id!; render(); },
  camera: () => openCamera(),
  upload: () => $<HTMLInputElement>('file-input')?.click(),
  'camera-cancel': () => closeCamera(),
  'camera-shoot': () => shoot(),
  next: () => {
    const next = shotsOf().find((s) => shotState(s.id).status === 'empty' && s.id !== state.current);
    if (next) { state.current = next.id; render(); } else go('review');
  },
  'to-review': () => go('review'),
  'to-capture': (el) => { if (el.dataset.id) state.current = el.dataset.id; go('capture'); },
  'review-cloud': () => review('cloud'),
  'review-device': () => review('device'),
  'toggle-activity': () => { const a = $('activity'); a.hidden = !a.hidden; },
  download: () => downloadPacket(),
};

document.addEventListener('click', (event) => {
  const el = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (el && !(el as HTMLButtonElement).disabled) actions[el.dataset.action!]?.(el);
});

document.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.id === 'file-input' && input.files?.[0]) {
    const shot = shotsOf().find((s) => s.id === state.current);
    if (shot) void checkPhoto(shot, input.files[0]);
    input.value = '';
  }
  if (input.id === 'cloud-fallback') state.cloudFallback = input.checked;
});

document.addEventListener('input', (event) => {
  const el = event.target as HTMLTextAreaElement;
  if (el.id === 'note') state.note = el.value;
});

document.addEventListener('dragover', (e) => { if ((e.target as HTMLElement).closest('.drop')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!(e.target as HTMLElement).closest('.drop')) return;
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  const shot = shotsOf().find((s) => s.id === state.current);
  if (file && shot) void checkPhoto(shot, file);
});

window.addEventListener('online', () => { renderChips(); render(); });
window.addEventListener('offline', () => { renderChips(); render(); });

function downloadPacket() {
  const t = state.template!;
  const packet = {
    type: t.name,
    industry: t.industry,
    createdAt: new Date().toISOString(),
    note: state.note,
    shots: findings().map((f) => ({ shot: f.shot.title, checks: f.checks ?? null, keptOnDevice: f.keptOnDevice, privacyNote: f.privacyNote || undefined })),
    review: state.review?.data ?? null,
    reviewRanOn: state.review ? whereOf(state.review as RunResult<Fields>) : null,
    activity: [...state.activity].reverse(),
  };
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([JSON.stringify(packet, null, 2)], { type: 'application/json' })),
    download: `proofpass-${t.id}-${Date.now()}.json`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- rendering ----------

function renderChips() {
  const ai = $('ai-chip');
  const map = {
    idle: ['chip-muted', '⚡ On-device AI: starts with your first check'],
    warming: ['chip-warn', '⚡ Loading on-device AI…'],
    ready: ['chip-ok', '⚡ On-device AI ready'],
    unavailable: ['chip-warn', '☁️ No on-device AI: cloud fallback'],
    unconfigured: ['chip-bad', 'Firebase not configured'],
  } as const;
  const [cls, text] = map[state.ai];
  ai.className = `chip ${cls}`;
  ai.textContent = text;
  ai.title = state.aiDetail;
  const net = $('net-chip');
  net.className = `chip ${navigator.onLine ? 'chip-muted' : 'chip-warn'}`;
  net.textContent = navigator.onLine ? '● Online' : '○ Offline: checks still work';
}

function stats() {
  const a = state.activity;
  const local = a.filter((x) => x.where === 'on_device').length;
  const cloud = a.filter((x) => x.where === 'in_cloud').length;
  const kept = Object.values(state.shots).filter((s) => s.privacy === 'private').length;
  return { local, cloud, kept };
}

function renderActivity() {
  const { local, cloud, kept } = stats();
  $('activity-count').textContent = String(state.activity.length);
  $('activity-stats').innerHTML = `
    <div><strong>${local}</strong><span>on device</span></div>
    <div><strong>${cloud}</strong><span>in the cloud</span></div>
    <div><strong>${kept}</strong><span>private photos kept local</span></div>`;
  $('activity-list').innerHTML = state.activity.length
    ? state.activity.map((x) => `
      <li>
        <div class="row"><span class="badge badge-${x.where}">${x.escalated ? '☁️ Cloud (retry)' : WHERE_LABEL[x.where]}</span><span class="muted">${x.ms ? secs(x.ms) : ''}</span></div>
        <div><strong>${esc(x.step)}</strong> · ${esc(x.subject)}</div>
        <div class="muted small">${esc(x.reason)}</div>
      </li>`).join('')
    : '<li class="muted">Nothing yet. Every AI step shows up here with where it ran and why.</li>';
}

function renderHome() {
  return `
  <section class="hero">
    <p class="eyebrow">Hybrid AI evidence check</p>
    <h1>Photo evidence, right the first time.</h1>
    <p class="lead">Claims, inspections and handovers get sent back because a photo is blurry, misses the damage or the serial number can't be read.
      ProofPass checks each photo <strong>on your device</strong> as you take it, keeps photos with personal details
      <strong>off the cloud</strong>, and uses the <strong>cloud</strong> only to write the reviewer's summary.</p>
    <ol class="how">
      <li><span>⚡</span><div><strong>Instant check on device</strong><br/>Sharp? Right subject? Readable? Answers in about a second, free, and works offline.</div></li>
      <li><span>🔒</span><div><strong>Privacy first</strong><br/>An on-device scan finds addresses, faces and cards. Those photos never leave the device.</div></li>
      <li><span>☁️</span><div><strong>Cloud for the hard part</strong><br/>The full set is checked against the policy and summarised for the reviewer, with your OK.</div></li>
    </ol>
  </section>
  ${state.ai === 'unconfigured' ? '<p class="alert">Firebase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and restart.</p>' : ''}
  <h2 class="section-title">Choose a checklist</h2>
  <div class="templates">
    ${TEMPLATES.map((t) => `
      <button class="template" data-action="start" data-id="${t.id}">
        <span class="template-icon" aria-hidden="true">${t.icon}</span>
        <span class="template-industry">${esc(t.industry)}</span>
        <span class="template-name">${esc(t.name)}</span>
        <span class="template-blurb">${esc(t.blurb)}</span>
        <span class="template-shots">${t.shots.map((s) => esc(s.title)).join(' · ')}</span>
      </button>`).join('')}
  </div>`;
}

const STATUS_ICON: Record<ShotStatus, string> = { empty: '', checking: '<span class="spinner"></span>', pass: '✓', fix: '!', error: '⚠' };

function shotList() {
  return `<ol class="shots">
    ${shotsOf().map((shot, i) => {
      const s = shotState(shot.id);
      return `<li>
        <button class="shot shot-${s.status} ${shot.id === state.current ? 'active' : ''}" data-action="shot" data-id="${shot.id}">
          <span class="thumb">${s.url ? `<img src="${s.url}" alt="" />` : i + 1}</span>
          <span class="shot-title">${esc(shot.title)}${s.privacy === 'private' ? ' <span title="Kept on device">🔒</span>' : ''}</span>
          <span class="shot-state">${STATUS_ICON[s.status]}</span>
        </button></li>`;
    }).join('')}
  </ol>`;
}

function progress() {
  const all = shotsOf().length;
  const ok = shotsOf().filter((s) => shotState(s.id).status === 'pass').length;
  return `<div class="progress" aria-label="${ok} of ${all} photos pass">
    <div class="bar"><span style="width:${(ok / all) * 100}%"></span></div><span>${ok} of ${all} photos pass</span></div>`;
}

function checkRow(ok: boolean, label: string) {
  return `<li class="${ok ? 'ok' : 'bad'}"><span>${ok ? '✓' : '✕'}</span>${esc(label)}</li>`;
}

function privacyLine(s: ShotState) {
  if (s.privacy === 'private') return `<p class="privacy private">🔒 <strong>Personal details found</strong> (${esc(s.privacyNote)}). This photo stays on your device; only its check results are shared.</p>`;
  if (s.privacy === 'clear') return '<p class="privacy clear">🔒 No personal details found on device.</p>';
  if (s.privacy === 'unscanned') return `<p class="privacy warn">🔒 Not scanned: the on-device model isn't available${state.cloudFallback ? ', and you allowed cloud checks' : ''}.</p>`;
  return '';
}

function renderCapture() {
  const t = state.template!;
  const shot = shotsOf().find((s) => s.id === state.current)!;
  const s = shotState(shot.id);
  const index = shotsOf().indexOf(shot);
  const remaining = shotsOf().filter((x) => shotState(x.id).status === 'empty' && x.id !== shot.id).length;

  let result = '';
  if (s.status === 'checking') {
    result = `<div class="result"><p class="checking"><span class="spinner"></span>${esc(s.step)}</p></div>`;
  } else if (s.status === 'error') {
    result = `<div class="result">${privacyLine(s)}<p class="alert">${esc(s.error)}</p>${badge(s.checkRun)}</div>`;
  } else if (s.checks) {
    const c = s.checks;
    result = `<div class="result result-${s.status}">
      <div class="verdict">${s.status === 'pass' ? '✓ Good to go' : '↻ Retake suggested'} ${badge(s.checkRun)}</div>
      <ul class="checks">
        ${checkRow(c.sharp, 'Sharp and in focus')}
        ${checkRow(c.subjectVisible, `Shows ${shot.subject}`)}
        ${checkRow(c.requirementMet, capitalise(shot.requirement))}
      </ul>
      ${s.status === 'fix' && c.tip ? `<p class="tip">💡 ${esc(c.tip)}</p>` : ''}
      ${privacyLine(s)}
    </div>`;
  }

  return `
  <div class="crumbs"><button class="link" data-action="home">← Checklists</button><span>${t.icon} ${esc(t.name)}</span></div>
  ${progress()}
  <div class="capture">
    ${shotList()}
    <section class="card stage">
      <p class="eyebrow">Photo ${index + 1} of ${shotsOf().length}</p>
      <h2>${esc(shot.title)}</h2>
      <p class="muted">${esc(shot.hint)}</p>
      <div class="drop ${s.url ? 'has-photo' : ''}">
        ${s.url ? `<img src="${s.url}" alt="${esc(shot.title)} photo" />` : '<span>Drop a photo here</span>'}
      </div>
      <div class="actions">
        <button class="btn primary" data-action="camera" ${s.status === 'checking' ? 'disabled' : ''}>📷 ${s.url ? 'Retake' : 'Take photo'}</button>
        <button class="btn" data-action="upload" ${s.status === 'checking' ? 'disabled' : ''}>Upload</button>
        <input id="file-input" type="file" accept="image/*" hidden />
      </div>
      ${result}
      ${s.status === 'pass' || s.status === 'fix' ? `<div class="actions end">
        <button class="btn ${s.status === 'pass' ? 'primary' : ''}" data-action="next">${remaining ? 'Next photo →' : 'Review evidence →'}</button></div>` : ''}
    </section>
  </div>
  <div class="bottom-bar">
    <label class="toggle"><input id="cloud-fallback" type="checkbox" ${state.cloudFallback ? 'checked' : ''} />
      If the on-device check can't answer, use the cloud (never for photos with personal details)</label>
    <button class="btn" data-action="to-review">Review evidence →</button>
  </div>`;
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function renderReview() {
  const t = state.template!;
  const f = findings();
  const taken = f.filter((x) => x.checks);
  const passed = f.filter((x) => x.checks && shotPassed(x.checks)).length;
  const kept = taken.filter((x) => x.keptOnDevice).length;
  const sent = taken.length - kept;
  const offline = !navigator.onLine;
  const r = state.review;

  let out = '';
  if (state.reviewing) {
    out = `<section class="card"><p class="checking"><span class="spinner"></span>${state.reviewMode === 'cloud' ? `Reviewing in the cloud with ${esc(CLOUD_MODEL)}…` : 'Drafting on device…'}</p></section>`;
  } else if (r?.data) {
    const d = r.data;
    out = `<section class="card packet ${d.ready ? 'ready' : 'notready'}">
      <div class="verdict">${d.ready ? '✓ Ready for the reviewer' : '⚠ Needs more evidence'} ${badge(r as RunResult<Fields>, r.source === 'in_cloud' ? ` · ${esc(CLOUD_MODEL)}` : '')}</div>
      <h3>Summary for the ${esc(t.reviewer)}</h3>
      <p>${esc(d.summary)}</p>
      ${d.missing ? `<h3>Missing or weak</h3><p>${esc(d.missing)}</p>` : ''}
      <h3>Suggested next step</h3><p>${esc(d.nextStep)}</p>
      ${state.reviewMode === 'device' ? '<p class="muted small">Drafted on device from the photo checks only (no photos were read). Send to cloud review for a full check against the policy.</p>' : ''}
      <div class="actions"><button class="btn primary" data-action="download">Download evidence packet</button>
        <button class="btn" data-action="home">Start a new check</button></div>
    </section>`;
  } else if (r) {
    out = `<section class="card"><p class="alert">${esc(r.status === 'blocked' ? r.route.reason : friendly(r.error ?? 'The review came back in an unexpected format. Try again.'))}</p>${badge(r as RunResult<Fields>)}</section>`;
  }

  return `
  <div class="crumbs"><button class="link" data-action="to-capture">← Photos</button><span>${t.icon} ${esc(t.name)}</span></div>
  <h1 class="page-title">Review evidence</h1>
  <div class="review">
    <section class="card">
      <h2>${passed} of ${f.length} photos pass</h2>
      <ul class="summary-list">
        ${f.map((x) => {
          const s = shotState(x.shot.id);
          const st = !x.checks ? 'missing' : shotPassed(x.checks) ? 'pass' : 'fix';
          return `<li class="sum-${st}">
            <span class="thumb">${s.url ? `<img src="${s.url}" alt="" />` : '—'}</span>
            <span><strong>${esc(x.shot.title)}</strong><br/><span class="muted small">${
              st === 'missing' ? (s.url ? 'Photo not checked yet' : 'No photo yet') : st === 'pass' ? 'Passes all checks' : esc(x.checks!.tip || 'Some checks failed')
            }${x.keptOnDevice ? ' · 🔒 kept on device' : ''}</span></span>
            ${st !== 'pass' ? `<button class="link" data-action="to-capture" data-id="${x.shot.id}">${st === 'missing' ? 'Add' : 'Retake'}</button>` : '<span class="ok-mark">✓</span>'}
          </li>`;
        }).join('')}
      </ul>
      <label class="field">Note for the ${esc(t.reviewer)} (optional)
        <textarea id="note" rows="3" placeholder="${esc(t.notePlaceholder)}">${esc(state.note)}</textarea></label>
    </section>

    <section class="card consent">
      <h2>Send for review</h2>
      <p>The reviewer summary checks every photo against the <strong>${esc(t.name.toLowerCase())}</strong> policy.
        That takes more photos and reasoning than the on-device model handles well, so it runs in the cloud.</p>
      <ul class="send-list">
        <li>☁️ <strong>${sent}</strong> photo${sent === 1 ? '' : 's'} and the check results will be sent</li>
        <li>🔒 <strong>${kept}</strong> photo${kept === 1 ? '' : 's'} with personal details stay on this device; only their check results are sent</li>
      </ul>
      <details><summary>Policy used</summary><p class="muted small">${esc(t.policy)}</p></details>
      <div class="actions">
        <button class="btn primary" data-action="review-cloud" ${state.reviewing || offline || !taken.length ? 'disabled' : ''}>☁️ Send to cloud review</button>
        <button class="btn" data-action="review-device" ${state.reviewing || !taken.length ? 'disabled' : ''}>⚡ Draft on device instead</button>
      </div>
      ${offline ? '<p class="muted small">You are offline. You can still draft on device now and send it later.</p>' : ''}
      ${!taken.length ? '<p class="muted small">Add at least one photo first.</p>' : ''}
    </section>
    ${out}
  </div>`;
}

function render() {
  const main = $('main');
  main.innerHTML = state.screen === 'home' ? renderHome() : state.screen === 'capture' ? renderCapture() : renderReview();
  renderChips();
}

render();
renderActivity();
