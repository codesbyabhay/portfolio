(async () => {
  "use strict";
  const status = document.querySelector("#editor-status");
  const message = document.querySelector("#editor-message");
  try {
    const response = await fetch("config.yml", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not read CMS configuration.");
    // config.yml is JSON syntax, which is also valid YAML.
    const config = await response.json();
    if (config.backend.base_url.includes("YOUR-WORKER")) {
      message.textContent = "Setup required: deploy the owner-only OAuth Worker and configure its HTTPS origin in admin/config.yml. Follow README.md before using the editor.";
      return;
    }
    if (new URL(config.backend.base_url).protocol !== "https:") throw new Error("OAuth requires HTTPS.");
    window.CMS_MANUAL_INIT = true;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "vendor/decap-cms.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("The CMS bundle is missing. Publish with the included GitHub Actions workflow, or follow the local editor setup in README.md."));
      document.head.append(script);
    });
    if (typeof window.initCMS !== "function") throw new Error("Decap CMS could not initialize.");
    // The CMS's own login and GitHub backend enforce writes. No demo auth bypass.
    config.load_config_file = false;
    window.initCMS({ config });
    status.remove();
  } catch (error) {
    message.textContent = error.message || "Editor could not start.";
  }
})();
