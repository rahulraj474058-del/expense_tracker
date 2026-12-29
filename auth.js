import { supabase } from "./supabase.js";

let mode = "login";
let activeUserId = null;

function showMessage(message, isError = false) {
  const node = document.getElementById("auth-message");
  node.textContent = message;
  node.classList.toggle("error", isError);
}
function setMode(nextMode) {
  mode = nextMode;
  document.getElementById("auth-title").textContent = mode === "login" ? "Welcome back" : "Create your account";
  document.getElementById("auth-subtitle").textContent = mode === "login"
    ? "Sign in to securely access your expenses."
    : "Create an account to keep your expenses synced.";
  document.getElementById("auth-submit").textContent = mode === "login" ? "Sign in" : "Create account";
  document.getElementById("auth-switch").textContent = mode === "login"
    ? "New to PocketTrack? Create an account"
    : "Already have an account? Sign in";
  document.getElementById("auth-password").autocomplete = mode === "login" ? "current-password" : "new-password";
  const signupFields = [
    ["auth-full-name-field", "auth-full-name"],
    ["auth-confirm-password-field", "auth-confirm-password"]
  ];
  signupFields.forEach(([containerId, inputId]) => {
    const container = document.getElementById(containerId);
    const input = document.getElementById(inputId);
    const visible = mode === "signup";
    container.hidden = !visible;
    input.disabled = !visible;
    input.required = visible;
  });
  document.getElementById("auth-options").hidden = mode !== "login";
  showMessage("");
}
function showApp(user) {
  activeUserId = user?.id || null;
  document.getElementById("auth-screen").hidden = true;
  document.querySelector(".app-shell").classList.add("authenticated");
  const email = user?.email || "PT";
  document.querySelector(".avatar").textContent = email.slice(0, 2).toUpperCase();
}
function showAuth() {
  activeUserId = null;
  document.querySelector(".app-shell").classList.remove("authenticated");
  document.getElementById("auth-screen").hidden = false;
  setMode("login");
}

export function initAuth({ onLogin, onLogout }) {
  const remember = document.getElementById("auth-remember");
  const savedRemember = localStorage.getItem("pockettrack_remember_me");
  remember.checked = savedRemember === null ? true : savedRemember === "true";
  remember.addEventListener("change", () => {
    localStorage.setItem("pockettrack_remember_me", String(remember.checked));
  });

  document.querySelectorAll("[data-password-toggle]").forEach(button => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.setAttribute("aria-pressed", String(reveal));
      button.setAttribute("aria-label", `${reveal ? "Hide" : "Show"} ${button.dataset.passwordToggle.replaceAll("-", " ")} password`);
    });
  });

  document.getElementById("auth-switch").addEventListener("click", () => {
    setMode(mode === "login" ? "signup" : "login");
    document.getElementById("auth-resend-confirmation").hidden = true;
  });

  document.getElementById("auth-resend-confirmation").addEventListener("click", async () => {
    const email = document.getElementById("auth-email").value.trim();
    const button = document.getElementById("auth-resend-confirmation");
    if (!email) {
      showMessage("Enter your email address first, then resend the confirmation.", true);
      document.getElementById("auth-email").focus();
      return;
    }
    button.disabled = true;
    showMessage("Requesting a new confirmation email…");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: `${window.location.origin}/` }
      });
      if (error) throw error;
      showMessage("Supabase accepted the resend request. Check Inbox, Spam and Promotions; if it still does not arrive, email delivery settings need attention.");
    } catch (error) {
      showMessage(error.message || "Could not resend the confirmation email. Please try again later.", true);
    } finally {
      button.disabled = false;
    }
  });

  const googleButton = document.getElementById("google-signin");
  googleButton.addEventListener("click", async event => {
    event.preventDefault();
    if (googleButton.disabled) return;
    googleButton.disabled = true;
    showMessage("Opening Google sign-in…");
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/`,
          queryParams: { prompt: "select_account" },
          skipBrowserRedirect: true
        }
      });
      if (error) throw error;
      if (!data?.url) throw new Error("Google sign-in link was not returned. Please try again.");
      window.location.assign(data.url);
    } catch (error) {
      showMessage(error.message || "Google sign-in could not start. Please try again.", true);
      googleButton.disabled = false;
    }
  });

  document.getElementById("auth-form").addEventListener("submit", async event => {
    event.preventDefault();
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;
    const fullName = document.getElementById("auth-full-name").value.trim();
    const confirmPassword = document.getElementById("auth-confirm-password").value;
    const submit = document.getElementById("auth-submit");
    if (mode === "login") localStorage.setItem("pockettrack_remember_me", String(remember.checked));
    submit.disabled = true;
    showMessage(mode === "login" ? "Signing in…" : "Creating your account…");
    try {
      if (mode === "signup") {
        if (fullName.length < 2) throw new Error("Please enter your full name.");
        if (password !== confirmPassword) throw new Error("Passwords do not match. Please check and try again.");
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: { full_name: fullName }
          }
        });
        if (error) throw error;
        if (data.session) {
          showMessage("Account created. Opening PocketTrack…");
        } else if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) {
          setMode("login");
          document.getElementById("auth-resend-confirmation").hidden = true;
          showMessage("An account may already exist with this email. Sign in, or use password reset if needed.", true);
        } else {
          setMode("login");
          document.getElementById("auth-resend-confirmation").hidden = false;
          showMessage("Signup request accepted. A confirmation email may take a moment. If it does not arrive, use Resend confirmation email.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        showMessage("Signed in successfully.");
      }
    } catch (error) {
      showMessage(error.message || "Authentication failed. Please try again.", true);
    } finally {
      submit.disabled = false;
    }
  });

  const signoutButton=document.getElementById("signout-btn");
  signoutButton.addEventListener("click", async event => {
    event.preventDefault();
    if(signoutButton.disabled)return;
    signoutButton.disabled=true;
    signoutButton.textContent="Signing out…";
    try {
      const { error } = await supabase.auth.signOut({scope:"local"});
      if (error) throw error;
      showAuth();
      await onLogout?.();
    } catch(error) {
      showMessage(error?.message||"Sign out could not be completed. Please try again.",true);
    } finally {
      signoutButton.disabled=false;
      signoutButton.textContent="Sign out";
    }
  });

  supabase.auth.onAuthStateChange(async (_event, session) => {
    const user = session?.user || null;
    if (user && user.id !== activeUserId) {
      showApp(user);
      try { await onLogin?.(user); }
      catch (error) { showMessage("Signed in, but cloud data could not load: " + error.message, true); }
    } else if (!user && activeUserId) {
      showAuth();
      await onLogout?.();
    }
  });

  supabase.auth.getSession().then(async ({ data, error }) => {
    if (error) { showMessage(error.message, true); return; }
    const user = data.session?.user || null;
    if (user && user.id !== activeUserId) {
      showApp(user);
      try { await onLogin?.(user); }
      catch (loadError) { showMessage("Cloud data could not load: " + loadError.message, true); }
    } else if (!user) {
      showAuth();
    }
  });
}
