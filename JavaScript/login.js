const AUTH_CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycby1pID1C2xYw7-ZTtRIfjKrEMCM6AHhxRGQTzIM_RhCrcKotJdhwMiC2ZSqr0ulLJHt/exec",
  SESSION_KEY: "ts_logger_auth_session_v1",
  REDIRECT_AFTER_LOGIN: "../index.html"
};

const $ = id => document.getElementById(id);

document.addEventListener("DOMContentLoaded", () => {
  const existing = readSession();
  if (existing && existing.username) {
    window.location.replace(getNextUrl());
    return;
  }

  $("loginForm").addEventListener("submit", handleLogin);
});

function getNextUrl() {
  const params = new URLSearchParams(window.location.search);
  const next = params.get("next");
  if (next && !next.startsWith("http") && !next.startsWith("//")) {
    return next;
  }
  return AUTH_CONFIG.REDIRECT_AFTER_LOGIN;
}

function readSession() {
  try {
    const raw = localStorage.getItem(AUTH_CONFIG.SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.expiresAt || Date.now() > Number(data.expiresAt)) {
      localStorage.removeItem(AUTH_CONFIG.SESSION_KEY);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function showMessage(text, type = "error") {
  const box = $("message");
  box.textContent = text;
  box.className = `message ${type}`;
}

function hideMessage() {
  const box = $("message");
  box.textContent = "";
  box.className = "message hidden";
}

async function handleLogin(event) {
  event.preventDefault();
  hideMessage();

  const username = $("username").value.trim();
  const password = $("password").value;

  if (!username || !password) {
    showMessage("أدخل اسم المستخدم وكلمة المرور.", "error");
    return;
  }

  $("loginBtn").disabled = true;
  $("loginBtn").textContent = "جاري التحقق...";

  try {
    const response = await fetch(AUTH_CONFIG.API_URL, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action: "login",
        username,
        password
      })
    });

    const text = await response.text();
    const result = JSON.parse(text);

    if (!response.ok || !result || result.success !== true) {
      throw new Error(result?.message || "اسم المستخدم أو كلمة المرور غير صحيحة.");
    }

    const sessionData = {
      username: result.user?.username || username,
      name: result.user?.name || username,
      role: result.user?.role || "user",
      token: result.token || "",
      expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 ساعة
    };

    localStorage.setItem(AUTH_CONFIG.SESSION_KEY, JSON.stringify(sessionData));

    showMessage("تم تسجيل الدخول بنجاح، جاري التحويل...", "success");
    window.location.replace(getNextUrl());
  } catch (error) {
    showMessage(error.message || "تعذر تسجيل الدخول.", "error");
  } finally {
    $("loginBtn").disabled = false;
    $("loginBtn").textContent = "دخول";
  }
}