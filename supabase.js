import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Publishable/anon key is intended for browser use. Never put a service-role key here.
export const SUPABASE_URL = "https://zsnubazyfimlltctopme.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_b2HsUrgmcUBg0HCHHeTVYg_4x6ArsQ_";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
