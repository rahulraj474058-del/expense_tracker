import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_BASE_URL") || "https://preview.pockettrack.dpdns.org",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in again before deleting your account." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Account deletion is not configured on the server." }, 503);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error: authError } = await admin.auth.getUser(token);
  if (authError || !user) return json({ error: "Your session is invalid or expired. Please sign in again." }, 401);

  const { data: photos, error: photoListError } = await admin.storage
    .from("profile-photos")
    .list(user.id, { limit: 1000 });
  if (photoListError) return json({ error: "Could not prepare your profile photo for deletion. No account was deleted." }, 500);

  if (photos?.length) {
    const { error: photoRemoveError } = await admin.storage
      .from("profile-photos")
      .remove(photos.map(file => user.id + "/" + file.name));
    if (photoRemoveError) return json({ error: "Could not remove your profile photo. No account was deleted." }, 500);
  }

  const { error: expensesError } = await admin.from("expenses").delete().eq("user_id", user.id);
  if (expensesError) return json({ error: "Could not remove your cloud expenses. Your account has not been deleted." }, 500);

  const { error: budgetsError } = await admin.from("monthly_budgets").delete().eq("user_id", user.id);
  if (budgetsError) return json({ error: "Could not remove your saved budgets. Your account has not been deleted." }, 500);

  const { error: requestsError } = await admin.from("account_deletion_requests").delete().eq("user_id", user.id);
  if (requestsError) return json({ error: "Could not clear the pending deletion request. Your account has not been deleted." }, 500);

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) return json({ error: "The account could not be deleted. Please try again later." }, 500);

  return json({
    success: true,
    message: "Your PocketTrack account and associated cloud data have been permanently deleted."
  });
});
