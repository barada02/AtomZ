/**
 * The three AI tasks behind ProofPass. They are industry-agnostic: the shot and policy text
 * come from a Template and are sent as input, so each task keeps one schema and one warm model.
 */
import type { Fields, Result } from '../schema';
import type { Task } from '../engine';
import type { Shot, Template } from '../templates';

/** Runs first, on device only. Decides whether a photo may ever leave the device. */
export const PRIVACY_FIELDS = {
  personalText: {
    kind: 'boolean',
    description: 'Readable personal details: a name with a street address, a phone number or an email, for example on a shipping label or letter.',
  },
  face: { kind: 'boolean', description: 'A human face is visible.' },
  idOrCard: { kind: 'boolean', description: 'A payment card, ID card, licence plate or document number is visible.' },
  what: { kind: 'string', description: 'If anything above is true, a few words saying what, e.g. "address on shipping label". Otherwise empty.' },
} satisfies Fields;

export const privacyScan: Task<typeof PRIVACY_FIELDS> = {
  name: 'privacy-scan',
  system:
    'You protect privacy. Look for personal details in a photo before it is shared. ' +
    'Answer true only for details that are actually visible. Reply with JSON only.',
  prompt: 'Does this photo show personal details?',
  fields: PRIVACY_FIELDS,
  needsReasoning: false,
};

export const hasPersonalDetails = (r: Result<typeof PRIVACY_FIELDS>) => r.personalText || r.face || r.idOrCard;

/** Runs on device as each photo is taken; the cloud only if the local answer fails validation. */
export const SHOT_FIELDS = {
  sharp: { kind: 'boolean', description: 'The photo is in focus enough to see small details.' },
  subjectVisible: { kind: 'boolean', description: 'The subject named in the request is clearly visible.' },
  requirementMet: { kind: 'boolean', description: 'The specific requirement named in the request is met.' },
  tip: {
    kind: 'string',
    description: 'If any check is false, one short instruction (under 12 words) telling the photographer how to fix it. Otherwise empty.',
  },
} satisfies Fields;

export const shotCheck: Task<typeof SHOT_FIELDS> = {
  name: 'shot-check',
  system:
    'You check photos taken as evidence. Judge only what is visible. ' +
    'Be strict: if unsure, answer false. Reply with JSON only.',
  prompt: 'Check this photo against the request.',
  fields: SHOT_FIELDS,
  needsReasoning: false,
};

export const shotRequest = (shot: Shot) =>
  `Request: "${shot.title}". Subject: ${shot.subject}. Requirement: ${shot.requirement}.`;

export const shotPassed = (r: Result<typeof SHOT_FIELDS>) => r.sharp && r.subjectVisible && r.requirementMet;

/** The whole evidence set against the policy. Needs reasoning and several photos, so the router sends it to the cloud. */
export const REVIEW_FIELDS = {
  ready: { kind: 'boolean', description: 'The evidence is complete enough for the reviewer to decide without asking for more.' },
  summary: { kind: 'string', description: 'Three to five sentences for the reviewer: what the evidence shows and the key facts.' },
  missing: { kind: 'string', description: 'Evidence that is missing or weak against the policy. Empty if none.' },
  nextStep: { kind: 'string', description: 'The recommended next step for the reviewer, in one sentence.' },
} satisfies Fields;

export const evidenceReview: Task<typeof REVIEW_FIELDS> = {
  name: 'evidence-review',
  system:
    'You prepare an evidence packet for a human reviewer. Check the evidence against the policy. ' +
    'Be factual and brief; never invent details that the photos or notes do not show. Reply with JSON only.',
  prompt: 'Review this evidence packet.',
  fields: REVIEW_FIELDS,
  needsReasoning: true,
};

export interface ShotFinding {
  shot: Shot;
  checks?: Result<typeof SHOT_FIELDS>;
  /** Photo withheld from the cloud; only its findings are shared. */
  keptOnDevice: boolean;
  privacyNote?: string;
}

/** The text part of the review request. Private photos are described, never attached. */
export function reviewBrief(template: Template, note: string, findings: ShotFinding[]): string {
  const lines = findings.map((f, i) => {
    const c = f.checks;
    const result = !c
      ? 'no photo'
      : `sharp ${c.sharp ? 'yes' : 'no'}, subject visible ${c.subjectVisible ? 'yes' : 'no'}, requirement met ${c.requirementMet ? 'yes' : 'no'}`;
    const photo = !c ? '' : f.keptOnDevice ? ` Photo kept on the device for privacy (${f.privacyNote || 'personal details'}); not attached.` : ' Photo attached.';
    return `${i + 1}. ${f.shot.title} (must show: ${f.shot.requirement}). On-device check: ${result}.${photo}`;
  });
  return [
    `Evidence type: ${template.name} (${template.industry}). Reviewer: ${template.reviewer}.`,
    `Policy: ${template.policy}`,
    `Submitter's note: ${note.trim() || '(none)'}`,
    'Required photos and on-device findings:',
    ...lines,
    'The images that follow are in the same order as the items above that have an attached photo.',
  ].join('\n');
}
