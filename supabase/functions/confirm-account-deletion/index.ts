import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_BASE_URL") || "https://preview.pockettrack.dpdns.org",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Account deletion is not configured." }, 503);

  let body: { token?: string };
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const rawToken = typeof body.token === "string" ? body.token : "";
  if (!/^[a-f0-9]{64}$/.test(rawToken)) return json({ error: "This confirmation link is invalid." }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const tokenHash = await sha256(rawToken);
  const { data: requestRow, error: lookupError } = await admin
    .from("account_deletion_requests")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (lookupError || !requestRow) return json({ error: "This link is invalid or has already been used." }, 400);
  if (new Date(requestRow.expires_at).getTime() < Date.now()) {
    await admin.from("account_deletion_requests").delete().eq("token_hash", tokenHash);
    return json({ error: "This confirmation link has expired. Please request a new one." }, 410);
  }

  const userId = requestRow.user_id;
  const { data: photos } = await admin.storage.from("profile-photos").list(userId, { limit: 1000 });
  if (photos?.length) {
    await admin.storage.from("profile-photos").remove(photos.map(file => userId + "/" + file.name));
  }
  const { error: expensesError } = await admin.from("expenses").delete().eq("user_id", userId);
  if (expensesError) return json({ error: "Could not remove account expenses. Please contact support." }, 500);
  const { error: budgetsError } = await admin.from("monthly_budgets").delete().eq("user_id", userId);
  if (budgetsError) return json({ error: "Could not remove account budgets. Please contact support." }, 500);

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) return json({ error: "Account deletion failed. Please contact support." }, 500);

  return json({ success: true, message: "Your PocketTrack account and associated cloud data have been deleted." });
});
