const STORAGE_PREFIX = "pockettrack-expenses-v1-";
const LEGACY_STORAGE_KEY = "pockettrack-expenses-v1";

export function getExpenses(userId = "guest") {
  try {
    const key = STORAGE_PREFIX + userId;
    const raw = localStorage.getItem(key) ?? (userId === "guest" ? localStorage.getItem(LEGACY_STORAGE_KEY) : "[]");
    const saved = JSON.parse(raw || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.error("Could not read saved expenses:", error);
    return [];
  }
}
export function saveExpenses(expenses, userId = "guest") {
  try {
    localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(expenses));
    return true;
  } catch (error) {
    console.error("Could not save expenses:", error);
    return false;
  }
}
export async function loadCloudExpenses(supabase, userId) {
  const { data, error } = await supabase.from("expenses")
    .select("id,title,amount,date,category,note,created_at")
    .eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return (data || []).map(row => ({
    id: row.id,
    title: row.title,
    amount: Number(row.amount),
    date: row.date,
    category: row.category,
    note: row.note || "",
    createdAt: row.created_at ? Date.parse(row.created_at) : Date.now()
  }));
}
export async function syncCloudExpenses(supabase, expenses, userId) {
  const { data: existing, error: readError } = await supabase.from("expenses")
    .select("id").eq("user_id", userId);
  if (readError) throw readError;

  const rows = expenses.map(item => ({
    id: item.id,
    user_id: userId,
    title: item.title,
    amount: Number(item.amount),
    date: item.date,
    category: item.category,
    note: item.note || "",
    created_at: new Date(item.createdAt || Date.now()).toISOString()
  }));
  const keepIds = new Set(rows.map(row => row.id));
  const staleIds = (existing || []).map(row => row.id).filter(id => !keepIds.has(id));
  if (staleIds.length) {
    const { error } = await supabase.from("expenses").delete()
      .eq("user_id", userId).in("id", staleIds);
    if (error) throw error;
  }
  if (rows.length) {
    const { error } = await supabase.from("expenses").upsert(rows, { onConflict: "id" });
    if (error) throw error;
  }
}


export async function loadCloudBudget(supabase, userId, month) {
  const monthDate = `${month}-01`;
  const { data, error } = await supabase.from("monthly_budgets")
    .select("id,month,amount")
    .eq("user_id", userId)
    .eq("month", monthDate)
    .maybeSingle();
  if (error) throw error;
  return data ? Number(data.amount) : null;
}

export async function saveCloudBudget(supabase, userId, month, amount) {
  const monthDate = `${month}-01`;
  const { data: existing, error: readError } = await supabase.from("monthly_budgets")
    .select("id")
    .eq("user_id", userId)
    .eq("month", monthDate)
    .maybeSingle();
  if (readError) throw readError;

  if (existing) {
    const { error } = await supabase.from("monthly_budgets")
      .update({ amount })
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from("monthly_budgets").insert({
    user_id: userId,
    month: monthDate,
    amount
  });
  if (error) throw error;
}
