  // Apply the saved theme before first paint so there's no flash. Keys are per-site (see store below).
  try {
    const p = (location.pathname.includes("physics") ? "physics" : "math");
    const t = JSON.parse(localStorage.getItem(p + ":theme") || localStorage.getItem("math:theme") || "null");
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  } catch {}
