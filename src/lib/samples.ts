export const SYSTEM = 'You are a concise assistant. Answer in English.';

export const TICKET_PROMPT =
  'Classify this message: "The app crashes every time I upload a photo, and I need it for a client in one hour."';

/** JSON Schema used by Chrome's responseConstraint. The cloud copy is in hybrid.ts. */
export const TICKET_JSON_SCHEMA = {
  type: 'object',
  properties: {
    category: { type: 'string', enum: ['bug', 'question', 'other'] },
    urgent: { type: 'boolean' },
    summary: { type: 'string' },
  },
  required: ['category', 'urgent', 'summary'],
  additionalProperties: false,
};

export function isValidTicket(text: string): boolean {
  try {
    const v = JSON.parse(text);
    return (
      ['bug', 'question', 'other'].includes(v.category) &&
      typeof v.urgent === 'boolean' &&
      typeof v.summary === 'string'
    );
  } catch {
    return false;
  }
}

/** About `words` words of filler, with a code at the very start to detect silent truncation. */
export function longInput(words: number): { text: string; code: string } {
  const code = `ZX-${Math.floor(1000 + Math.random() * 9000)}`;
  const sentence = 'The technician checked the unit, recorded the reading and moved on to the next item. ';
  const body = sentence.repeat(Math.ceil(words / sentence.trim().split(' ').length));
  return {
    code,
    text: `The reference code is ${code}.\n\n${body}\n\nWhat is the reference code? Reply with the code only.`,
  };
}
