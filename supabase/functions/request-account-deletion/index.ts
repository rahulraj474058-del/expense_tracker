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
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const appBase = (Deno.env.get("APP_BASE_URL") || "https://preview.pockettrack.dpdns.org").replace(/\/$/, "");
  const from = Deno.env.get("DELETION_EMAIL_FROM") || "PocketTrack <onboarding@resend.dev>";
  if (!url || !serviceKey || !resendKey) {
    return json({ error: "Email confirmation is not configured on the server yet." }, 503);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await admin.auth.getUser(token);
  if (authError || !user?.email) return json({ error: "A valid signed-in email account is required." }, 401);

  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const confirmationToken = Array.from(raw).map(x => x.toString(16).padStart(2, "0")).join("");
  const tokenHash = await sha256(confirmationToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  const { error: clearError } = await admin.from("account_deletion_requests").delete().eq("user_id", user.id);
  if (clearError) return json({ error: "Could not prepare the confirmation request." }, 500);

  const { error: insertError } = await admin.from("account_deletion_requests").insert({
    token_hash: tokenHash, user_id: user.id, expires_at: expiresAt
  });
  if (insertError) return json({ error: "Could not create the confirmation request." }, 500);

  const link = appBase + "/confirm-delete.html?token=" + encodeURIComponent(confirmationToken);
  const emailResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": "Bearer " + resendKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [user.email],
      subject: "Confirm your PocketTrack account deletion",
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;line-height:1.6;color:#20243a"><h2>Confirm account deletion</h2><p>We received a request to permanently delete your PocketTrack account and its cloud expenses and budgets.</p><p>This will not happen unless you confirm using the button below. This link expires in 30 minutes and can be used once.</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#6548e8;color:#fff;text-decoration:none;border-radius:8px">Confirm account deletion</a></p><p>If you did not request this, ignore this email. Your account will remain active.</p><p>— PocketTrack Support</p></div>`
    })
  });

  if (!emailResponse.ok) {
    await admin.from("account_deletion_requests").delete().eq("token_hash", tokenHash);
    return json({ error: "The confirmation email could not be sent. Check the email provider configuration." }, 502);
  }

  return json({ success: true, message: "A confirmation link has been sent to your registered email. It expires in 30 minutes; nothing is deleted until you confirm." });
});
