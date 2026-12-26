import { cloudConfigured, supabase } from "./cloud.js";

const $ = id => document.getElementById(id);
const authForm = $("auth-form");
const authMessage = $("auth-message");
const authSubmit = $("auth-submit");
const authToggle = $("auth-toggle");
const authTitle = $("auth-title");
const authSubtitle = $("auth-subtitle");
const emailMethod = $("email-method");
const phoneMethod = $("phone-method");
let mode = "login";
let method = "email";
let otpSent = false;

function message(text, error = false) {
  authMessage.textContent = text;
  authMessage.classList.toggle("error", error);
}

function showSignedIn(session) {
  document.body.classList.add("authenticated");
  $("auth-screen").hidden = true;
  $("account-email").textContent = session.user.email || session.user.phone || "Account";
  window.dispatchEvent(new CustomEvent("pockettrack:session", { detail: { session } }));
}

function showSignedOut() {
  document.body.classList.remove("authenticated");
  $("auth-screen").hidden = false;
  $("account-email").textContent = "";
  window.dispatchEvent(new CustomEvent("pockettrack:signedout"));
}

function setMethod(nextMethod) {
  method = nextMethod;
  otpSent = false;
  $("email-fields").hidden = method !== "email";
  $("phone-fields").hidden = method !== "phone";
  $("otp-fields").hidden = true;
  emailMethod.classList.toggle("active", method === "email");
  phoneMethod.classList.toggle("active", method === "phone");
  emailMethod.setAttribute("aria-selected", String(method === "email"));
  phoneMethod.setAttribute("aria-selected", String(method === "phone"));
  authSubmit.textContent = method === "phone" ? "SMS setup required" : (mode === "login" ? "Sign in" : "Create account");
  authSubmit.disabled = method === "phone";
  authToggle.hidden = method !== "email";
  $("auth-resend").hidden = method !== "email" || mode !== "login";
  message(method === "phone" ? "Mobile OTP login is not active yet. Please use Email login for now." : "");
}

emailMethod.addEventListener("click", () => setMethod("email"));
phoneMethod.addEventListener("click", () => {
  if (mode === "signup") {
    mode = "login";
    authTitle.textContent = "Welcome back";
    authSubtitle.textContent = "Sign in securely with a one-time SMS code.";
    authToggle.textContent = "New here? Create an account";
  }
  setMethod("phone");
});

if (!cloudConfigured) {
  authTitle.textContent = "Connect your cloud database";
  authSubtitle.textContent = "Add your Supabase Project URL and Publishable key to enable secure accounts.";
  authForm.hidden = true;
  authToggle.hidden = true;
  emailMethod.hidden = true;
  phoneMethod.hidden = true;
  message("Setup required: create supabase-config.js from supabase-config.example.js, then add your Supabase URL and Publishable (anon) key. Run supabase/schema.sql in the Supabase SQL Editor.");
} else {
  authForm.addEventListener("submit", async event => {
    event.preventDefault();
    authSubmit.disabled = true;
    try {
      if (method === "phone") {
        throw new Error("Mobile OTP login is not active yet. Please use Email login for now.");
        const phone = $("auth-phone").value.trim();
        if (!phone) throw new Error("Enter your mobile number with country code, e.g. +91.");
        if (!otpSent) {
          message("Sending OTP…");
          const { error } = await supabase.auth.signInWithOtp({ phone });
          if (error) throw error;
          otpSent = true;
          $("otp-fields").hidden = false;
          authSubmit.textContent = "Verify OTP";
          message("OTP sent. Enter the 6-digit code received by SMS.");
          $("auth-otp").focus();
        } else {
          const token = $("auth-otp").value.trim();
          if (!/^[0-9]{6}$/.test(token)) throw new Error("Enter the 6-digit OTP.");
          message("Verifying OTP…");
          const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
          if (error) throw error;
          if (data.session) showSignedIn(data.session);
        }
      } else {
        message("Please wait…");
        const email = $("auth-email").value.trim();
        const password = $("auth-password").value;
        if (!email || !password) throw new Error("Enter your email and password.");
        const result = mode === "signup"
          ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: "https://rahulraj474058-del.github.io/expense_tracker/" } })
          : await supabase.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        if (mode === "signup" && !result.data.session) {
          message("Account created. Check your email to confirm, then sign in.");
        } else if (result.data.session) {
          showSignedIn(result.data.session);
        }
      }
    } catch (error) {
      message(error.message || "Could not complete sign-in. Please try again.", true);
    } finally {
      authSubmit.disabled = false;
    }
  });

  $("auth-resend").addEventListener("click", async () => {
    const email = $("auth-email").value.trim();
    if (!email) {
      message("Enter your email address first.", true);
      $("auth-email").focus();
      return;
    }
    const resendButton = $("auth-resend");
    resendButton.disabled = true;
    message("Sending a new confirmation email…");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: "https://rahulraj474058-del.github.io/expense_tracker/" }
      });
      if (error) throw error;
      message("A new confirmation email has been requested. Check your inbox and spam folder.");
    } catch (error) {
      message(error.message || "Could not resend confirmation email.", true);
    } finally {
      resendButton.disabled = false;
    }
  });

  authToggle.addEventListener("click", () => {
    mode = mode === "login" ? "signup" : "login";
    authTitle.textContent = mode === "login" ? "Welcome back" : "Create your PocketTrack account";
    authSubtitle.textContent = mode === "login" ? "Sign in to securely access your expenses." : "Your expenses will be private to your account.";
    authSubmit.textContent = mode === "login" ? "Sign in" : "Create account";
    authToggle.textContent = mode === "login" ? "New here? Create an account" : "Already have an account? Sign in";
    $("auth-resend").hidden = mode !== "login" || method !== "email";
    message("");
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    if (session) showSignedIn(session);
    else showSignedOut();
  });
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) message(error.message, true);
    if (data.session) showSignedIn(data.session);
    else showSignedOut();
  });
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Offline support unavailable:", error)));
}
