import { getExpenses, saveExpenses, loadCloudExpenses, syncCloudExpenses, loadCloudBudgets, saveCloudBudget } from "./storage.js";
import { supabase } from "./supabase.js";
import { initAuth } from "./auth.js";
import { CATEGORIES, CATEGORY_ICONS, formatMoney, todayISO, monthISO, safeText, dateLabel } from "./utils.js";

let currentUser = null;
let expenses = getExpenses();
let cloudBudgets = {};
let editingId = null;
let toastTimer;
const $ = id => document.getElementById(id);
const form = $("expense-form");
const monthFilter = $("month-filter");
const categoryFilter = $("category-filter");
const searchInput = $("search-input");

const googleSignInButton = $("google-signin");
googleSignInButton?.addEventListener("click", async event => {
  event.preventDefault();
  if (googleSignInButton.disabled) return;
  googleSignInButton.disabled = true;
  const message = $("auth-message");
  if (message) { message.textContent = "Opening Google sign-in…"; message.classList.remove("error"); }
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + "/",
        queryParams: { prompt: "select_account" },
        skipBrowserRedirect: true
      }
    });
    if (error) throw error;
    if (!data?.url) throw new Error("Google sign-in link was not returned.");
    window.location.assign(data.url);
  } catch (error) {
    if (message) { message.textContent = error?.message || "Google sign-in could not start. Please try again."; message.classList.add("error"); }
    googleSignInButton.disabled = false;
  }
});


const profilePhoneInput=$("profile-phone");
const profilePhoneIntl=window.intlTelInput&&profilePhoneInput?window.intlTelInput(profilePhoneInput,{
  initialCountry:"in",
  separateDialCode:true,
  nationalMode:true,
  showSelectedDialCode:true,
  autoPlaceholder:"polite",
  utilsScript:"https://cdn.jsdelivr.net/npm/intl-tel-input@25.3.1/build/js/utils.js"
}):null;

let receiptOcrWorker;
const HANDWRITING_OCR_ENDPOINT = String(window.POCKETTRACK_HANDWRITING_OCR_ENDPOINT || '').replace(/\/$/, '');
async function tryHindiHandwritingOcr(file) {
  if (!HANDWRITING_OCR_ENDPOINT || !$('use-handwriting-ocr')?.checked) return '';
  const { data, error } = await supabase.auth.getSession();
  const accessToken = data?.session?.access_token;
  if (error || !accessToken) throw new Error('Please sign in again before using handwriting OCR.');
  const formData = new FormData();
  formData.append('file', file, file.name || 'receipt-image.jpg');
  const response = await fetch(HANDWRITING_OCR_ENDPOINT + '/ocr', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + accessToken },
    body: formData
  });
  if (!response.ok) {
    let message = 'Handwriting OCR service is temporarily unavailable.';
    try { message = (await response.json()).detail || message; } catch {}
    throw new Error(message);
  }
  const result = await response.json();
  return String(result.text || '').trim();
}
if (HANDWRITING_OCR_ENDPOINT && $('handwriting-ocr-optin-row')) {
  $('handwriting-ocr-optin-row').hidden = false;
}
const scanFieldIds = ["expense-title", "expense-amount", "expense-date", "expense-category"];
let scanFieldSnapshot = null;
let receiptPreviewUrl = null;
let receiptOriginalFile = null;
let receiptCroppedFile = null;
let receiptCropper = null;
let cropImageUrl = null;
function showReceiptPreview(file) {
  const image = $("receipt-preview");
  if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
  receiptPreviewUrl = URL.createObjectURL(file);
  image.src = receiptPreviewUrl;
  image.hidden = false;
}
function clearReceiptPreview() {
  if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
  receiptPreviewUrl = null;
  const image = $("receipt-preview");
  image.removeAttribute("src");
  image.hidden = true;
}
async function uploadExpenseReceipt(item, file) {
  if (!currentUser) throw new Error("Sign in to save the original bill securely with this expense.");
  const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${currentUser.id}/${item.id}/${Date.now()}.${extension}`;
  const { error } = await supabase.storage.from("receipt-images").upload(path, file, {
    contentType: file.type || "image/jpeg", upsert: false
  });
  if (error) throw error;
  item.receiptPath = path;
}
async function openSavedReceipt(path) {
  if (!currentUser || !path || !path.startsWith(currentUser.id + "/")) {
    showToast("This saved bill is not available for the signed-in account.", true); return;
  }
  const { data, error } = await supabase.storage.from("receipt-images").createSignedUrl(path, 60);
  if (error || !data?.signedUrl) { showToast("Could not open the saved bill: " + (error?.message || "Please try again."), true); return; }
  window.location.assign(data.signedUrl);
}
function captureScanFieldSnapshot() {
  scanFieldSnapshot = Object.fromEntries(scanFieldIds.map(id => [id, $(id).value]));
}
function restoreScanFieldSnapshot() {
  if (!scanFieldSnapshot) return;
  for (const id of scanFieldIds) $(id).value = scanFieldSnapshot[id] ?? "";
  scanFieldSnapshot = null;
}
function setScanStatus(message, isError=false, isComplete=false, isProcessing=false) {
  const status = $("scan-status");
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.classList.toggle("processing", !isError && isProcessing);
  status.classList.toggle("complete", !isError && isComplete);
}
function inferExpenseCategory(text) {
  const value = String(text || "").toLowerCase();
  if (/restaurant|cafe|food|hotel|bakery|meal|grocery|supermarket|dairy|sweet shop|pizza|burger|swiggy|zomato|domino|blinkit|zepto|fresh\s*mart|freshmart|vegetable|fruit shop|kirana|provision store/i.test(value)) return "Food";
  if (/petrol|fuel|uber|ola|taxi|cab|bus|train|metro|railway|parking|toll|rapido|irctc/i.test(value)) return "Transport";
  if (/pharmacy|medical|clinic|hospital|doctor|medicine|apollo pharmacy|1mg/i.test(value)) return "Health";
  if (/electricity|water bill|broadband|mobile recharge|internet|gas bill|jio|airtel|vi recharge/i.test(value)) return "Bills";
  if (/school|bookstore|course|tuition|college|university|exam fee/i.test(value)) return "Education";
  if (/movie|cinema|netflix|spotify|game|concert|amusement|entertainment/i.test(value)) return "Entertainment";
  if (/shopping|mall|fashion|clothing|apparel|amazon|flipkart|myntra|retail/i.test(value)) return "Shopping";
  return "Other";
}
function parseQrExpense(raw) {
  const value = String(raw || "").trim();
  let params = new URLSearchParams();
  try {
    const question = value.includes("?") ? value.slice(value.indexOf("?") + 1) : value;
    params = new URLSearchParams(question);
  } catch {}
  let merchant = params.get("pn") || params.get("name") || "";
  let amountText = params.get("am") || params.get("amount") || "";
  let note = params.get("tn") || params.get("note") || params.get("tr") || "";

  // Also support compact key=value QR payloads, e.g.
  // POCKETTRACK_RECEIPT|merchant=FreshMart|amount=550.00|currency=INR
  const pipeFields = {};
  value.split("|").slice(1).forEach(part => {
    const separator = part.indexOf("=");
    if (separator > 0) {
      const key = part.slice(0, separator).trim().toLowerCase();
      pipeFields[key] = part.slice(separator + 1).trim();
    }
  });
  merchant = merchant || pipeFields.merchant || pipeFields.payee || "";
  amountText = amountText || pipeFields.amount || pipeFields.am || "";
  note = note || pipeFields.note || pipeFields.description || pipeFields.bill || "";

  if (value.startsWith("{")) {
    try {
      const data = JSON.parse(value);
      merchant = merchant || data.merchant || data.payeeName || data.name || "";
      amountText = amountText || data.amount || data.am || "";
      note = note || data.note || data.description || "";
    } catch {}
  }
  const amount = Number(String(amountText).replace(/[^0-9.]/g, ""));
  const cleanMerchant = String(merchant || "").trim();
  const cleanNote = String(note || "").trim();
  const title = (cleanMerchant || cleanNote || "Scanned QR").slice(0,60);
  const category = inferExpenseCategory([cleanMerchant, cleanNote, params.get("pa") || "", value].join(" "));
  return { title, amount: Number.isFinite(amount) && amount > 0 ? amount : null, category, note: cleanNote };
}
function applyQrExpense(raw) {
  captureScanFieldSnapshot();
  const fields = parseQrExpense(raw);
  $("expense-title").value = fields.title;
  if (fields.amount) $("expense-amount").value = fields.amount.toFixed(2);
  $("expense-date").value = todayISO();
  $("expense-category").value = fields.category;
  const detected = [fields.amount ? "amount" : "", fields.category !== "Other" ? fields.category + " category" : "category suggestion"].filter(Boolean).join(" and ");
  setScanStatus("QR details read. " + detected + " filled where available. Please verify the merchant, amount and category before saving. No payment was initiated.");
}
function normalizeReceiptDigits(value) {
  return String(value || "").replace(/[०-९]/g, digit => "०१२३४५६७८९".indexOf(digit));
}
function inferReceiptFields(text) {
  const normalized = normalizeReceiptDigits(text).replace(/\r/g, "");
  const lines = normalized.split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const genericNames = new Set([
    "expense", "invoice", "taxinvoice", "receipt", "cashmemo", "bill", "billno",
    "billnumber", "gstin", "date", "time", "amount", "description", "qty",
    "quantity", "rate", "subtotal", "discount", "cgst", "sgst", "igst",
    "grandtotal", "total", "amountpayable", "netamount", "betterchoice",
    "bestchoice", "दिनांक", "बिलसंख्या", "रसीद", "कुलराशि", "कुलयोग"
  ]);
  const isAddressOrFooter = line =>
    /\b(?:sector|sec\.?|noida|gurgaon|ghaziabad|delhi|uttar\s*pradesh|pin\s*code|pincode|road|street|marg|market|block|plot|shop\s*no|near|opposite|address|phone|mobile|customer\s*care|thank\s*you|visit\s*again|welcome|copy)\b/i.test(line) ||
    /\b\d{6}\b/.test(line) ||
    /^(?:www\.|https?:|tel:)/i.test(line);
  const cleanTitleLine = line => line.replace(/^[^a-zअ-ह0-9]+|[^a-zअ-ह0-9&).'-]+$/gi, "").trim();
  const freshMartLine = lines.find(line => /\bfresh\s*mart\b/i.test(line));
  const title = freshMartLine ? "FreshMart" : lines.map(cleanTitleLine).find(line => {
    const key = line.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, "");
    return line.length >= 3 && line.length <= 45 &&
      /[a-zअ-ह]{2,}/i.test(line) &&
      !genericNames.has(key) &&
      !isAddressOrFooter(line) &&
      !/\b(?:better|choice|life|thank|visit|customer|copy|subtotal|grand\s*total|total|amount|payable|gst|tax|cash|change|balance|date|time)\b/i.test(line) &&
      !/^\d/.test(line);
  }) || "";
  const strongTotalLabel = /\b(?:grand\s*total|total\s*amount|amount\s*payable|net\s*amount|bill\s*total)\b|कुल\s*(?:राशि|योग)|देय\s*राशि/i;
  const plainTotalLabel = /^\s*total(?:\s+amount)?\s*[:：-]?\s*$/i;
  const amountPattern = /(?:₹|rs\.?|inr|रु\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
  const parseAmount = value => {
    if (!value) return null;
    const match = value.match(amountPattern);
    if (!match) return null;
    const number = Number(match[1].replace(/,/g, ""));
    return Number.isFinite(number) && number > 0 && number < 100000000 ? number : null;
  };
  const amountNear = index => parseAmount(lines[index]) ?? parseAmount(lines[index + 1]);
  let amount = null;
  for (let i = 0; i < lines.length; i++) {
    if (/\bsub\s*total\b/i.test(lines[i])) continue;
    if (strongTotalLabel.test(lines[i])) {
      amount = amountNear(i);
      if (amount !== null) break;
    }
  }
  if (amount === null) {
    for (let i = 0; i < lines.length; i++) {
      if (/\bsub\s*total\b/i.test(lines[i])) continue;
      if (plainTotalLabel.test(lines[i])) {
        amount = amountNear(i);
        if (amount !== null) break;
      }
    }
  }
  const labeledValue = labels => {
    for (let i = 0; i < lines.length; i++) {
      if (labels.test(lines[i])) {
        const value = amountNear(i);
        if (value !== null) return value;
      }
    }
    return null;
  };
  const subtotalValue = labeledValue(/\bsub\s*total\b/i);
  const discountValue = labeledValue(/\bdiscount\b/i);
  const taxValue = labeledValue(/\b(?:tax|cgst|sgst|igst)\b/i);
  if (subtotalValue !== null && discountValue !== null) {
    const calculated = subtotalValue - discountValue + (taxValue || 0);
    if (calculated > 0 && (amount === null || Math.abs(amount - calculated) > Math.max(1, calculated * 0.08))) {
      amount = Math.round(calculated * 100) / 100;
    }
  }
  if (amount === null) {
    const currencyMatches = [...normalized.matchAll(/(?:₹|rs\.?|inr|रु\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi)]
      .map(match => Number(match[1].replace(/,/g, "")))
      .filter(value => Number.isFinite(value) && value > 0 && value < 100000000);
    if (currencyMatches.length) amount = Math.max(...currencyMatches);
  }
  const dateMatch = normalized.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})\b/);
  let date = "";
  if (dateMatch) {
    let [, day, month, year] = dateMatch;
    if (year.length === 2) year = "20" + year;
    const candidate = new Date(Number(year), Number(month) - 1, Number(day));
    if (candidate.getFullYear() === Number(year) && candidate.getMonth() === Number(month) - 1 && candidate.getDate() === Number(day)) {
      date = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
    }
  }
  const category = inferExpenseCategory(normalized);
  return { title, amount, date, category };
}
async function prepareReceiptImageVariants(file) {
  // Keep OCR preprocessing lightweight: one correctly-sized canvas instead of
  // generating several unused grayscale/threshold variants.
  const bitmap = await createImageBitmap(file);
  try {
    const maxDimension = 2200;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: false });
    if (!context) return [file];
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return [canvas];
  } finally {
    bitmap.close?.();
  }
}
function scoreReceiptOcrResult(text, confidence) {
  const value = String(text || "").trim();
  if (!value) return -1;
  const useful = (value.match(/[A-Za-z0-9\u0900-\u097F]/g) || []).length;
  const lines = value.split(/\r?\n/).filter(line => line.trim()).length;
  const replacementMarks = (value.match(/�/g) || []).length;
  return confidence + Math.min(useful, 600) * 0.035 + Math.min(lines, 30) * 0.18 - replacementMarks * 3;
}
async function getSelectedScanImage() {
  const file = receiptCroppedFile || receiptOriginalFile || $("receipt-image").files?.[0];
  if (!file) throw new Error("Use Camera or Upload first, then choose Read receipt or Read QR image.");
  if (!file.type.startsWith("image/")) throw new Error("Please select an image file.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Please choose an image smaller than 12 MB.");
  return file;
}
function openReceiptPicker(useCamera) {
  const picker = $("receipt-image");
  picker.value = "";
  if (useCamera) picker.setAttribute("capture", "environment");
  else picker.removeAttribute("capture");
  picker.click();
}
$("camera-receipt-btn").addEventListener("click", () => openReceiptPicker(true));
$("upload-receipt-btn").addEventListener("click", () => openReceiptPicker(false));
function clearReceiptImage(message = "Selected receipt image removed. Choose Camera or Upload to add another image.") {
  restoreScanFieldSnapshot();
  $("receipt-image").value = "";
  receiptOriginalFile = null;
  receiptCroppedFile = null;
  $("receipt-file-name").textContent = "";
  clearReceiptPreview();
  $("receipt-file-row").hidden = true;
  setScanStatus("");
}
$("receipt-image").addEventListener("change", () => {
  const file = $("receipt-image").files?.[0];
  if (file) {
    receiptOriginalFile = file;
    receiptCroppedFile = null;
    $("receipt-file-name").textContent = file.name;
    showReceiptPreview(file);
    $("receipt-file-row").hidden = false;
    setScanStatus("");
  } else {
    clearReceiptImage("No image selected. Choose Camera or Upload to add a receipt.");
  }
});
$("clear-receipt-image-btn").addEventListener("click", () => clearReceiptImage());

async function openReceiptCropper() {
  const sourceFile = receiptCroppedFile || receiptOriginalFile || $("receipt-image").files?.[0];
  if (!sourceFile) { showToast("Choose a bill photo first.", true); return; }
  try {
    const { default: Cropper } = await import("https://esm.sh/cropperjs@1.6.2");
    const modal = $("receipt-crop-modal");
    const image = $("receipt-crop-image");
    if (receiptCropper) { receiptCropper.destroy(); receiptCropper = null; }
    if (cropImageUrl) URL.revokeObjectURL(cropImageUrl);
    cropImageUrl = URL.createObjectURL(sourceFile);
    image.src = cropImageUrl;
    modal.hidden = false;
    receiptCropper = new Cropper(image, {
      viewMode: 1, dragMode: "crop", autoCropArea: 0.9,
      responsive: true, background: false, movable: true,
      zoomable: true, rotatable: true, scalable: false,
      guides: true, center: true, highlight: true
    });
  } catch (error) {
    showToast("Crop tool could not load. Check your internet connection and try again.", true);
  }
}
function closeReceiptCropper() {
  if (receiptCropper) { receiptCropper.destroy(); receiptCropper = null; }
  if (cropImageUrl) { URL.revokeObjectURL(cropImageUrl); cropImageUrl = null; }
  $("receipt-crop-modal").hidden = true;
}
$("crop-receipt-btn").addEventListener("click", openReceiptCropper);
$("cancel-receipt-crop-btn").addEventListener("click", closeReceiptCropper);
$("cancel-receipt-crop-btn-bottom").addEventListener("click", closeReceiptCropper);
$("apply-receipt-crop-btn").addEventListener("click", () => {
  if (!receiptCropper) return;
  const canvas = receiptCropper.getCroppedCanvas({ maxWidth: 3000, maxHeight: 3000, imageSmoothingQuality: "high" });
  if (!canvas) { showToast("Could not crop this image. Please try again.", true); return; }
  canvas.toBlob(blob => {
    if (!blob) { showToast("Could not create the cropped image.", true); return; }
    const original = receiptOriginalFile || $("receipt-image").files?.[0];
    const name = (original?.name || "bill.jpg").replace(/\.[^.]+$/, "") + "-cropped.jpg";
    receiptCroppedFile = new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
    showReceiptPreview(receiptCroppedFile);
    $("receipt-file-name").textContent = name + " · cropped for reading";
    setScanStatus("Cropped image is ready. OCR, QR reading, and Saved Bills will use this cropped image.");
    closeReceiptCropper();
  }, "image/jpeg", 0.92);
});

$("scan-receipt-btn").addEventListener("click", async () => {
  const button = $("scan-receipt-btn");
  button.disabled = true;
  try {
    const file = await getSelectedScanImage();
    setScanStatus("Reading receipt text…", false, false, true);
    if (!receiptOcrWorker) {
      const { createWorker } = await import("https://esm.sh/tesseract.js@6");
      receiptOcrWorker = await createWorker("eng+hin");
    }
    const imageVariants = await prepareReceiptImageVariants(file);
    let bestResult = { text: "", confidence: 0, score: -1 };
    // Handwritten receipts often have irregular spacing and table layouts.
    // Retry with sparse-text segmentation when the first pass is weak or misses key fields.
    const pageModes = ["6", "11"];
    for (let attempt = 0; attempt < pageModes.length; attempt++) {
      setScanStatus(attempt === 0 ? "Reading receipt text…" : "Trying another text layout…", false, false, true);
      await receiptOcrWorker.setParameters({
        tessedit_pageseg_mode: pageModes[attempt],
        preserve_interword_spaces: "1"
      });
      const recognition = await receiptOcrWorker.recognize(imageVariants[0]);
      const candidateText = String(recognition.data.text || "").trim();
      const candidateConfidence = Number(recognition.data.confidence) || 0;
      const candidateFields = inferReceiptFields(candidateText);
      const fieldBonus = (candidateFields.title ? 18 : 0) + (candidateFields.amount ? 24 : 0) + (candidateFields.date ? 8 : 0);
      const candidateScore = scoreReceiptOcrResult(candidateText, candidateConfidence) + fieldBonus;
      if (candidateScore > bestResult.score) {
        bestResult = { text: candidateText, confidence: candidateConfidence, score: candidateScore };
      }
      if (candidateFields.title && candidateFields.amount && candidateConfidence >= 65) break;
    }
    const tesseractText = bestResult.text;
    if (!tesseractText) throw new Error('No readable text found. Try a clearer, well-lit image with the full receipt visible.');
    captureScanFieldSnapshot();
    const fields = inferReceiptFields(tesseractText);
    if (fields.title) $("expense-title").value = fields.title.slice(0,60);
    if (fields.amount) $("expense-amount").value = fields.amount;
    if (fields.date && fields.date <= todayISO()) $("expense-date").value = fields.date;
    $("expense-category").value = fields.category;
    const found = [fields.title && "name", fields.amount && "amount", fields.date && "date"].filter(Boolean);
    const confidenceNote = bestResult.confidence >= 75
      ? 'Recognition confidence looks reasonable.'
      : 'Recognition confidence is low, so check the text carefully.';
    setScanStatus(found.length ? 'Read ' + found.join(', ') + '. ' + confidenceNote + ' Please review every field; OCR can make mistakes.' : 'Text was read, but key fields need manual entry. ' + confidenceNote + ' Please review the note.', false, true);
  } catch (error) {
    setScanStatus(error.message || "Receipt scan failed. Please try another image.", true);
  } finally {
    button.disabled = false;
  }
});
let qrCameraStream = null;
let qrCameraFrame = null;
async function loadQrDecoder() {
  const { default: jsQR } = await import("https://esm.sh/jsqr@1.4.0");
  return jsQR;
}
function stopQrCamera() {
  if (qrCameraFrame) cancelAnimationFrame(qrCameraFrame);
  qrCameraFrame = null;
  if (qrCameraStream) qrCameraStream.getTracks().forEach(track => track.stop());
  qrCameraStream = null;
  const video = $("qr-camera-video");
  if (video) { video.pause(); video.srcObject = null; }
  $("qr-camera-panel").hidden = true;
  $("stop-qr-camera-btn").hidden = true;
  $("start-qr-camera-btn").disabled = false;
}
$("scan-qr-btn").addEventListener("click", async () => {
  const button = $("scan-qr-btn");
  button.disabled = true;
  try {
    const file = await getSelectedScanImage();
    setScanStatus("Reading QR code from image…");
    const jsQR = await loadQrDecoder();
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    const decoded = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    bitmap.close?.();
    if (!decoded?.data) throw new Error("No QR code found. Try a sharper image with the full QR visible.");
    applyQrExpense(decoded.data);
  } catch (error) {
    setScanStatus(error.message || "QR scan failed. Please try another image.", true);
  } finally {
    button.disabled = false;
  }
});
$("start-qr-camera-btn").addEventListener("click", async () => {
  const button = $("start-qr-camera-btn");
  button.disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Live camera scanning is not available in this browser. Use the image upload option instead.");
    setScanStatus("Requesting camera permission…");
    const jsQR = await loadQrDecoder();
    qrCameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    const video = $("qr-camera-video");
    video.srcObject = qrCameraStream;
    $("qr-camera-panel").hidden = false;
    $("stop-qr-camera-btn").hidden = false;
    await video.play();
    setScanStatus("Camera is ready. Hold the QR code inside the camera view.");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const scanFrame = async () => {
      if (!qrCameraStream || video.readyState < 2) { qrCameraFrame = requestAnimationFrame(scanFrame); return; }
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const decoded = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (decoded?.data) {
        // Wait for the camera still image to be created before exposing the
        // scanned expense fields, so Save expense cannot race the receipt capture.
        qrCameraFrame = null;
        try {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
          if (!blob) throw new Error("Could not capture the QR bill image. Please scan again.");
          const file = new File([blob], "qr-camera-scan-" + Date.now() + ".jpg", {
            type: "image/jpeg", lastModified: Date.now()
          });
          receiptOriginalFile = file;
          receiptCroppedFile = null;
          $("receipt-file-name").textContent = "QR camera capture.jpg";
          showReceiptPreview(file);
          $("receipt-file-row").hidden = false;
          stopQrCamera();
          applyQrExpense(decoded.data);
          setScanStatus("QR scanned and bill image attached. Save expense to store it in Saved Bills.", false, true);
        } catch (error) {
          stopQrCamera();
          setScanStatus(error.message || "Could not capture the QR bill image. Please scan again.", true);
        }
        return;
      }
      qrCameraFrame = requestAnimationFrame(scanFrame);
    };
    qrCameraFrame = requestAnimationFrame(scanFrame);
  } catch (error) {
    stopQrCamera();
    setScanStatus(error.message || "Could not start the camera. Check browser camera permission.", true);
  } finally {
    button.disabled = false;
  }
});
$("stop-qr-camera-btn").addEventListener("click", () => {
  stopQrCamera();
  setScanStatus("QR camera stopped.");
});
window.addEventListener("pagehide", stopQrCamera);

function showToast(message, isError=false) {
  const toast=$("toast"); toast.textContent=message; toast.classList.toggle("error",isError); toast.classList.add("show");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast.classList.remove("show"),2800);
}
function persist() {
  if (!saveExpenses(expenses, currentUser?.id || "guest")) showToast("Could not save. Browser storage may be full.",true);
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
  let limit = Number(currentUser ? cloudBudgets[month] : localStorage.getItem("pockettrack-budget-" + month)) || 0;
  $("budget-amount").value = limit || "";
  $("budget-spent").textContent = formatMoney(spent);
  const remaining = limit - spent;
  $("budget-remaining").textContent = limit ? (remaining >= 0 ? formatMoney(remaining) + " remaining" : formatMoney(Math.abs(remaining)) + " over budget") : "Set a monthly limit";
  const progress = limit ? Math.min(spent / limit * 100, 100) : 0;
  $("budget-progress").style.width = progress + "%";
  $("budget-progress").classList.toggle("over-budget", limit > 0 && spent > limit);
  $("budget-caption").textContent = limit ? (spent > limit ? "You have crossed your monthly budget." : progress.toFixed(0) + "% of your monthly budget used.") : "Add a monthly limit to track your spending.";
}
function render() { renderDashboard(); renderExpenses(); renderSavedReceipts(); renderBudget(); }
function askSavedBillDelete() {
  const modal = $("saved-bill-delete-modal");
  return new Promise(resolve => {
    const finish = accepted => {
      modal.hidden = true;
      $("saved-bill-delete-ok").removeEventListener("click", onOk);
      $("saved-bill-delete-cancel").removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKeydown);
      resolve(accepted);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = event => { if (event.target === modal) finish(false); };
    const onKeydown = event => { if (event.key === "Escape") finish(false); };
    $("saved-bill-delete-ok").addEventListener("click", onOk);
    $("saved-bill-delete-cancel").addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKeydown);
    modal.hidden = false;
    $("saved-bill-delete-cancel").focus();
  });
}

function askExpenseDelete(item) {
  const modal = $("expense-delete-modal");
  $("expense-delete-title").textContent = "Delete expense?";
  $("expense-delete-description").textContent = `Delete “${item.title}”? This removes the expense and its linked saved bill photo. This cannot be undone.`;
  return new Promise(resolve => {
    const finish = accepted => {
      modal.hidden = true;
      $("expense-delete-ok").removeEventListener("click", onOk);
      $("expense-delete-cancel").removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKeydown);
      resolve(accepted);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = event => { if (event.target === modal) finish(false); };
    const onKeydown = event => { if (event.key === "Escape") finish(false); };
    $("expense-delete-ok").addEventListener("click", onOk);
    $("expense-delete-cancel").addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKeydown);
    modal.hidden = false;
    $("expense-delete-cancel").focus();
  });
}
function openExpenseDetails(item) {
  if (!item) return;
  $("expense-detail-title").textContent = item.title || "Expense details";
  $("expense-detail-content").innerHTML = `<div class="expense-detail-grid"><div><small>Amount</small><strong>${formatMoney(item.amount)}</strong></div><div><small>Category</small><strong>${safeText(item.category || "—")}</strong></div><div><small>Date</small><strong>${dateLabel(item.date)}</strong></div><div class="expense-detail-note"><small>Note</small><p>${item.note ? safeText(item.note) : "No note added."}</p></div></div>`;
  $("expense-detail-modal").hidden = false;
  $("expense-detail-close").focus();
}
function renderSavedReceipts() {
  const list = $("saved-receipts-list");
  // Show each expense separately, even if two expenses happen to reference one uploaded image.
  const saved = [...expenses].filter(item => item.receiptPath).sort((a,b) => b.date.localeCompare(a.date));
  $("saved-receipts-count").textContent = `${saved.length} saved bill${saved.length === 1 ? "" : "s"}`;
  if (!saved.length) {
    list.innerHTML = '<div class="empty-state compact"><strong>No saved bills yet</strong><p>Take or upload a bill photo, then save its expense to keep the original here.</p></div>';
    return;
  }
  list.innerHTML = saved.map(item => `<div class="saved-receipt-item"><span class="saved-receipt-icon" aria-hidden="true">▤</span><span class="saved-receipt-copy"><strong>${safeText(item.title)}</strong><small>${dateLabel(item.date)} · <b>${formatMoney(item.amount)}</b></small></span><div class="saved-receipt-actions"><button class="saved-receipt-view" type="button" data-receipt-id="${safeText(item.id)}">View original</button><button class="saved-receipt-delete" type="button" data-delete-receipt-id="${safeText(item.id)}">Delete</button></div></div>`).join("");
}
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
  scanFieldSnapshot = null;
  form.reset(); editingId=null; $("expense-id").value=""; $("expense-date").value=todayISO();
  $("receipt-image").value = ""; receiptOriginalFile = null; receiptCroppedFile = null; $("receipt-file-name").textContent = ""; $("receipt-file-row").hidden = true; clearReceiptPreview(); setScanStatus("");
  $("form-title").textContent="Add an expense"; $("save-expense").textContent="Save expense"; $("cancel-edit").style.display="none"; clearErrors();
}
function startEdit(id) {
  const item=expenses.find(expense=>expense.id===id); if(!item)return;
  editingId=id; $("expense-id").value=id; $("expense-title").value=item.title; $("expense-amount").value=item.amount;
  $("expense-date").value=item.date; $("expense-category").value=item.category; $("expense-note").value=item.note||"";
  $("form-title").textContent="Edit expense"; $("save-expense").textContent="Update expense"; $("cancel-edit").style.display="block";
  clearErrors(); $("form-panel").scrollIntoView({behavior:"smooth",block:"center"}); $("expense-title").focus();
}
async function syncCreate() {
  if (!currentUser) return;
  try {
    await syncCloudExpenses(supabase, expenses, currentUser.id);
    showToast("Expense saved and synced to your account.");
  } catch (error) {
    showToast("Saved on this device; cloud sync failed: " + error.message, true);
  }
}
async function syncUpdate() {
  if (!currentUser) return;
  try {
    await syncCloudExpenses(supabase, expenses, currentUser.id);
    showToast("Your changes are synced to the cloud.");
  } catch (error) {
    showToast("Changes saved on this device; cloud sync failed: " + error.message, true);
  }
}
form.addEventListener("submit",async event=>{
  event.preventDefault();
  const values={title:$("expense-title").value.trim(),amount:Number($("expense-amount").value),date:$("expense-date").value,category:$("expense-category").value,note:$("expense-note").value.trim()};
  if(!validate(values)){showToast("Please fix the highlighted fields.",true);return;}
  const selectedReceipt = receiptCroppedFile || receiptOriginalFile || $("receipt-image").files?.[0] || null;
  if (selectedReceipt && !currentUser) { showToast("Sign in before saving an original bill to your private Saved Bills folder.", true); return; }
  if(editingId){
    const index=expenses.findIndex(item=>item.id===editingId);
    if(index<0)return;
    expenses[index]={...expenses[index],...values};
    const updated=expenses[index];
    try { if (selectedReceipt) await uploadExpenseReceipt(updated, selectedReceipt); }
    catch (error) { showToast("Could not save the original bill. Expense was not updated: " + error.message, true); return; }
    persist(); render(); resetForm(); await syncUpdate(updated);
  } else {
    const item={id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),...values,createdAt:Date.now()};
    try { if (selectedReceipt) await uploadExpenseReceipt(item, selectedReceipt); }
    catch (error) { showToast("Could not save the original bill. Expense was not saved: " + error.message, true); return; }
    expenses.push(item); persist(); render(); resetForm(); showToast("Expense added."); await syncCreate(item);
  }
});
$("saved-receipts-list").addEventListener("click", async event => {
  const viewButton = event.target.closest("button[data-receipt-id]");
  if (viewButton) {
    const viewItem = expenses.find(expense => expense.id === viewButton.dataset.receiptId);
    if (viewItem?.receiptPath) openSavedReceipt(viewItem.receiptPath);
    return;
  }
  const deleteButton = event.target.closest("button[data-delete-receipt-id]");
  if (!deleteButton) return;
  const item = expenses.find(expense => expense.id === deleteButton.dataset.deleteReceiptId);
  const path = item?.receiptPath;
  if (!item || !currentUser || !path || !path.startsWith(currentUser.id + "/")) { showToast("This saved bill is not available for the signed-in account.", true); return; }
  if (!await askSavedBillDelete()) return;
  deleteButton.disabled = true;
  // Keep the shared image while any other expense still references it.
  const usedElsewhere = expenses.some(expense => expense.id !== item.id && expense.receiptPath === path);
  if (!usedElsewhere) {
    const { error } = await supabase.storage.from("receipt-images").remove([path]);
    if (error) { deleteButton.disabled = false; showToast("Could not delete the saved bill: " + error.message, true); return; }
  }
  expenses = expenses.map(expense => expense.id === item.id ? {...expense, receiptPath: null} : expense);
  persist(); render();
  await syncUpdate();
  showToast("Saved bill deleted. Other saved bills and the expense itself are still available.");
});
$("expense-rows").addEventListener("click",async event=>{
  const button=event.target.closest("button[data-action]");
  if (!button) {
    const row=event.target.closest("tr[data-expense-detail]");
    if (row) openExpenseDetails(expenses.find(expense=>expense.id===row.dataset.expenseDetail));
    return;
  }
  const id=button.dataset.id;
  if(button.dataset.action==="edit")startEdit(id);
  if(button.dataset.action==="delete"){
    const item=expenses.find(expense=>expense.id===id); if(!item)return;
    if(!await askExpenseDelete(item))return;
    if (currentUser && item.receiptPath) {
      const { error: receiptDeleteError } = await supabase.storage.from("receipt-images").remove([item.receiptPath]);
      if (receiptDeleteError) showToast("Expense will be deleted, but its saved bill could not be removed: " + receiptDeleteError.message, true);
    }
    expenses=expenses.filter(expense=>expense.id!==id); persist(); render();
    if(editingId===id)resetForm();
    if(currentUser){try{await syncCloudExpenses(supabase, expenses, currentUser.id);showToast("Expense deleted and synced.");}catch(error){showToast("Deleted locally; cloud sync failed: "+error.message,true);}}
    else showToast("Expense deleted.");
  }
});
$("new-expense-btn").addEventListener("click",()=>{resetForm();$("form-panel").scrollIntoView({behavior:"smooth",block:"center"});$("expense-title").focus();});

$("cancel-edit").addEventListener("click",resetForm);
monthFilter.addEventListener("change",async()=>{if(currentUser){try{const budgets=await loadCloudBudgets(supabase,currentUser.id);cloudBudgets=budgets;}catch(error){showToast("Could not load cloud budget: "+error.message,true);}}renderDashboard();renderBudget();});
$("budget-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const amount=Number($("budget-amount").value), month=monthFilter.value;
  if(!Number.isFinite(amount)||amount<=0||amount>100000000){showToast("Enter a valid monthly budget.",true);return;}
  const button=$("budget-form").querySelector("button[type=submit]");
  button.disabled=true;
  try {
    if(currentUser){
      await saveCloudBudget(supabase,currentUser.id,month,amount);
      cloudBudgets[month]=amount;
      $("budget-hint").textContent="Saved to your account cloud. It will follow you across devices.";
    } else {
      localStorage.setItem("pockettrack-budget-"+month,String(amount));
      $("budget-hint").textContent="Saved on this browser. Sign in to sync budgets across devices.";
    }
    renderBudget();showToast(currentUser?"Monthly budget saved to cloud.":"Monthly budget saved on this device.");
  } catch(error){showToast("Budget could not be saved: "+error.message,true);}
  finally{button.disabled=false;}
});
$("export-pdf-btn").addEventListener("click",()=>{
  const query=searchInput.value.trim().toLowerCase(),category=categoryFilter.value,month=monthFilter.value;
  const rows=expenses.filter(item=>item.date.startsWith(month)&&(category==="all"||item.category===category)&&(item.title+" "+(item.note||"")).toLowerCase().includes(query)).sort((a,b)=>a.date.localeCompare(b.date));
  if(!rows.length){showToast("There are no matching expenses to export.",true);return;}
  const esc=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const total=rows.reduce((sum,item)=>sum+Number(item.amount||0),0);
  const body=rows.map(item=>"<tr><td>"+esc(item.date)+"</td><td>"+esc(item.title)+"</td><td>"+esc(item.category)+"</td><td class='amount'>INR "+Number(item.amount||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})+"</td><td>"+esc(item.note||"—")+"</td></tr>").join("");
  const win=window.open("","_blank");
  if(!win){showToast("Allow pop-ups to create your PDF report.",true);return;}
  const report="<!doctype html><html lang='en'><head><meta charset='utf-8'><title>PocketTrack Expense Report</title><style>*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17233d;margin:32px;font-size:12px}header{border-bottom:3px solid #5b5ce2;padding-bottom:16px;margin-bottom:20px}h1{font-size:25px;margin:0 0 5px;color:#3436a5}p{color:#64748b;margin:4px 0}.summary{display:flex;gap:12px;margin:18px 0}.metric{border:1px solid #dbe2ef;border-radius:9px;padding:12px;flex:1}.metric strong{display:block;font-size:18px;margin-top:5px;color:#202b45}table{width:100%;border-collapse:collapse;margin-top:18px}th{background:#eef0ff;color:#30336f;text-align:left}th,td{padding:9px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}.amount{text-align:right;white-space:nowrap;font-weight:700}.foot{margin-top:22px;color:#64748b;font-size:10px}@page{size:A4;margin:14mm}@media print{body{margin:0}}</style></head><body><header><h1>PocketTrack</h1><p>Expense Report · "+esc(month)+"</p><p>Generated on "+new Date().toLocaleDateString("en-IN")+"</p></header><section class='summary'><div class='metric'>TOTAL EXPENSES<strong>"+rows.length+"</strong></div><div class='metric'>TOTAL SPENDING<strong>INR "+total.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})+"</strong></div></section><table><thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Amount</th><th>Note</th></tr></thead><tbody>"+body+"</tbody></table><p class='foot'>Generated by PocketTrack · Track · Plan · Grow</p><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300));</script></body></html>";
  win.document.open();win.document.write(report);win.document.close();
  showToast("Expense report opened. Choose Save as PDF in the print dialog.");
});
searchInput.addEventListener("input",renderExpenses);
categoryFilter.addEventListener("change",renderExpenses);
$("today-label").textContent=new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).toUpperCase();
monthFilter.value=monthISO(); $("expense-date").value=todayISO();
CATEGORIES.forEach(category=>{const option=document.createElement("option");option.value=category;option.textContent=category;categoryFilter.append(option);});
$("cancel-edit").style.display="none";
const themeSelect = $("theme-select");
const savedTheme = (() => { try { return localStorage.getItem("pockettrack-theme") || "light"; } catch { return "light"; } })();
function applyTheme(theme) {
  const allowed = ["light","dark","purple","ocean","forest","cosmic","starlight","sunset"];
  const selected = allowed.includes(theme) ? theme : "light";
  document.body.dataset.theme = selected;
  themeSelect.value = selected;
  try { localStorage.setItem("pockettrack-theme", selected); } catch {}
}
themeSelect.addEventListener("change", () => applyTheme(themeSelect.value));
applyTheme(savedTheme);

render();


// Supabase account session and per-user cloud data.
initAuth({
  onLogin: async user => {
    currentUser = user;
    let cloudItems = await loadCloudExpenses(supabase, user.id);
    if (!cloudItems.length) {
      // Import any expenses created before account sign-in, once, into this account.
      const legacyItems = getExpenses("guest");
      if (legacyItems.length) {
        await syncCloudExpenses(supabase, legacyItems, user.id);
        cloudItems = legacyItems;
      }
    }
    expenses = cloudItems;
    cloudBudgets = await loadCloudBudgets(supabase,user.id);
    saveExpenses(expenses, user.id);
    render();
    const metadata=user.user_metadata||{};
    $("profile-name").value=metadata.full_name||metadata.name||"";
    $("profile-dob").value=metadata.date_of_birth||"";
    $("profile-country").value=metadata.country||"";
    $("profile-state").value=metadata.state||"";
    $("profile-pin-code").value=metadata.pin_code||"";
    if(profilePhoneIntl) profilePhoneIntl.setNumber(metadata.phone_number||""); else $("profile-phone").value=metadata.phone_number||"";
    await refreshProfileAvatar(user);
    $("budget-hint").textContent="Saved to your account cloud. It will follow you across devices.";
    showToast("Welcome to PocketTrack. Your account is connected.");
  },
  onLogout: async () => {
    // Keep the in-memory snapshot intact while signed out. Cloud data is reloaded for the next authenticated user.
    currentUser = null;
  }
});


// Mobile navigation: desktop sidebar remains unchanged.
const appShell=document.querySelector(".app-shell");
const mobileMenuButton=$("mobile-menu-toggle");
function closeMobileMenu(){
  appShell.classList.remove("mobile-nav-open");
  mobileMenuButton.setAttribute("aria-expanded","false");
  mobileMenuButton.setAttribute("aria-label","Open navigation menu");
}
mobileMenuButton.addEventListener("click",()=>{
  const open=appShell.classList.toggle("mobile-nav-open");
  mobileMenuButton.setAttribute("aria-expanded",String(open));
  mobileMenuButton.setAttribute("aria-label",open?"Close navigation menu":"Open navigation menu");
});
document.querySelectorAll("#app-sidebar .nav-link").forEach(link=>link.addEventListener("click",closeMobileMenu));
document.addEventListener("keydown",event=>{if(event.key==="Escape")closeMobileMenu();});

// Close mobile navigation with a horizontal swipe in either direction.
const sidebarElement=$("app-sidebar");
let menuGestureStart=null;
document.addEventListener("pointerdown",event=>{
  if(!appShell.classList.contains("mobile-nav-open"))return;
  if(!sidebarElement.contains(event.target)&&!mobileMenuButton.contains(event.target))return;
  menuGestureStart={x:event.clientX,y:event.clientY};
},{passive:true});
document.addEventListener("pointerup",event=>{
  if(!menuGestureStart)return;
  const dx=event.clientX-menuGestureStart.x;
  const dy=event.clientY-menuGestureStart.y;
  menuGestureStart=null;
  if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.2)closeMobileMenu();
},{passive:true});
document.addEventListener("pointercancel",()=>{menuGestureStart=null;},{passive:true});
document.addEventListener("click",event=>{
  if(!appShell.classList.contains("mobile-nav-open"))return;
  if(sidebarElement.contains(event.target)||mobileMenuButton.contains(event.target))return;
  closeMobileMenu();
});

// Private profile image stored in the user's own Supabase Storage folder.
function initials(name){
  return (name||"PT").trim().split(/\\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()||"").join("")||"PT";
}
let profileCroppedFile=null;
let profileCropper=null;
let profileCropImageUrl=null;
async function refreshProfileAvatar(user){
  const name=user?.user_metadata?.full_name||user?.user_metadata?.name||"Account";
  $("topbar-user-name").textContent=name;
  $("topbar-avatar").textContent=initials(name);
  $("profile-photo-preview").textContent=initials(name);
  const path=user?.user_metadata?.avatar_path;
  if(!path)return;
  const {data,error}=await supabase.storage.from("profile-photos").createSignedUrl(path,3600);
  if(error){console.warn("Could not load profile photo:",error.message);return;}
  const url=data?.signedUrl;
  if(!url)return;
  $("topbar-avatar").innerHTML="";
  const topImage=document.createElement("img");topImage.src=url;topImage.alt="Profile photo";$("topbar-avatar").append(topImage);
  $("profile-photo-preview").innerHTML="";
  const previewImage=document.createElement("img");previewImage.src=url;previewImage.alt="Profile photo preview";$("profile-photo-preview").append(previewImage);
}
async function openProfileCropper(){
  const file=$("profile-photo-input").files?.[0];
  const status=$("profile-photo-status");
  if(!file){status.textContent="Choose a photo before cropping.";status.className="profile-photo-status error";return;}
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){status.textContent="Choose a JPG, PNG or WebP image.";status.className="profile-photo-status error";return;}
  try{
    const {default:Cropper}=await import("https://esm.sh/cropperjs@1.6.2");
    if(profileCropper){profileCropper.destroy();profileCropper=null;}
    if(profileCropImageUrl)URL.revokeObjectURL(profileCropImageUrl);
    profileCropImageUrl=URL.createObjectURL(file);
    const image=$("profile-crop-image");
    image.src=profileCropImageUrl;
    $("profile-crop-modal").hidden=false;
    profileCropper=new Cropper(image,{aspectRatio:1,viewMode:1,dragMode:"move",autoCropArea:.88,responsive:true,background:false,movable:true,zoomable:true,zoomOnWheel:true,rotatable:true,scalable:false,guides:true,center:true,highlight:true,checkOrientation:true});
  }catch(error){status.textContent="Crop tool could not load. Check your internet connection and try again.";status.className="profile-photo-status error";}
}
function closeProfileCropper(){
  if(profileCropper){profileCropper.destroy();profileCropper=null;}
  if(profileCropImageUrl){URL.revokeObjectURL(profileCropImageUrl);profileCropImageUrl=null;}
  $("profile-crop-modal").hidden=true;
}
$("crop-profile-photo-btn").addEventListener("click",openProfileCropper);
$("cancel-profile-crop-btn").addEventListener("click",closeProfileCropper);
$("cancel-profile-crop-btn-bottom").addEventListener("click",closeProfileCropper);
$("apply-profile-crop-btn").addEventListener("click",()=>{
  if(!profileCropper)return;
  const canvas=profileCropper.getCroppedCanvas({width:512,height:512,fillColor:"#fff",imageSmoothingEnabled:true,imageSmoothingQuality:"high"});
  if(!canvas){$("profile-photo-status").textContent="Could not crop this photo. Please try again.";return;}
  canvas.toBlob(blob=>{
    if(!blob){$("profile-photo-status").textContent="Could not create the cropped photo.";return;}
    profileCroppedFile=new File([blob],"profile-photo-cropped.jpg",{type:"image/jpeg",lastModified:Date.now()});
    const preview=$("profile-photo-preview");
    preview.innerHTML="";
    const img=document.createElement("img");img.src=URL.createObjectURL(profileCroppedFile);img.alt="Cropped profile photo preview";preview.append(img);
    $("profile-photo-status").className="profile-photo-status";
    $("profile-photo-status").textContent="Crop ready. Upload photo to save it.";
    closeProfileCropper();
  },"image/jpeg",.92);
});
$("profile-photo-input").addEventListener("change",()=>{
  profileCroppedFile=null;
  const file=$("profile-photo-input").files?.[0];
   $("profile-photo-actions").hidden=!file;
  if(file){$("profile-photo-status").className="profile-photo-status";$("profile-photo-status").textContent="Photo selected. Crop it to adjust the framing, then upload.";}else{$("profile-photo-status").textContent="";}
});
$("upload-profile-photo").addEventListener("click",async()=>{
  const file=profileCroppedFile||$("profile-photo-input").files?.[0];
  const status=$("profile-photo-status");
  status.className="profile-photo-status";
  if(!currentUser){status.textContent="Please sign in again to upload a photo.";status.classList.add("error");return;}
  if(!file){status.textContent="Choose a photo first.";status.classList.add("error");return;}
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){status.textContent="Choose a JPG, PNG or WebP image.";status.classList.add("error");return;}
  if(file.size>3*1024*1024){status.textContent="Choose an image smaller than 3 MB.";status.classList.add("error");return;}
  const button=$("upload-profile-photo");button.disabled=true;status.textContent="Uploading securely…";
  try{
    const extension=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
    const path=currentUser.id+"/avatar."+extension;
    const {error:uploadError}=await supabase.storage.from("profile-photos").upload(path,file,{upsert:true,contentType:file.type,cacheControl:"3600"});
    if(uploadError)throw uploadError;
    const {error:updateError}=await supabase.auth.updateUser({data:{avatar_path:path}});
    if(updateError)throw updateError;
    const {data:sessionData}=await supabase.auth.getUser();
    await refreshProfileAvatar(sessionData.user||currentUser);
    $("profile-photo-input").value="";
    $("profile-photo-actions").hidden=true;
    profileCroppedFile=null;
    status.textContent="Profile photo saved to your account.";
  }catch(error){status.textContent=error.message||"Photo upload failed.";status.classList.add("error");}
  finally{button.disabled=false;}
});
// Account settings: profile, password, logout and secure server-side deletion.
function setSettingsStatus(message, kind="success") {
  const node=$("settings-status");node.textContent=message;node.className="settings-status "+kind;
}
function setProfileSaveStatus(message,kind="success"){
  const node=$("profile-save-status");
  if(node){node.textContent=message;node.className="settings-status "+kind;}
  setSettingsStatus(message,kind);
}
$("profile-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=$("profile-form");
  const saveButton=form.querySelector('button[type="submit"]');
  const fullName=$("profile-name").value.trim();
  const dateOfBirth=$("profile-dob").value;
  const country=$("profile-country").value.trim();
  const state=$("profile-state").value.trim();
  const pinCode=$("profile-pin-code").value.trim();
  const rawPhone=$("profile-phone").value.trim();
  setProfileSaveStatus("Saving profile…","success");
  if(rawPhone&&profilePhoneIntl&&window.intlTelInputUtils&&!profilePhoneIntl.isValidNumber()){
    setProfileSaveStatus("Please enter a valid phone number for the selected country code.","error");return;
  }
  let phoneNumber="";
  if(rawPhone&&profilePhoneIntl){
    const pluginNumber=profilePhoneIntl.getNumber();
    const digits=rawPhone.replace(/\\D/g,"").replace(/^0+/,"");
    const dialCode=String(profilePhoneIntl.getSelectedCountryData()?.dialCode||"");
    phoneNumber=pluginNumber&&/^\\+[1-9]\\d{6,14}$/.test(pluginNumber)
      ?pluginNumber
      :(rawPhone.startsWith("+")?"+"+rawPhone.replace(/\\D/g,""):(dialCode&&digits?"+"+dialCode+digits:rawPhone));
  }else if(rawPhone){
    phoneNumber=rawPhone.startsWith("+")?"+"+rawPhone.replace(/\\D/g,""):rawPhone;
  }
  if(fullName.length<2){setProfileSaveStatus("Please enter at least 2 characters for your name.","error");return;}
  const originalLabel=saveButton.textContent;
  saveButton.disabled=true;saveButton.textContent="Saving…";
  try{
    const {data,error}=await supabase.auth.updateUser({data:{
      full_name:fullName,date_of_birth:dateOfBirth,country,state,pin_code:pinCode,phone_number:phoneNumber
    }});
    if(error)throw error;
    const savedUser=data?.user;
    if(!savedUser)throw new Error("No saved account data was returned. Please sign in again and retry.");
    const saved=savedUser.user_metadata||{};
    const expected={full_name:fullName,date_of_birth:dateOfBirth,country,state,pin_code:pinCode,phone_number:phoneNumber};
    for(const [key,value] of Object.entries(expected)){
      if((saved[key]||"")!==value)throw new Error("The server did not confirm saving "+key.replaceAll("_"," ")+". Please try again.");
    }
    currentUser=savedUser;
    if(profilePhoneIntl)profilePhoneIntl.setNumber(saved.phone_number||"");
    await refreshProfileAvatar(savedUser);
    setProfileSaveStatus("Profile saved successfully. Refresh to verify.","success");
  }catch(error){
    setProfileSaveStatus(error?.message||"Profile could not be saved. Please try again.","error");
  }finally{
    saveButton.disabled=false;saveButton.textContent=originalLabel;
  }
});
$("password-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const oldPassword=$("old-password").value;
  const password=$("new-password").value, confirm=$("confirm-new-password").value;
  if(!currentUser?.email){setSettingsStatus("Please sign in with your email account to change its password.","error");return;}
  if(password.length<8){setSettingsStatus("Use at least 8 characters for your new password.","error");return;}
  if(password!==confirm){setSettingsStatus("The new passwords do not match.","error");return;}
  if(password===oldPassword){setSettingsStatus("Choose a new password different from your old password.","error");return;}
  const {error:verifyError}=await supabase.auth.signInWithPassword({email:currentUser.email,password:oldPassword});
  if(verifyError){setSettingsStatus("Old password could not be verified. Please check it and try again.","error");return;}
  const {error}=await supabase.auth.updateUser({password});
  if(error){setSettingsStatus(error.message,"error");return;}
  $("password-form").reset();setSettingsStatus("Your password has been updated.");
});
$("settings-signout-btn").addEventListener("click",()=>$("signout-btn").click());
$("delete-account-btn").addEventListener("click",async()=>{
  if(!currentUser){setSettingsStatus("Please sign in before deleting your account.","error");return;}
  const accepted=confirm("Permanently delete your PocketTrack account? Your cloud expenses, budgets and profile photo will also be deleted. This cannot be undone. No confirmation email will be sent.");
  if(!accepted)return;
  const button=$("delete-account-btn");button.disabled=true;
  setSettingsStatus("Deleting your account and associated cloud data…","info");
  try{
    const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
    if(sessionError)throw sessionError;
    const accessToken=sessionData?.session?.access_token;
    if(!accessToken)throw new Error("Your login session is not active. Please sign in again.");
    const {data,error}=await supabase.functions.invoke("delete-account",{
      method:"POST",
      headers:{Authorization:"Bearer "+accessToken}
    });
    if(error)throw error;
    if(!data?.success)throw new Error(data?.error||"Account deletion could not be completed.");
    setSettingsStatus("Your account and cloud data have been deleted. Signing out…");
    await supabase.auth.signOut({scope:"local"});
    window.location.reload();
  }catch(error){
    setSettingsStatus(error.message||"Account deletion failed. Please try again later.","error");
    button.disabled=false;
  }
});

// Keep dashboard sections and the Saved Bills vault in-app.
document.querySelectorAll('.sidebar a[href^="#"]').forEach(link=>link.addEventListener("click",()=>{
  const target=link.getAttribute("href").slice(1);
  const isSettings=target==="settings";
  const isSavedBills=target==="saved-bills";
  $("settings").hidden=!isSettings;
  $("saved-bills").hidden=!isSavedBills;
  $("dashboard").hidden=isSettings||isSavedBills;
  $("expenses").hidden=isSettings||isSavedBills;
  document.querySelectorAll(".sidebar .nav-link").forEach(item=>item.classList.toggle("active",item===link));
  if(!isSettings&&!isSavedBills){
    document.getElementById(target)?.scrollIntoView({behavior:"smooth",block:"start"});
  }
}));

$("expense-rows").addEventListener("keydown", event => {
  const row=event.target.closest("tr[data-expense-detail]");
  if (row && (event.key==="Enter" || event.key===" ")) { event.preventDefault(); openExpenseDetails(expenses.find(expense=>expense.id===row.dataset.expenseDetail)); }
});
$("expense-detail-close").addEventListener("click",()=>{$("expense-detail-modal").hidden=true;});
$("expense-detail-modal").addEventListener("click",event=>{if(event.target===$("expense-detail-modal"))$("expense-detail-modal").hidden=true;});
document.addEventListener("keydown",event=>{if(event.key==="Escape" && !$("expense-detail-modal").hidden)$("expense-detail-modal").hidden=true;});
