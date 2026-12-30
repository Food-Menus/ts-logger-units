(function () {
  const SESSION_KEY = "ts_logger_auth_session_v1";
  const LOGIN_PAGE = window.AUTH_LOGIN_PATH || "login.html";

  function readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;

      const session = JSON.parse(raw);
      if (!session || !session.username || !session.expiresAt || Date.now() > Number(session.expiresAt)) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }

      session.role = String(session.role || "staff").trim().toLowerCase();
      return session;
    } catch {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
  }

  function redirectToLogin(options = {}) {
    const current = encodeURIComponent(window.location.pathname + window.location.search);
    const sep = LOGIN_PAGE.includes("?") ? "&" : "?";
    const params = [`next=${current}`];

    if (options.reason) {
      params.push(`reason=${encodeURIComponent(options.reason)}`);
    }
    if (options.message) {
      params.push(`msg=${encodeURIComponent(options.message)}`);
    }

    window.location.replace(`${LOGIN_PAGE}${sep}${params.join("&")}`);
  }

  window.tsGetSession = readSession;

  window.tsLogout = function () {
    localStorage.removeItem(SESSION_KEY);
    window.location.replace(LOGIN_PAGE);
  };

  /**
   * التحقق من الصلاحية المطلوبة للصفحة
   * @param {"admin" | "staff"} requiredRole
   * @param {{ showMessage?: boolean, message?: string }} [opts]
   */
  window.tsRequireRole = function (requiredRole, opts = {}) {
    const session = readSession();
    if (!session) {
      redirectToLogin({ reason: "unauthenticated" });
      return null;
    }

    const role = session.role;
    // الأدمن يدخل كل الصفحات
    if (role === "admin") {
      return session;
    }

    // صفحة للستاف فقط: يسمح للستاف والأدمن
    if (requiredRole === "staff" && role === "staff") {
      return session;
    }

    // غير مصرح له (مثلاً ستاف يحاول دخول صفحة أدمن)
    const redirectOpts = { reason: "forbidden" };
    if (opts.showMessage) {
      redirectOpts.message = opts.message || "سجل بحساب الأدمن";
    }
    redirectToLogin(redirectOpts);
    return null;
  };

  // فحص مبدئي لوجود جلسة صالحة
  const initialSession = readSession();
  if (!initialSession && !window.AUTH_SKIP_INITIAL_REDIRECT) {
    redirectToLogin({ reason: "unauthenticated" });
  }

  // ربط زر تسجيل الخروج تلقائيًا وإظهاره عند وجود جلسة
  function bindLogoutUi() {
    const hasSession = Boolean(readSession());
    const buttons = document.querySelectorAll("[data-ts-logout], #logoutBtn, .ts-logout-btn");

    buttons.forEach((btn) => {
      if (btn.dataset.tsBound) return;
      btn.dataset.tsBound = "1";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        window.tsLogout();
      });
    });

    const containers = document.querySelectorAll("[data-ts-auth-only]");
    containers.forEach((el) => {
      el.style.display = hasSession ? "" : "none";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindLogoutUi);
  } else {
    bindLogoutUi();
  }
})();