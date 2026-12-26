import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

export const cloudConfigured =
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_URL.includes("YOUR-PROJECT") &&
  !SUPABASE_ANON_KEY.includes("YOUR-PUBLISHABLE");

export const supabase = cloudConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })
  : null;

export async function loadCloudExpenses(userId) {
  const { data, error } = await supabase.from("expenses")
    .select("id,title,amount,date,category,note,created_at")
    .eq("user_id", userId).order("date", { ascending: false });
  if (error) throw error;
  return (data || []).map(row => ({
    id: row.id, title: row.title, amount: Number(row.amount), date: row.date,
    category: row.category, note: row.note || "",
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now()
  }));
}

export async function saveCloudExpense(expense, userId) {
  const payload = {
    id: expense.id, user_id: userId, title: expense.title,
    amount: Number(expense.amount), date: expense.date,
    category: expense.category, note: expense.note || ""
  };
  const { error } = await supabase.from("expenses").upsert(payload, { onConflict: "id" });
  if (error) throw error;
}

export async function deleteCloudExpense(id, userId) {
  const { error } = await supabase.from("expenses").delete()
    .eq("id", id).eq("user_id", userId);
  if (error) throw error;
}

export async function saveCloudBudget(month, amount, userId) {
  const { error } = await supabase.from("monthly_budgets").upsert({
    user_id: userId, month: month + "-01", amount: Number(amount)
  }, { onConflict: "user_id,month" });
  if (error) throw error;
}

export async function loadCloudBudget(month, userId) {
  const { data, error } = await supabase.from("monthly_budgets")
    .select("amount").eq("user_id", userId).eq("month", month + "-01").maybeSingle();
  if (error) throw error;
  return data ? Number(data.amount) : 0;
}
