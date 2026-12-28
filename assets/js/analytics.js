(() => {
  "use strict";

  const GTM_ID = "GTM-PBKQP8X2";
  const GA_ID = "G-CGZ0MH2H32";
  const CONSENT_KEY = "codesbyabhay-analytics-consent";

  const allowedPages = new Set([
    "/portfolio/",
    "/portfolio/index.html",
    "/portfolio/about.html",
    "/portfolio/projects.html",
    "/portfolio/skills.html",
    "/portfolio/services.html",
    "/portfolio/experience.html",
    "/portfolio/education.html",
    "/portfolio/social-links.html",
    "/portfolio/activity.html",
    "/portfolio/contact.html"
  ]);

  // Only track approved public production pages.
  if (
    location.hostname !== "codesbyabhay.github.io" ||
    !allowedPages.has(location.pathname)
  ) {
    return;
  }

  const preferences = document.querySelector(
    "[data-analytics-preferences]"
  );

  if (!preferences) return;

  const accept = document.querySelector(
    "[data-analytics-accept]"
  );

  const decline = document.querySelector(
    "[data-analytics-reject]"
  );

  const status = document.querySelector(
    "[data-analytics-status]"
  );

  if (!accept || !decline || !status) return;

  let loaded = false;

  const denied = {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied"
  };

  function getConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch {
      return null;
    }
  }

  function saveConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
      return true;
    } catch {
      status.textContent =
        "Your preference could not be saved.";
      return false;
    }
  }

  function loadAnalytics() {
    if (loaded || getConsent() !== "granted") return;

    loaded = true;

    window[`ga-disable-${GA_ID}`] = false;

    window.dataLayer = window.dataLayer || [];

    window.gtag = function () {
      window.dataLayer.push(arguments);
    };

    window.gtag("consent", "default", denied);

    window.gtag("consent", "update", {
      ...denied,
      analytics_storage: "granted"
    });

    window.gtag("js", new Date());

    const script = document.createElement("script");

    script.async = true;
    script.src =
      `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;

    script.addEventListener("error", () => {
      status.textContent =
        "Analytics is temporarily unavailable.";
    });

    document.head.appendChild(script);

    status.textContent = "Analytics allowed.";
  }

  accept.addEventListener("click", () => {
    if (saveConsent("granted")) {
      loadAnalytics();
    }
  });

  decline.addEventListener("click", () => {
    if (!saveConsent("denied")) return;

    window[`ga-disable-${GA_ID}`] = true;

    status.textContent = "Analytics disabled.";

    if (loaded) {
      window.gtag("consent", "update", denied);
      location.reload();
    }
  });

  preferences.hidden = false;

  if (getConsent() === "granted") {
    loadAnalytics();
  } else if (getConsent() === "denied") {
    status.textContent = "Analytics disabled.";
  }
})();