(function () {
  const SESSION_KEY = "ts_logger_auth_session_v1";
  const LOGIN_PAGE = window.AUTH_LOGIN_PATH || "login.html";

  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) {
      redirectToLogin();
      return;
    }

    const session = JSON.parse(raw);
    if (!session || !session.username || !session.expiresAt || Date.now() > Number(session.expiresAt)) {
      localStorage.removeItem(SESSION_KEY);
      redirectToLogin();
      return;
    }
  } catch {
    localStorage.removeItem(SESSION_KEY);
    redirectToLogin();
  }

  function redirectToLogin() {
    const current = encodeURIComponent(window.location.pathname + window.location.search);
    const sep = LOGIN_PAGE.includes("?") ? "&" : "?";
    window.location.replace(`${LOGIN_PAGE}${sep}next=${current}`);
  }

  window.tsLogout = function () {
    localStorage.removeItem(SESSION_KEY);
    window.location.replace(LOGIN_PAGE);
  };
})();