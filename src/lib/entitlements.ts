import { cloudMode } from "./supabase/config";
import { activeDemo, readOwnWorkspace } from "./store";

const PAID = new Set(["active", "trialing", "paid", "past_due"]);

/**
 * Uploading your own files is what a plan pays for. Demos never can (they're read-only);
 * a self-hosted local copy (no accounts) always can.
 */
export async function uploadAccess(): Promise<{ allowed: boolean; reason: "demo" | "unpaid" | null }> {
  if (await activeDemo()) return { allowed: false, reason: "demo" };
  if (!cloudMode()) return { allowed: true, reason: null };
  const b = (await readOwnWorkspace()).billing;
  return b && PAID.has(b.status) ? { allowed: true, reason: null } : { allowed: false, reason: "unpaid" };
}

export const LOCKED_MESSAGE = {
  demo: "You're exploring a demo, so nothing can be uploaded. Start a plan to use your own exports.",
  unpaid: "Uploading your own exports is part of every plan. Choose one to unlock it.",
} as const;
