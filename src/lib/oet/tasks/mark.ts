// RR-472b · ONE CALL TO THE MARKER, used by Writing and Speaking.
//
// The answer's shape is enforced by the API (structured output), so a quotation mark inside a quoted error can no longer make a
// result unreadable after the learner has waited for it. Zod still checks it here: the API cannot check a minimum or a maximum, so
// each mark is an explicit list of allowed whole numbers.
import type { z } from "zod";
import { getAnthropicClient, recordCost } from "@/lib/ai/anthropic-client";
import { MODELS } from "@/lib/ai/models";

const MODEL = MODELS.MARKER;

type Json = Record<string, unknown>;
export const obj = (properties: Json): Json => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export const list = (items: Json): Json => ({ type: "array", items });
export const text: Json = { type: "string" };
export const integer: Json = { type: "integer" };
export const oneOf = (...values: string[]): Json => ({ type: "string", enum: values });
export const marksSchema = (criteria: Record<string, { max: number }>): Json =>
  obj(Object.fromEntries(Object.entries(criteria).map(([k, c]) => [k, { type: "integer", enum: Array.from({ length: c.max + 1 }, (_, i) => i) }])));

/** Both markers collect language errors the same way. */
export const languageEvidence: Json = {
  languageErrors: list(obj({ quote: text, kind: oneOf("slip", "noticeable", "confusing") })),
  errorRate: oneOf("almost none", "few", "regular", "many"),
};
export const closing: Json = { strengths: list(text), improvements: list(text), overallComment: text };

/** Rules both markers share. Our own words: nothing here is copied from OET's descriptors. */
export const MARKING_RULES = `- All content here is original to AlmiOET. Never reference or reproduce real OET test material.
- This is a PRACTICE ESTIMATE, not an official OET result. Never state an OET score or grade, and never promise one.
- Be honest and kind. Banned words: "weak", "poor", "wrong", "failed". Prefer "improvement opportunity".
- Work in two steps. FIRST collect the evidence the JSON asks for, each item short and checkable. THEN give each criterion its own mark from that evidence.
- The criteria are independent. A fault lowers the criterion it belongs to; it does not pull the others down, and a strong criterion does not lift the others.
- Use the whole scale. Two candidates who differ must not get the same marks because both are "fairly good": decide what keeps this one from the next mark up.`;

export async function askMarker<T>(input: {
  system: string;
  user: string;
  schema: Json;
  zod: z.ZodType<T>;
  userId: string;
  feature: string;
}): Promise<{ result: T; telemetry: { aiModel: string; costCents: number; latencyMs: number } }> {
  const { system, user, schema, zod, userId, feature } = input;
  const started = Date.now();
  let raw = "";
  let usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  try {
    const msg = await getAnthropicClient().messages.create({
      model: MODEL,
      max_tokens: 6000, // the model thinks before it answers, and its thinking counts here
      output_config: { effort: "medium", format: { type: "json_schema", schema } },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
    });
    const block = msg.content.find((c) => c.type === "text");
    raw = block && block.type === "text" ? block.text : "";
    usage = {
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
    };
  } catch (err) {
    await recordCost({ userId, feature, model: MODEL, usage, success: false, errorMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  }
  const costCents = await recordCost({ userId, feature, model: MODEL, usage, success: true });
  return { result: zod.parse(JSON.parse(raw)), telemetry: { aiModel: MODEL, costCents, latencyMs: Date.now() - started } };
}
