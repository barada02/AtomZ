export interface Run {
  time: string;
  experiment: string;
  path: 'chrome-direct' | 'firebase';
  mode?: string;
  source?: string;
  ttftMs?: number;
  totalMs?: number;
  inputChars?: number;
  outputChars?: number;
  jsonValid?: boolean;
  error?: string;
  note?: string;
}

const KEY = 'atomz.runs';

export function loadRuns(): Run[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Run[];
  } catch {
    return [];
  }
}

export function addRun(run: Omit<Run, 'time'>): void {
  const runs = [...loadRuns(), { time: new Date().toISOString(), ...run }];
  localStorage.setItem(KEY, JSON.stringify(runs));
  window.dispatchEvent(new Event('runs-changed'));
}

export function clearRuns(): void {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('runs-changed'));
}

export function describeError(e: unknown): string {
  if (e instanceof Error) {
    const code = (e as Error & { code?: string }).code;
    return `${code ?? e.name}: ${e.message}`;
  }
  return String(e);
}
