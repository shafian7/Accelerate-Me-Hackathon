import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { addDays, upcomingEvents } from "./calendar";
import { aiEnabled } from "./ai";

/**
 * Turns an owner's sentence ("Eid is next Thursday, we're always rammed after 6")
 * into structured forecast adjustments. The owner confirms before anything is saved,
 * and the numbers in the forecast still come from the model.
 */
const Schema = z.object({
  events: z.array(
    z.object({
      name: z.string(),
      start: z.string(),
      end: z.string(),
      change: z.number().nullable(),
      fromHour: z.number().int().nullable(),
      toHour: z.number().int().nullable(),
      like: z.enum(["eid-fitr", "eid-adha", "diwali", "bank-holiday"]).nullable(),
      reason: z.string(),
    }),
  ),
  notes: z.array(z.string()),
});
export type ParsedEvents = z.infer<typeof Schema>;

export async function parseOwnerEvents(text: string, today: string): Promise<ParsedEvents | null> {
  if (!aiEnabled()) return null;
  let client: Anthropic;
  try {
    client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
  } catch {
    return null;
  }
  const known = upcomingEvents(today, addDays(today, 180)).map((e) => `${e.date}: ${e.name}`).join("\n");
  try {
    const res = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      output_config: { format: zodOutputFormat(Schema), effort: "low" },
      system:
        "You turn a UK restaurant owner's note into demand adjustments for their sales forecast. " +
        "Each event has a date range (YYYY-MM-DD, inclusive), an optional hour window (0-23, toHour inclusive; null = all day), " +
        "and change = expected change in sales as a fraction (+0.5 = 50% busier, -1 = closed). " +
        "Only set change when the owner gives or clearly implies a size (\"double\", \"rammed\" ≈ +0.5 to +1, \"closed\" = -1, \"quieter\" ≈ -0.2); " +
        "otherwise set change to null — the forecast learns calendar events like Eid, Diwali and bank holidays from the venue's history. " +
        "Set like to eid-fitr, eid-adha, diwali or bank-holiday when the event IS one of those (start = the festival day itself; for Eid al-Fitr the range may include the following 1-2 days), " +
        "so the forecast applies what happened on past occurrences — especially when the owner's date differs from the known date (moon sighting). Otherwise like is null. " +
        "Resolve relative dates from today. Religious dates are approximate; mention that in notes when relevant. Keep reasons under 15 words.",
      messages: [{ role: "user", content: `Today is ${today}.\nKnown upcoming dates (approximate for religious festivals):\n${known}\n\nOwner's note: """${text.slice(0, 1000)}"""` }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    return {
      events: res.parsed_output.events
        .filter((e) => ok(e.start) && ok(e.end))
        .map((e) => ({ ...e, end: e.end < e.start ? e.start : e.end, change: e.change === null ? null : Math.max(-1, Math.min(3, e.change)), fromHour: e.fromHour === null ? null : Math.max(0, Math.min(23, e.fromHour)), toHour: e.toHour === null ? null : Math.max(0, Math.min(23, e.toHour)) })),
      notes: res.parsed_output.notes,
    };
  } catch (e) {
    console.warn("[ai] event parse failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
