// JSONPlaceholder is a public demo API. It returns successful CRUD responses,
// but it does not permanently store changes on its server.
const API_URL = "https://jsonplaceholder.typicode.com/posts";
async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  if (!response.ok) {
    const message = `API request failed (${response.status} ${response.statusText})`;
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}
export async function checkApi() {
  const data = await request(`${API_URL}?_limit=3`);
  return { count: data.length };
}
export async function createRemoteExpense(expense) {
  return request(API_URL, { method:"POST", body:JSON.stringify(toApiPayload(expense)) });
}
export async function updateRemoteExpense(remoteId, expense) {
  return request(`${API_URL}/${remoteId}`, { method:"PUT", body:JSON.stringify(toApiPayload(expense)) });
}
export async function deleteRemoteExpense(remoteId) {
  return request(`${API_URL}/${remoteId}`, { method:"DELETE" });
}
function toApiPayload(expense) {
  return { title:expense.title, body:JSON.stringify({amount:expense.amount,category:expense.category,date:expense.date,note:expense.note}), userId:1 };
}
