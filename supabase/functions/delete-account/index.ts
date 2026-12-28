import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\\s+/i, "");
  if (!token) return Response.json({ error: "Authentication required." }, { status: 401 });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "Account deletion is not configured on the server." }, { status: 503 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error: userError } = await admin.auth.getUser(token);
  if (userError || !user) return Response.json({ error: "Invalid session." }, { status: 401 });

  const expensesResult = await admin.from("expenses").delete().eq("user_id", user.id);
  if (expensesResult.error) {
    return Response.json({ error: "Could not remove account expenses. Please contact support." }, { status: 500 });
  }
  const budgetsResult = await admin.from("monthly_budgets").delete().eq("user_id", user.id);
  if (budgetsResult.error) {
    return Response.json({ error: "Could not remove account budgets. Please contact support." }, { status: 500 });
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return Response.json({ error: "Account deletion failed. Please contact support." }, { status: 500 });
  return Response.json({ success: true });
});
