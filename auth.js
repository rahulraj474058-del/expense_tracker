import { cloudConfigured, supabase } from "./cloud.js";

const $ = id => document.getElementById(id);
const authForm = $("auth-form");
const recoveryForm = $("recovery-form");
const authMessage = $("auth-message");
const authSubmit = $("auth-submit");
const authToggle = $("auth-toggle");
const authTitle = $("auth-title");
const authSubtitle = $("auth-subtitle");
const emailMethod = $("email-method");
const phoneMethod = $("phone-method");
const redirectUrl = "https://rahulraj474058-del.github.io/expense_tracker/";
let mode = "login";
let method = "email";
let recoveryMode = false;
let activeUserId = null;

function message(text, error = false) {
  authMessage.textContent = text;
  authMessage.classList.toggle("error", error);
}
function showSignedIn(session) {
  if (!session?.user?.id) return;
  document.body.classList.add("authenticated");
  const accountName = session.user.user_metadata?.full_name || "";
  $("profile-name").value = accountName;
  $("profile-email").value = session.user.email || "";
  $("profile-avatar").textContent = (accountName || session.user.email || "PT").trim().slice(0,2).toUpperCase();
  $("auth-screen").hidden = true;
  // signInWithPassword, onAuthStateChange and getSession can all report
  // the same session. Load the dashboard only once for each signed-in user.
  if (activeUserId === session.user.id) return;
  activeUserId = session.user.id;
  window.dispatchEvent(new CustomEvent("pockettrack:session", { detail: { session } }));
}
function showSignedOut() {
  const wasSignedIn = activeUserId !== null;
  activeUserId = null;
  document.body.classList.remove("authenticated");
  $("auth-screen").hidden = false;
  if (wasSignedIn) window.dispatchEvent(new CustomEvent("pockettrack:signedout"));
}
function setMethod(nextMethod) {
  method = nextMethod;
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
  $("auth-forgot").hidden = method !== "email" || mode !== "login";
  message(method === "phone" ? "Mobile OTP login is not active yet. Please use Email login for now." : "");
}
function showRecoveryForm() {
  recoveryMode = true;
  $("auth-screen").hidden = false;
  document.body.classList.remove("authenticated");
  authTitle.textContent = "Choose a new password";
  authSubtitle.textContent = "Create a new password for your PocketTrack account.";
  $("auth-methods").hidden = true;
  authForm.hidden = true;
  authToggle.hidden = true;
  $("auth-resend").hidden = true;
  $("auth-forgot").hidden = true;
  recoveryForm.hidden = false;
  $("confirm-new-password").value = "";
  message("Recovery link verified. Enter and confirm your new password.");
}
function resetAuthView() {
  recoveryMode = false;
  $("auth-methods").hidden = false;
  authForm.hidden = false;
  recoveryForm.hidden = true;
  $("confirm-new-password").value = "";
  authTitle.textContent = mode === "login" ? "Welcome back" : "Create your PocketTrack account";
  authSubtitle.textContent = mode === "login" ? "Sign in to securely access your expenses." : "Your expenses will be private to your account.";
  authToggle.hidden = method !== "email";
  $("auth-forgot").hidden = method !== "email" || mode !== "login";
  $("auth-resend").hidden = method !== "email" || mode !== "login";
  authSubmit.disabled = method === "phone";
  const showSignupFields = mode === "signup";
  ["signup-name-field", "signup-confirm-field"].forEach(id => {
    const field = $(id);
    field.hidden = !showSignupFields;
    field.style.display = showSignupFields ? "block" : "none";
    field.style.visibility = showSignupFields ? "visible" : "hidden";
  });
  $("auth-password").autocomplete = mode === "signup" ? "new-password" : "current-password";
  message("");
}

emailMethod.addEventListener("click", () => setMethod("email"));
phoneMethod.addEventListener("click", () => {
  if (mode !== "login") {
    mode = "login";
    resetAuthView();
  }
  setMethod("phone");
});

if (!cloudConfigured) {
  authTitle.textContent = "Connect your cloud database";
  authSubtitle.textContent = "Add your Supabase Project URL and Publishable key to enable secure accounts.";
  authForm.hidden = true;
  recoveryForm.hidden = true;
  authToggle.hidden = true;
  $("auth-forgot").hidden = true;
  emailMethod.hidden = true;
  phoneMethod.hidden = true;
  message("Setup required: create supabase-config.js from supabase-config.example.js, then add your Supabase URL and Publishable (anon) key. Run supabase/schema.sql in the Supabase SQL Editor.");
} else {
  const signoutButton = $("signout-btn");
  if (signoutButton) {
    signoutButton.addEventListener("click", async () => {
      signoutButton.disabled = true;
      try {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;

        // Clear any credentials/profile values left in the page before refreshing.
        ["auth-email", "auth-password", "auth-confirm-password", "signup-name",
         "profile-password", "profile-confirm-password", "profile-name", "profile-email",
         "new-password", "confirm-new-password"].forEach(id => {
          const field = $(id);
          if (field) field.value = "";
        });
        window.location.reload();
      } catch (error) {
        message(error.message || "Could not sign out. Please try again.", true);
      } finally {
        signoutButton.disabled = false;
      }
    });
  }


  const profilePanel = $("profile-panel");
  const profileMessage = $("profile-message");
  function showProfile(user) {
    const fullName = user?.user_metadata?.full_name || "";
    $("profile-name").value = fullName;
    $("profile-email").value = user?.email || "";
    $("profile-avatar").textContent = (fullName || user?.email || "PT").trim().slice(0,2).toUpperCase();
  }
  $("profile-open").addEventListener("click", () => {
    profilePanel.hidden = !profilePanel.hidden;
    if (!profilePanel.hidden) {
      supabase.auth.getUser().then(({data}) => showProfile(data.user));
      profilePanel.scrollIntoView({behavior:"smooth",block:"start"});
    }
  });
  $("profile-close").addEventListener("click", () => { profilePanel.hidden = true; });
  $("profile-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("profile-save");
    const fullName = $("profile-name").value.trim();
    const password = $("profile-password").value;
    const confirmPassword = $("profile-confirm-password").value;
    if (fullName.length < 2) { profileMessage.textContent = "Please enter a valid name."; return; }
    if (password || confirmPassword) {
      if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
        profileMessage.textContent = "New password must be 8+ characters with uppercase, lowercase and a number."; return;
      }
      if (password !== confirmPassword) { profileMessage.textContent = "Passwords do not match."; $("profile-confirm-password").focus(); return; }
    }
    button.disabled = true;
    profileMessage.textContent = "Saving securely…";
    try {
      const changes = { data: { full_name: fullName } };
      if (password) changes.password = password;
      const { data, error } = await supabase.auth.updateUser(changes);
      if (error) throw error;
      showProfile(data.user);
      profileMessage.textContent = password ? "Name and password updated successfully." : "Name updated successfully.";
      $("profile-password").value = "";
      $("profile-confirm-password").value = "";
      window.dispatchEvent(new CustomEvent("pockettrack:profile-updated", {detail:{user:data.user}}));
    } catch (error) {
      profileMessage.textContent = error.message || "Could not update profile. Please try again.";
    } finally { button.disabled = false; }
  });

  authForm.addEventListener("submit", async event => {
    event.preventDefault();
    authSubmit.disabled = true;
    try {
      if (method === "phone") throw new Error("Mobile OTP login is not active yet. Please use Email login for now.");
      message("Please wait…");
      const email = $("auth-email").value.trim();
      const password = $("auth-password").value;
      if (!email || !password) throw new Error("Enter your email and password.");
      let result;
      if (mode === "signup") {
        const fullName = $("signup-name").value.trim();
        const confirmPassword = $("auth-confirm-password").value;
        if (fullName.length < 2) throw new Error("Please enter your full name.");
        if (!/^[^\s@]+@[^\s@]+\\.[^\s@]+$/.test(email)) throw new Error("Please enter a valid email address.");
        if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
          throw new Error("Password must be at least 8 characters and include uppercase, lowercase and a number.");
        }
        if (password !== confirmPassword) throw new Error("Passwords do not match. Please re-enter them.");
        result = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: redirectUrl, data: { full_name: fullName } }
        });
      } else {
        result = await supabase.auth.signInWithPassword({ email, password });
      }
      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        message("Account created. Check your email to confirm, then sign in.");
      } else if (result.data.session) showSignedIn(result.data.session);
    } catch (error) {
      message(error.message || "Could not complete sign-in. Please try again.", true);
    } finally {
      authSubmit.disabled = method === "phone";
    }
  });

  $("auth-forgot").addEventListener("click", async () => {
    const email = $("auth-email").value.trim();
    if (!email) {
      message("Enter your account email address first.", true);
      $("auth-email").focus();
      return;
    }
    const button = $("auth-forgot");
    button.disabled = true;
    message("Sending password reset link…");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
      if (error) throw error;
      message("Password reset email sent. Open the newest link in your inbox.");
    } catch (error) {
      message(error.message || "Could not send password reset email.", true);
    } finally {
      button.disabled = false;
    }
  });

  recoveryForm.addEventListener("submit", async event => {
    event.preventDefault();
    const password = $("new-password").value;
    const confirmPassword = $("confirm-new-password").value;
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      message("Password must be at least 8 characters and include uppercase, lowercase and a number.", true);
      return;
    }
    if (password !== confirmPassword) {
      message("Passwords do not match. Please re-enter them.", true);
      $("confirm-new-password").focus();
      return;
    }
    const button = recoveryForm.querySelector("button[type=submit]");
    button.disabled = true;
    message("Updating password…");
    try {
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      recoveryMode = false;
      recoveryForm.hidden = true;
      $("auth-methods").hidden = false;
      if (data.user) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session) showSignedIn(sessionData.session);
        else {
          resetAuthView();
          message("Password updated. You can now sign in.");
        }
      }
    } catch (error) {
      message(error.message || "Could not update password. Request a new reset link.", true);
    } finally {
      button.disabled = false;
    }
  });

  $("auth-resend").addEventListener("click", async () => {
    const email = $("auth-email").value.trim();
    if (!email) {
      message("Enter your email address first.", true);
      $("auth-email").focus();
      return;
    }
    const button = $("auth-resend");
    button.disabled = true;
    message("Sending a new confirmation email…");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup", email, options: { emailRedirectTo: redirectUrl }
      });
      if (error) throw error;
      message("A new confirmation email has been requested. Check your inbox and spam folder.");
    } catch (error) {
      message(error.message || "Could not resend confirmation email.", true);
    } finally {
      button.disabled = false;
    }
  });

  authToggle.addEventListener("click", () => {
    mode = mode === "login" ? "signup" : "login";
    resetAuthView();
    authSubmit.textContent = mode === "login" ? "Sign in" : "Create account";
    authToggle.textContent = mode === "login" ? "New here? Create an account" : "Already have an account? Sign in";
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      showRecoveryForm();
      return;
    }
    if (session && !recoveryMode) showSignedIn(session);
    else if (!session && !recoveryMode) showSignedOut();
  });
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) message(error.message, true);
    const recoveryHash = location.hash.includes("type=recovery");
    if (recoveryHash) showRecoveryForm();
    else if (data.session && !recoveryMode) showSignedIn(data.session);
    else if (!data.session) showSignedOut();
  });
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Offline support unavailable:", error)));
}
