export const CATEGORIES = ["Food","Transport","Shopping","Bills","Health","Entertainment","Education","Other"];
export const CATEGORY_ICONS = {Food:"☕",Transport:"↗",Shopping:"◇",Bills:"▤",Health:"＋",Entertainment:"♫",Education:"▣",Other:"•"};
export const formatMoney = value => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(Number(value)||0);
export const todayISO = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
export const monthISO = () => todayISO().slice(0,7);
export const safeText = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
export const dateLabel = value => new Date(`${value}T00:00:00`).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
