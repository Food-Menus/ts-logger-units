const AUTH_CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycby1pID1C2xYw7-ZTtRIfjKrEMCM6AHhxRGQTzIM_RhCrcKotJdhwMiC2ZSqr0ulLJHt/exec",
  SESSION_KEY: "ts_logger_auth_session_v1",
  REDIRECT_AFTER_LOGIN: "../index.html"
};

const $ = id => document.getElementById(id);

function normalizeRole(role) {
  const r = String(role || "").trim().toLowerCase();
  if (r === "admin") return "admin";
  if (r === "staff" || r === "user") return "staff";
  return "staff";
}

function isAdminPagePath(path) {
  const p = String(path || "").toLowerCase();
  return (
    p.includes("employees.html") ||
    p.includes("edit-shifts.html") ||
    p.includes("stats.html") ||
    p.includes("/admin/")
  );
}

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const msg = params.get("msg");
  const reason = params.get("reason");
  const nextUrl = getNextUrl();
  const existing = readSession();

  if (existing && existing.username) {
    // منع حلقة التحويل (Redirect Loop) لو الحساب الحالي ستاف ويحاول دخول صفحة أدمن
    if (reason === "forbidden" || (existing.role !== "admin" && isAdminPagePath(nextUrl))) {
      showMessage(
        msg || "هذا الحساب بصلاحية ستاف. سجل بحساب الأدمن للدخول إلى هذه الصفحة.",
        "error"
      );
      const logoutBtn = document.querySelector("[data-ts-logout], #logoutBtn, .ts-logout-btn");
      if (logoutBtn) logoutBtn.style.display = "";
    } else {
      window.location.replace(nextUrl);
      return;
    }
  } else if (msg) {
    showMessage(msg, "error");
  } else if (reason === "forbidden") {
    showMessage("سجل بحساب الأدمن", "error");
  }

  const form = $("loginForm");
  if (form) {
    form.addEventListener("submit", handleLogin);
  }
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
    if (!data || !data.username || !data.expiresAt || Date.now() > Number(data.expiresAt)) {
      localStorage.removeItem(AUTH_CONFIG.SESSION_KEY);
      return null;
    }
    data.role = normalizeRole(data.role);
    return data;
  } catch {
    localStorage.removeItem(AUTH_CONFIG.SESSION_KEY);
    return null;
  }
}

function showMessage(text, type = "error") {
  const box = $("message");
  if (!box) return;
  box.textContent = text;
  box.className = `message ${type}`;
}

function hideMessage() {
  const box = $("message");
  if (!box) return;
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

  const btn = $("loginBtn");
  btn.disabled = true;
  btn.textContent = "جاري التحقق...";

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
      role: normalizeRole(result.user?.role),
      token: result.token || "",
      expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 ساعة
    };

    localStorage.setItem(AUTH_CONFIG.SESSION_KEY, JSON.stringify(sessionData));

    showMessage("تم تسجيل الدخول بنجاح، جاري التحويل...", "success");

    const targetUrl = getNextUrl();
    if (sessionData.role !== "admin" && isAdminPagePath(targetUrl)) {
      window.location.replace(AUTH_CONFIG.REDIRECT_AFTER_LOGIN);
    } else {
      window.location.replace(targetUrl);
    }
  } catch (error) {
    showMessage(error.message || "تعذر تسجيل الدخول.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "دخول";
  }
}