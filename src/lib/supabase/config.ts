/** Cloud mode (accounts + Supabase storage) switches on when both values are set. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
export const cloudMode = () => Boolean(SUPABASE_URL && SUPABASE_KEY);
export const BUCKET = "profitlens";
