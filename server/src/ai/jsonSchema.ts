import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodTypeAny } from 'zod';

type Json = Record<string, unknown>;

/**
 * Turns a task's zod schema into a JSON schema suited to constrained decoding
 * (Ollama `format`). Every property becomes required and no extra keys are
 * allowed, so the model always emits the full shape; string length limits are
 * dropped (they bloat the sampling grammar) and are still enforced by zod.
 */
export function toDecodingSchema(schema: ZodTypeAny): Json {
  const raw = zodToJsonSchema(schema, { target: 'jsonSchema7', $refStrategy: 'none' }) as Json;
  return clean(raw) as Json;
}

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== 'object') return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) {
    if (k === '$schema' || k === 'default' || k === 'maxLength' || k === 'minLength' || k === 'description') continue;
    out[k] = clean(v);
  }
  if (out.type === 'object' && out.properties && typeof out.properties === 'object') {
    out.required = Object.keys(out.properties as Json);
    out.additionalProperties = false;
  }
  return out;
}

const cache = new WeakMap<object, Json>();
export function decodingSchemaFor(schema: ZodTypeAny): Json {
  let s = cache.get(schema);
  if (!s) {
    s = toDecodingSchema(schema);
    cache.set(schema, s);
  }
  return s;
}
