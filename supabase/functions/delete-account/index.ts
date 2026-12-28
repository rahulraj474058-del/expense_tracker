// Direct account deletion is intentionally disabled.
// Accounts may only be deleted through the one-time email confirmation flow.
Deno.serve(request => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: {
      "Access-Control-Allow-Origin": "https://preview.pockettrack.dpdns.org",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    }});
  }
  return Response.json(
    { error: "Direct deletion is disabled. Request an email confirmation link from Settings." },
    { status: 410, headers: { "Access-Control-Allow-Origin": "https://preview.pockettrack.dpdns.org" } }
  );
});
