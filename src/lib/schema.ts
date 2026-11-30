/** One field list produces both schemas: Chrome needs JSON Schema, the cloud needs Firebase's Schema. */
import { Schema } from 'firebase/ai';

export type FieldKind = 'boolean' | 'string';
export type Fields = Record<string, { kind: FieldKind; description: string }>;
export type Result<F extends Fields> = { [K in keyof F]: F[K]['kind'] extends 'boolean' ? boolean : string };

export function jsonSchema(fields: Fields): object {
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(fields).map(([k, f]) => [k, { type: f.kind, description: f.description }]),
    ),
    required: Object.keys(fields),
    additionalProperties: false,
  };
}

export function firebaseSchema(fields: Fields) {
  return Schema.object({
    properties: Object.fromEntries(
      Object.entries(fields).map(([k, f]) => [
        k,
        f.kind === 'boolean' ? Schema.boolean({ description: f.description }) : Schema.string({ description: f.description }),
      ]),
    ),
  });
}

/** Returns the parsed object if every field is present with the right type, otherwise undefined. */
export function parseResult<F extends Fields>(fields: F, text: string): Result<F> | undefined {
  try {
    const value = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
    for (const [k, f] of Object.entries(fields)) {
      if (typeof value?.[k] !== f.kind) return undefined;
    }
    return value as Result<F>;
  } catch {
    return undefined;
  }
}
