import { getExpenses, saveExpenses } from "./storage.js";
import { saveCloudExpense, deleteCloudExpense, loadCloudExpenses, saveCloudBudget, loadCloudBudget } from "./cloud.js";
let cloudUser = null;
import { CATEGORIES, CATEGORY_ICONS, formatMoney, todayISO, monthISO, safeText, dateLabel } from "./utils.js";

let expenses = getExpenses();
let editingId = null;
let toastTimer;
const $ = id => document.getElementById(id);
const form = $("expense-form");
const monthFilter = $("month-filter");
const categoryFilter = $("category-filter");
const searchInput = $("search-input");

function showToast(message, isError=false) {
  const toast=$("toast"); toast.textContent=message; toast.classList.toggle("error",isError); toast.classList.add("show");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast.classList.remove("show"),2800);
}
function persist() {
  if (!saveExpenses(expenses)) showToast("Could not save. Browser storage may be full.",true);
}
function setApiState(state,title,message) {
  $("api-status").className=`api-badge ${state}`;
  $("api-status").textContent=state==="success"?"CONNECTED":state==="error"?"OFFLINE":"LOADING";
  $("api-title").textContent=title; $("api-message").textContent=message;
}
async function loadApiStatus() {
  setApiState("pending","Connecting to demo API","Loading sample data from JSONPlaceholder…");
  $("retry-api").disabled=true;
  try {
    const result=await checkApi();
    setApiState("success","Demo API is responding",`GET request successful — received ${result.count} sample records.`);
  } catch(error) {
    setApiState("error","Could not reach demo API",`${error.message}. Your local tracker still works.`);
  } finally { $("retry-api").disabled=false; }
}
function selectedMonthExpenses() {
  const month=monthFilter.value;
  return expenses.filter(item=>item.date.startsWith(month));
}
function renderDashboard() {
  const monthItems=selectedMonthExpenses();
  const monthTotal=monthItems.reduce((sum,item)=>sum+Number(item.amount),0);
  const todayTotal=expenses.filter(item=>item.date===todayISO()).reduce((sum,item)=>sum+Number(item.amount),0);
  const [year,month]=monthFilter.value.split("-").map(Number);
  const elapsedDays=monthFilter.value===monthISO()?new Date().getDate():new Date(year,month,0).getDate();
  const totals={};
  monthItems.forEach(item=>{totals[item.category]=(totals[item.category]||0)+Number(item.amount);});
  const sorted=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
  $("month-total").textContent=formatMoney(monthTotal);
  $("month-count").textContent=`${monthItems.length} transaction${monthItems.length===1?"":"s"} this month`;
  $("today-total").textContent=formatMoney(todayTotal);
  $("daily-average").textContent=formatMoney(elapsedDays?monthTotal/elapsedDays:0);
  $("top-category").textContent=sorted[0]?.[0]||"—";
  $("top-category-total").textContent=sorted[0]?formatMoney(sorted[0][1]):"No spending yet";
  const summary=$("category-summary");
  if(!sorted.length){summary.innerHTML='<div class="empty-state compact">Add an expense to see your breakdown.</div>';return;}
  summary.innerHTML=sorted.map(([category,total])=>{
    const percent=monthTotal?total/monthTotal*100:0;
    return `<div><div class="category-line-head"><span>${CATEGORY_ICONS[category]||"•"} &nbsp;${safeText(category)}</span><span>${formatMoney(total)} · ${percent.toFixed(0)}%</span></div><div class="bar-track"><div class="bar-fill" style="width:${percent}%"></div></div></div>`;
  }).join("");
}
function renderExpenses() {
  const query=searchInput.value.trim().toLowerCase();
  const category=categoryFilter.value;
  const filtered=[...expenses].filter(item=>(category==="all"||item.category===category)&&`${item.title} ${item.note||""}`.toLowerCase().includes(query)).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt);
  $("visible-count").textContent=`${filtered.length} entr${filtered.length===1?"y":"ies"}`;
  const rows=$("expense-rows");
  if(!filtered.length){
    rows.innerHTML=`<tr><td colspan="5"><div class="empty-state"><div class="empty-icon">＋</div><strong>${expenses.length?"No matching expenses":"No expenses yet"}</strong><p>${expenses.length?"Try changing your search or filter.":"Add your first expense to get started."}</p></div></td></tr>`;
    return;
  }
  rows.innerHTML=filtered.map(item=>`<tr>
    <td><div class="expense-name"><span class="expense-symbol">${CATEGORY_ICONS[item.category]||"•"}</span><span><span class="expense-title">${safeText(item.title)}</span>${item.note?`<span class="expense-note">${safeText(item.note)}</span>`:""}</span></div></td>
    <td><span class="category-chip">${safeText(item.category)}</span></td><td>${dateLabel(item.date)}</td><td class="amount">${formatMoney(item.amount)}</td>
    <td class="actions"><button class="icon-button" type="button" data-action="edit" data-id="${item.id}" aria-label="Edit ${safeText(item.title)}" title="Edit">✎</button><button class="icon-button delete" type="button" data-action="delete" data-id="${item.id}" aria-label="Delete ${safeText(item.title)}" title="Delete">×</button></td>
  </tr>`).join("");
}
function renderBudget() {
  const month = monthFilter.value;
  const spent = expenses.filter(item => item.date.startsWith(month)).reduce((sum,item)=>sum+Number(item.amount),0);
  let limit = 0;
  try { limit = Number(localStorage.getItem("pockettrack-budget-" + month)) || 0; } catch {}
  $("budget-amount").value = limit || "";
  $("budget-spent").textContent = formatMoney(spent);
  const remaining = limit - spent;
  $("budget-remaining").textContent = limit ? (remaining >= 0 ? formatMoney(remaining) + " remaining" : formatMoney(Math.abs(remaining)) + " over budget") : "Set a monthly limit";
  const progress = limit ? Math.min(spent / limit * 100, 100) : 0;
  $("budget-progress").style.width = progress + "%";
  $("budget-progress").classList.toggle("over-budget", limit > 0 && spent > limit);
  $("budget-caption").textContent = limit ? (spent > limit ? "You have crossed your monthly budget." : progress.toFixed(0) + "% of your monthly budget used.") : "Add a monthly limit to track your spending.";
}
async function syncBudgetForMonth(month) {
  if (!cloudUser) { renderBudget(); return; }
  const key = "pockettrack-budget-" + month;
  try {
    const cloudBudget = await loadCloudBudget(month, cloudUser.id);
    if (cloudBudget > 0) {
      localStorage.setItem(key, String(cloudBudget));
    } else {
      const localBudget = Number(localStorage.getItem(key)) || 0;
      if (localBudget > 0) {
        // Preserve an existing device-only budget by migrating it to the account.
        await saveCloudBudget(month, localBudget, cloudUser.id);
      } else {
        localStorage.removeItem(key);
      }
    }
    renderBudget();
  } catch (error) {
    renderBudget();
    showToast("Monthly budget cloud sync failed: " + error.message, true);
  }
}
function render() { renderDashboard(); renderExpenses(); renderBudget(); }
function clearErrors() { ["title","amount","date","category"].forEach(key=>$(key+"-error").textContent=""); }
function validate(values) {
  clearErrors(); let valid=true;
  if(!values.title.trim()){ $("title-error").textContent="Please enter an expense name."; valid=false; }
  if(!Number.isFinite(Number(values.amount))||Number(values.amount)<=0||Number(values.amount)>10000000){ $("amount-error").textContent="Enter an amount greater than ₹0 and up to ₹1 crore."; valid=false; }
  if(!values.date||!/^\d{4}-\d{2}-\d{2}$/.test(values.date)){ $("date-error").textContent="Choose a valid date."; valid=false; }
  else if(values.date>todayISO()){ $("date-error").textContent="Future dates are not allowed."; valid=false; }
  if(!CATEGORIES.includes(values.category)){ $("category-error").textContent="Choose a category."; valid=false; }
  return valid;
}
function resetForm() {
  form.reset(); editingId=null; $("expense-id").value=""; $("expense-date").value=todayISO();
  $("form-title").textContent="Add an expense"; $("save-expense").textContent="Save expense"; $("cancel-edit").style.display="none"; clearErrors();
}
function startEdit(id) {
  const item=expenses.find(expense=>expense.id===id); if(!item)return;
  editingId=id; $("expense-id").value=id; $("expense-title").value=item.title; $("expense-amount").value=item.amount;
  $("expense-date").value=item.date; $("expense-category").value=item.category; $("expense-note").value=item.note||"";
  $("form-title").textContent="Edit expense"; $("save-expense").textContent="Update expense"; $("cancel-edit").style.display="block";
  clearErrors(); $("form-panel").scrollIntoView({behavior:"smooth",block:"center"}); $("expense-title").focus();
}
async function syncExpense(item, action="saved") {
  if (!cloudUser) {
    showToast("Expense " + action + " on this device.");
    return;
  }
  try {
    await saveCloudExpense(item, cloudUser.id);
    showToast("Expense " + action + " and synced to your account.");
  } catch (error) {
    showToast("Expense " + action + " here, but cloud sync failed: " + error.message, true);
  }
}
form.addEventListener("submit",async event=>{
  event.preventDefault();
  const values={title:$("expense-title").value.trim(),amount:Number($("expense-amount").value),date:$("expense-date").value,category:$("expense-category").value,note:$("expense-note").value.trim()};
  if(!validate(values)){showToast("Please fix the highlighted fields.",true);return;}
  if(editingId){
    const index=expenses.findIndex(item=>item.id===editingId);
    if(index<0)return;
    expenses[index]={...expenses[index],...values};
    const updated=expenses[index]; persist(); render(); resetForm(); await syncExpense(updated, "updated");
  } else {
    const item={id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),...values,createdAt:Date.now()};
    expenses.push(item); persist(); render(); resetForm(); await syncExpense(item, "added");
  }
});
$("expense-rows").addEventListener("click",async event=>{
  const button=event.target.closest("button[data-action]"); if(!button)return;
  const id=button.dataset.id;
  if(button.dataset.action==="edit")startEdit(id);
  if(button.dataset.action==="delete"){
    const item=expenses.find(expense=>expense.id===id); if(!item)return;
    if(!confirm(`Delete “${item.title}”? This cannot be undone.`))return;
    expenses=expenses.filter(expense=>expense.id!==id); persist(); render();
    if(editingId===id)resetForm();
    if (cloudUser) {
      try {
        await deleteCloudExpense(item.id, cloudUser.id);
        showToast("Expense deleted from your account.");
      } catch (error) {
        showToast("Deleted on this device, but cloud delete failed: " + error.message, true);
      }
    } else {
      showToast("Expense deleted on this device.");
    }
  }
});
$("new-expense-btn").addEventListener("click",()=>{resetForm();$("form-panel").scrollIntoView({behavior:"smooth",block:"center"});$("expense-title").focus();});
$("close-form").addEventListener("click",()=>{resetForm();});
$("cancel-edit").addEventListener("click",resetForm);
monthFilter.addEventListener("change", async ()=>{
  renderDashboard();
  await syncBudgetForMonth(monthFilter.value);
});
$("budget-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const amount=Number($("budget-amount").value);
  const month=monthFilter.value;
  if(!Number.isFinite(amount)||amount<=0||amount>100000000){showToast("Enter a valid monthly budget.",true);return;}
  try { localStorage.setItem("pockettrack-budget-" + month,String(amount)); }
  catch { showToast("Could not save your budget in this browser.",true);return; }
  if (cloudUser) {
    try {
      await saveCloudBudget(month, amount, cloudUser.id);
      renderBudget(); showToast("Monthly budget saved and synced to your account.");
    } catch (error) {
      renderBudget(); showToast("Budget saved on this device, but cloud sync failed: " + error.message, true);
    }
  } else {
    renderBudget(); showToast("Monthly budget saved on this device.");
  }
});
$("export-csv-btn").addEventListener("click",()=>{
  const query=searchInput.value.trim().toLowerCase();
  const category=categoryFilter.value;
  const month=monthFilter.value;
  const rows=expenses.filter(item=>item.date.startsWith(month)&&(category==="all"||item.category===category)&&`${item.title} ${item.note||""}`.toLowerCase().includes(query)).sort((a,b)=>a.date.localeCompare(b.date));
  if(!rows.length){showToast("There are no matching expenses to export.",true);return;}
  const quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
  const csv=[["Date","Expense","Category","Amount (INR)","Note"],...rows.map(item=>[item.date,item.title,item.category,Number(item.amount).toFixed(2),item.note||""])].map(row=>row.map(quote).join(",")).join("\r\n");
  const blob=new Blob(["\\uFEFF",csv],{type:"text/csv;charset=utf-8;"});
  const url=URL.createObjectURL(blob);const link=document.createElement("a");
  link.href=url;link.download="pockettrack-expenses-"+month+".csv";document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
  showToast("CSV report downloaded.");
});
searchInput.addEventListener("input",renderExpenses);
categoryFilter.addEventListener("change",renderExpenses);
$("today-label").textContent=new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).toUpperCase();
monthFilter.value=monthISO(); $("expense-date").value=todayISO();
CATEGORIES.forEach(category=>{const option=document.createElement("option");option.value=category;option.textContent=category;categoryFilter.append(option);});
$("cancel-edit").style.display="none";
const themeSelect = $("theme-select");
const savedTheme = (() => { try { return localStorage.getItem("pockettrack-theme") || "dark"; } catch { return "dark"; } })();
function applyTheme(theme) {
  const allowed = ["light","dark","purple","ocean"];
  const selected = allowed.includes(theme) ? theme : "light";
  document.body.dataset.theme = selected;
  themeSelect.value = selected;
  try { localStorage.setItem("pockettrack-theme", selected); } catch {}
}
themeSelect.addEventListener("change", () => applyTheme(themeSelect.value));
applyTheme(savedTheme);

render();

window.addEventListener("pockettrack:session", async event => {
  cloudUser = event.detail.session.user;
  try {
    const localBackup = getExpenses();
    const cloudItems = await loadCloudExpenses(cloudUser.id);
    const migratedUser = localStorage.getItem("pockettrack-migrated-user");
    if (cloudItems.length === 0 && localBackup.length > 0 && migratedUser !== cloudUser.id) {
      expenses = localBackup.map(item => ({ ...item, id: /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(item.id) ? item.id : crypto.randomUUID() }));
      for (const item of expenses) await saveCloudExpense(item, cloudUser.id);
      localStorage.setItem("pockettrack-migrated-user", cloudUser.id);
    } else {
      expenses = cloudItems;
    }
    saveExpenses(expenses);
    render();
    await syncBudgetForMonth(monthFilter.value);
    showToast("Your private cloud data is ready.");
  } catch (error) {
    showToast("Could not load cloud data: " + error.message, true);
  }
});
window.addEventListener("pockettrack:signedout", () => {
  cloudUser = null;
  expenses = [];
  render();
});
