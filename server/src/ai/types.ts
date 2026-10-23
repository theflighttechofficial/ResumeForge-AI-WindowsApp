import type { ZodType, ZodTypeDef } from 'zod';

export interface CompletionRequest {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  /** JSON schema of the expected output; Ollama enforces it with constrained decoding */
  jsonSchema?: Record<string, unknown>;
}

/** A specialised AI task with a strict output schema. */
export interface AITask<I, O> {
  name: string;
  system: string;
  buildUser(input: I): string;
  schema: ZodType<O, ZodTypeDef, unknown>;
  temperature?: number;
  maxTokens?: number;
}
