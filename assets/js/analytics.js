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

  if (
    location.hostname !== "codesbyabhay.github.io" ||
    !allowedPages.has(location.pathname)
  ) return;

  const preferences = document.querySelector(
    "[data-analytics-preferences]"
  );

  const accept = document.querySelector(
    "[data-analytics-accept]"
  );

  const decline = document.querySelector(
    "[data-analytics-reject]"
  );

  const status = document.querySelector(
    "[data-analytics-status]"
  );

  if (!preferences || !accept || !decline || !status) return;

  let loaded = false;

  const denied = {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied"
  };

  const granted = {
    ...denied,
    analytics_storage: "granted"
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
      return false;
    }
  }

  window.dataLayer = window.dataLayer || [];

  window.gtag = function () {
    window.dataLayer.push(arguments);
  };

  // Default privacy settings before loading Google tags.
  window.gtag("consent", "default", denied);

  function loadAnalytics() {
    if (loaded) return;

    loaded = true;
    window[`ga-disable-${GA_ID}`] = false;

    window.dataLayer.push({
      "gtm.start": Date.now(),
      event: "gtm.js"
    });

    const script = document.createElement("script");

    script.async = true;
    script.src =
      `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;

    script.onerror = () => {
      status.textContent =
        "Analytics is temporarily unavailable.";
    };

    document.head.appendChild(script);
  }

  accept.addEventListener("click", () => {
    const saved = saveConsent("granted");

    window[`ga-disable-${GA_ID}`] = false;
    window.gtag("consent", "update", granted);

    loadAnalytics();

    status.textContent = saved
      ? "Analytics allowed."
      : "Analytics allowed for this page only.";
  });

  decline.addEventListener("click", () => {
    const saved = saveConsent("denied");

    window.gtag("consent", "update", denied);
    window[`ga-disable-${GA_ID}`] = true;

    status.textContent = saved
      ? "Analytics disabled."
      : "Analytics disabled for this page only.";

    if (loaded && saved) location.reload();
  });

  preferences.hidden = false;

  const preference = getConsent();

  if (preference === "granted") {
    window.gtag("consent", "update", granted);
    loadAnalytics();

    status.textContent = "Analytics allowed.";
  } else if (preference === "denied") {
    window[`ga-disable-${GA_ID}`] = true;

    status.textContent = "Analytics disabled.";
  } else {
    // Automatically initialize cookieless measurement.
    loadAnalytics();

    status.textContent =
      "Limited analytics active. Analytics cookies are disabled.";
  }
})();