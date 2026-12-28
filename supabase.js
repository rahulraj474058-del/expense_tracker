import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Publishable/anon key is intended for browser use. Never put a service-role key here.
export const SUPABASE_URL = "https://zsnubazyfimlltctopme.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_b2HsUrgmcUBg0HCHHeTVYg_4x6ArsQ_";

const authStorage = {
  getItem(key) {
    const storage = localStorage.getItem("pockettrack_remember_me") === "false" ? sessionStorage : localStorage;
    return storage.getItem(key);
  },
  setItem(key, value) {
    const remember = localStorage.getItem("pockettrack_remember_me") !== "false";
    const target = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    target.setItem(key, value);
    other.removeItem(key);
  },
  removeItem(key) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: authStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
