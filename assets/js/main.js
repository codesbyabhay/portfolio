(() => {
  "use strict";
  const root = document.documentElement;
  root.classList.add("js");
  const prefer = matchMedia("(prefers-color-scheme: dark)");
  const defaultTheme = () => root.dataset.themeDefault === "system" || !root.dataset.themeDefault
    ? (prefer.matches ? "dark" : "light") : root.dataset.themeDefault;
  let saved;
  try { saved = localStorage.getItem("cba-theme"); } catch {}
  root.dataset.theme = ["light", "dark"].includes(saved) ? saved : defaultTheme();
  const toggle = document.querySelector("[data-theme-toggle]");
  function refreshTheme() {
    if (!toggle) return;
    const dark = root.dataset.theme === "dark";
    const label = dark ? "Switch to light theme" : "Switch to dark theme";
    toggle.textContent = dark ? "☀" : "☾";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }
  refreshTheme();
  toggle?.addEventListener("click", () => {
    saved = root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("cba-theme", saved); } catch {}
    refreshTheme();
  });
  prefer.addEventListener("change", () => { if (!saved) { root.dataset.theme = defaultTheme(); refreshTheme(); } });
  const nav = document.querySelector("[data-site-nav]");
  const menu = document.querySelector("[data-menu-toggle]");
  function closeMenu(restoreFocus = false) {
    nav?.classList.remove("is-open"); menu?.setAttribute("aria-expanded", "false");
    if (restoreFocus) menu?.focus();
  }
  menu?.addEventListener("click", () => {
    const open = menu.getAttribute("aria-expanded") !== "true";
    nav?.classList.toggle("is-open", open); menu.setAttribute("aria-expanded", String(open));
    if (open) nav?.querySelector("a")?.focus();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && menu?.getAttribute("aria-expanded") === "true") closeMenu(true); });
  document.addEventListener("click", e => { if (nav && !nav.contains(e.target) && !menu?.contains(e.target)) closeMenu(); });
  nav?.querySelectorAll("a").forEach(a => a.addEventListener("click", () => closeMenu()));
  matchMedia("(min-width: 1171px)").addEventListener("change", () => closeMenu());
  document.querySelectorAll("[data-year]").forEach(e => e.textContent = String(new Date().getFullYear()));
  for (const dir of document.querySelectorAll("[data-directory]")) {
    const controls = dir.querySelector("[data-filter-controls]");
    const items = [...dir.querySelectorAll("[data-item]")];
    const search = dir.querySelector("[data-search]");
    let category = "All";
    const render = () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const item of items) {
        const matches = (category === "All" || category === item.dataset.category)
          && (item.textContent + " " + item.dataset.category).toLowerCase().includes(q);
        item.hidden = !matches;
        shown += Number(matches);
      }
      for (const group of dir.querySelectorAll("[data-group]")) group.hidden = !group.querySelector("[data-item]:not([hidden])");
      dir.querySelector("[data-count]").textContent = `Showing ${shown} of ${items.length}`;
      dir.querySelector("[data-empty]").hidden = shown > 0 || items.length === 0;
    };
    controls.hidden = false;
    search.addEventListener("input", render);
    controls.addEventListener("click", e => {
      const button = e.target.closest("[data-filter]");
      if (!button) return;
      category = button.dataset.filter;
      controls.querySelectorAll("[data-filter]").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      render();
    });
    render();
  }
  // The fallback is separate from the image and never appears alongside a valid logo.
  function fallback(img) {
    if (img.hasAttribute("data-social-icon")) {
      img.hidden = true;
      const mark = img.parentElement.querySelector(".social-icon-fallback");
      if (mark) mark.hidden = false;
    } else if (img.hasAttribute("data-project-image") && !img.dataset.fallback) {
      img.dataset.fallback = "true";
      img.src = "assets/images/project-placeholder.svg";
    }
  }
  document.querySelectorAll("[data-social-icon], [data-project-image]").forEach(img => {
    img.addEventListener("error", () => fallback(img));
    if (img.complete && img.naturalWidth === 0) fallback(img);
  });
  // Interactive 3D portrait tilt. CSS controls the float, glow and maximum angle.
  const portraitArea = document.querySelector(".studio-hero .hero-visual");
  const portraitFrame = portraitArea?.querySelector(".portrait-frame");
  const tiltAllowed = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  if (portraitArea && portraitFrame) {
    let frameID = 0;
    const resetTilt = () => {
      cancelAnimationFrame(frameID); frameID = 0;
      portraitFrame.style.removeProperty("--studio-tilt-x");
      portraitFrame.style.removeProperty("--studio-tilt-y");
    };
    portraitArea.addEventListener("pointermove", event => {
      if (!tiltAllowed.matches || event.pointerType !== "mouse") return;
      const rect = portraitArea.getBoundingClientRect();
      const clamp = n => Math.max(-1, Math.min(1, n));
      const x = clamp((event.clientX - rect.left) / rect.width * 2 - 1);
      const y = clamp((event.clientY - rect.top) / rect.height * 2 - 1);
      const tilt = Math.min(12, Math.max(0, Number.parseFloat(getComputedStyle(portraitFrame).getPropertyValue("--studio-portrait-tilt")) || 0));
      cancelAnimationFrame(frameID);
      frameID = requestAnimationFrame(() => {
        portraitFrame.style.setProperty("--studio-tilt-x", (-y * tilt).toFixed(2) + "deg");
        portraitFrame.style.setProperty("--studio-tilt-y", (x * tilt).toFixed(2) + "deg");
      });
    }, {passive:true});
    portraitArea.addEventListener("pointerleave", resetTilt);
    portraitArea.addEventListener("pointercancel", resetTilt);
    tiltAllowed.addEventListener("change", resetTilt);
  }
  // Mark sections only when the observer exists; without JS, all content stays visible.
  if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const sections = document.querySelectorAll(".section .section-head, .cta");
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("reveal-enter");
        observer.unobserve(entry.target);
      }
    }, {threshold: 0.1});
    sections.forEach(el => observer.observe(el));
  }
})();
