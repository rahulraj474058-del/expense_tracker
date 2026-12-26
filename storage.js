const STORAGE_KEY = "pockettrack-expenses-v1";
export function getExpenses() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.error("Could not read saved expenses:", error);
    return [];
  }
}
export function saveExpenses(expenses) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(expenses)); return true; }
  catch (error) { console.error("Could not save expenses:", error); return false; }
}
