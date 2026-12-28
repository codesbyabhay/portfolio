# CodesByAbhay Portfolio • Futuristic Studio Edition + Private Contact Inbox

**Public site:** https://codesbyabhay.github.io/portfolio/  
**Dashboard:** https://codesbyabhay.github.io/portfolio/admin/  
**Content editor:** https://codesbyabhay.github.io/portfolio/admin/editor.html  
**Private inbox:** https://codesbyabhay.github.io/portfolio/admin/inbox.html

This edition redesigns the existing portfolio with a midnight, electric-blue, violet and cyan visual system, a split editorial hero, a floating portrait with pointer-controlled 3D tilt, a two-column project gallery, bento introduction, grouped skill rows, side-by-side career timelines, compact social directory, updated admin overview, theme switching, accessible motion preferences, Git-backed content management and a private enquiry inbox. The original photo, PDF resume, four projects, qualifications, experience and 35 directory links are preserved. Exactly one authored CSS file is used.

**The package is not deployed and credentials are not included.** The editor and contact API intentionally fail closed until the owner configures the Worker. The direct email link works without the online service. Do not deploy against your live repository until you review and approve the changes.

## Architecture

- Public frontend: HTML5, one CSS stylesheet, vanilla JavaScript. GitHub Pages hosts static generated pages.
- Content editor: Decap CMS, with editable structured JSON files and media uploads in GitHub. Changes are committed to the repository and the workflow regenerates all public pages.
- Contact inbox: a separate **private Cloudflare D1** database. No contact messages, private notes or sessions are stored in the public repository or published artifact.
- Server-side API: Cloudflare Worker authenticates the single GitHub owner, validates contact input and Turnstile, saves the message and sends a notification using Resend.
- Email: fixed recipient `codesbyabhay@gmail.com`; sender must be a verified Resend address. Visitor's email is the Reply-To, not a spoofed From address.
- Owner sign-in: GitHub OAuth with state + PKCE, numeric owner ID, repo ownership and push checks, exact origin. Inbox login creates a distinct one-hour random session whose hash is stored privately. The browser stores the session only in memory; refreshing requires sign-in. Decap manages its own GitHub authorization separately.

The public admin landing page contains only the public content counts and links. The real content editor uses Decap's standard UI. The actual contact inbox is the custom responsive application. No login bypass or local fake data is included in production.

## Editable content and CRUD

| Section | Browser-editable content |
| --- | --- |
| Profile & homepage | Identity, tagline, email, website, location, biography, photo, resume, roles, CTAs, home highlights |
| Projects | Create/read/update/delete/reorder projects, categories, URLs, feature lists, images, technology tags, featured status |
| Skills | Create/read/update/delete/reorder categories and skills |
| Services | Create/read/update/delete/reorder descriptions, deliverables and methods |
| Experience | Create/read/update/delete/reorder roles, organization, dates and responsibilities |
| Education | Create/read/update/delete/reorder institutions, qualifications, dates and status |
| Certifications & languages | Create/read/update/delete/reorder credentials and languages |
| Social directory | Create/read/update/delete/reorder profiles, categories, icons, handles, and featured status |
| Activity | Create/read/update/delete/reorder professional activity and links |
| Page copy & SEO | Page titles, descriptions, headings and introductions |
| Appearance & navigation | Theme (dark/light/system), blue/violet/teal palette, navigation labels/order, home section visibility |
| Private contact inbox | Create manual enquiries, view/search/filter/page enquiries, update status and private notes, reply using email, archive or permanently delete; retry failed notifications |

Content lists are edited inside Decap file collections. Open the relevant collection and file entry, use Add item, edit, remove or reorder, then Publish. Singleton profile and settings entries are edited rather than deleted. The page templates, routing, CSS, fixed UI copy and OAuth/service credentials remain source or service configuration; this is not a drag-and-drop page builder.

Submitted enquiry text is preserved as received. Admin edits status and private notes, not the visitor's original message. Manually created enquiries do not send an email unless you use your email client separately. The Reply by email button opens your email client.

## One-time setup

### 1. Back up and preview

Clone the existing live repo to a *new* folder to avoid overwriting a divergent local repository:

```powershell
git clone https://github.com/codesbyabhay/portfolio.git portfolio-studio
cd portfolio-studio
git status
```

Review and compare the current live files. Extract this ZIP and copy all files inside its project folder into the cloned repository root, including hidden `.github`, `.gitignore`, and `.nojekyll`. Never copy another repository's `.git` folder. Keep your previous version as a backup. If the old repository still contains `assets/js/projects.js` and `assets/js/social-links.js`, remove those unused files. Do not force-push.

Install Python 3.12+ (on Windows, select Add Python to PATH), Node.js 22+ and Git. In VS Code Terminal:

```powershell
python scripts/serve.py
```

Open http://127.0.0.1:8000/portfolio/ and http://127.0.0.1:8000/portfolio/admin/. Ctrl+C stops the preview. Local preview serves the real public pages, but actual OAuth and contact APIs intentionally require the published GitHub Pages origin.

### 2. Secure GitHub and Cloudflare

Enable 2FA/passkeys and review recovery options for both accounts. Do not grant repository write access to anyone besides you. Review Settings → Collaborators and existing tokens/deploy keys. The Worker denies users whose numeric GitHub account ID or username is not the configured owner, or who lack repository ownership/push permission.

Open https://api.github.com/users/codesbyabhay and confirm your numeric `id`; alternatively:

```powershell
(Invoke-RestMethod "https://api.github.com/users/codesbyabhay").id
```

Create a Worker named `codesbyabhay-portfolio-auth` on https://dash.cloudflare.com/ using Workers & Pages. Deploy a starter Worker to reserve its `workers.dev` address. Copy the **actual** HTTPS origin, for example `https://codesbyabhay-portfolio-auth.<your-subdomain>.workers.dev` (replace placeholders). No custom domain is required for the Worker.

### 3. Register GitHub OAuth App

Go to https://github.com/settings/developers → OAuth Apps → New OAuth App.

| Field | Value |
| --- | --- |
| Application name | CodesByAbhay Portfolio Admin |
| Homepage URL | https://codesbyabhay.github.io/portfolio/admin/ |
| Authorization callback URL | your actual Worker origin + `/callback` |

Register, copy the Client ID, generate a client secret, and keep both for Step 7. Never put secrets into GitHub or chat. The scope is `public_repo`, which can grant access to your other public repositories too; it is not repository-scoped. Do not request broad `repo` or `workflow` scopes.

### 4. Create the private D1 database

This edition needs private persistence because GitHub Pages cannot securely store contact form submissions. D1 is **not** used for the public portfolio content.

From the cloned project root:

```powershell
cd oauth-worker
npx wrangler login
npx wrangler d1 create codesbyabhay-contact-inbox
```

Copy the returned database ID into `oauth-worker/wrangler.toml` at `database_id`. Keep binding `INBOX` and database name unchanged. For an existing database, use its existing ID rather than creating another.

Apply the schema to the real remote database (this creates tables and indexes without storing any sample data):

```powershell
npx wrangler d1 execute codesbyabhay-contact-inbox --remote --file schema.sql
```

If asked to confirm, verify the database name first. You can see the private tables in the authorized Cloudflare dashboard. Never export real messages into this repository.

### 5. Create Turnstile anti-spam protection

In the Cloudflare dashboard, open Turnstile and add a managed widget. Use hostname `codesbyabhay.github.io` (no scheme, slash or `/portfolio/`). Copy the public site key into `TURNSTILE_SITE_KEY` in Wrangler and keep the secret key for Step 7.

The Worker performs server-side token validation, hostname/action checks, a rolling daily cap of 90 saved website messages and a rolling per-email cap of 5 messages/hour. CAPTCHA is mandatory for the public inbox to reduce abuse; the old FormSubmit CAPTCHA setting was removed. This does not guarantee protection from all abuse, and deleting messages also removes them from the count. For additional protection configure Cloudflare rate-limiting rules/account usage alerts as appropriate.

### 6. Set up direct email notifications through Resend

Create an account at https://resend.com/. Add and verify a sending domain or subdomain you actually control, such as a dedicated notification subdomain of `codesbyabhay.com`. Add the exact DNS records provided by Resend to your DNS provider and wait for verification. Do not replace unrelated DNS records. Create an API key restricted to sending, preferably restricted to the verified domain.

Set `MAIL_FROM` to an address on the verified domain (e.g. `CodesByAbhay Portfolio <portfolio@notify.codesbyabhay.com>` **only if that subdomain is actually verified**). Set `MAIL_TO` to `codesbyabhay@gmail.com`.

A new visitor's email is not used as the sender. It is used as Reply-To. Resend's test sender may only send to the registered account address until a sending domain is verified; a verified domain is required for a proper production setup. An API key or DNS verification cannot be inferred or generated on your behalf.

### 7. Configure and deploy the Worker

Use Wrangler (from `oauth-worker/`) because this is a **multi-module Worker** that imports `contact.mjs`. Do not paste only worker.mjs into the dashboard editor without its imported module.

In `wrangler.toml` configure:

| Variable | Value |
| --- | --- |
| ADMIN_ORIGIN | https://codesbyabhay.github.io (fixed origin, no path) |
| REPOSITORY | codesbyabhay/portfolio |
| OAUTH_ORIGIN | Exact HTTPS Worker origin, no trailing slash |
| OWNER_GITHUB_ID | Your numeric GitHub account ID, quoted string |
| database_id | Actual ID of private D1 database |
| MAIL_FROM | Resend-verified sending address |
| MAIL_TO | codesbyabhay@gmail.com |
| TURNSTILE_SITE_KEY | Your public Turnstile site key |

Then deploy and supply the missing secrets using the following commands. Wrangler prompts for secret values. Do not type them into command lines as arguments or commit them to source.

```powershell
npx wrangler deploy
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put TURNSTILE_SECRET
npx wrangler deploy
cd ..
```

Verify the Worker URL is the same as `OAUTH_ORIGIN` and the OAuth callback registration. Visit Worker origin + `/health`. "OAuth Worker configured." means the basic variables exist; it does not prove GitHub authorization, D1 migrations, Turnstile or email delivery. Review Worker deployment and bindings in Cloudflare.

### 8. Connect the frontend

Edit `admin/config.yml` (JSON syntax is also valid YAML). Replace only:

```json
"base_url": "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev"
```

with the actual HTTPS Worker origin. The contact form and inbox read this same public endpoint. Leave `repo`, `branch`, `auth_endpoint` and `site_domain` as configured. The Worker controlled recipient `MAIL_TO` must be updated separately if you change the profile email through Decap.

### 9. Test, publish via GitHub Actions

Run locally:

```powershell
python scripts/build.py --snapshots
python -m unittest discover -s tests -p "test_*.py"
node --test tests/oauth.test.mjs tests/inbox.test.mjs
```

Browser tests require Chromium and Playwright. They use mock external services for contact/inbox tests; this does not bypass production authentication.

```powershell
python -m pip install playwright==1.52.0
python -m playwright install chromium
python tests/browser_check.py
```

In the repository's Settings → Pages → Build and deployment set **Source: GitHub Actions**. Ensure GitHub Actions is enabled. The workflow validates JSON, builds static pages, runs backend and browser QA, bundles the pinned Decap CMS package and publishes only the generated `_site` artifact. It does not deploy the Worker or upload SQL/Worker source as a Pages asset.

Review all changes and compare with your previous site:

```powershell
git status
git diff
git add .
git diff --cached --stat
git commit -m "Upgrade portfolio with premium CMS and private contact inbox"
git push origin main
```

Only push when you approve the replacement. Reconcile any remote changes; never force-push as a routine fix. Confirm the Pages workflow completes successfully.

### 10. Live acceptance checklist (required before relying on the contact system)

1. Visit the deployed site and all eleven pages, test theme/navigation, filter projects/social profiles, verify the original resume and image.
2. Open `/portfolio/admin/` and then the content editor. Sign in with your authorized GitHub account, add a temporary project, publish, verify it, edit and remove it; verify the final deployment. The editor uses Decap CMS and the custom dashboard links to it.
3. Visit `/portfolio/admin/inbox.html` and sign in. It should start with actual empty or existing private records, never sample records.
4. Submit a clearly labeled test enquiry from `/portfolio/contact.html` with Turnstile verification. Verify the thank-you alert and homepage return, exact original content in the inbox, and actual receipt of the notification at `codesbyabhay@gmail.com`.
5. Open the message, update its status/notes, save, reload the session and verify persistence. Search/filter, create a manual entry, archive/delete the test enquiry. Confirm Reply-To is the visitor's email.
6. If Resend rejects an email, the enquiry should remain saved with Failed/Pending status. After fixing the provider, use Retry email. Provider Accepted means the API accepted the notification, not guaranteed mailbox delivery. Resend idempotency keys prevent duplicate sends within its documented retention period; later manual retries can duplicate email if its prior acceptance was not recorded.
7. Test that an unauthorized GitHub account cannot sign into either editor or inbox and cannot access private message endpoints.
8. Sign out. Refresh requires a new inbox session. No contact data should be found in GitHub files, generated HTML or Pages artifacts.

## Daily management

- Use the dashboard for portfolio content and contact inbox. Publishing portfolio content triggers a GitHub commit and asynchronous Pages build; inbox changes take effect immediately in D1.
- New media uploads go to `assets/uploads/`. Local raster formats and PDF are validated; 25 MB limit. Do not delete referenced media. SVG uploads are not supported, to reduce active-content risks.
- External images/icons are retained from the original source, with local placeholder or initials fallback. External URLs can change independently of the site. Upload your real project screenshots.
- Use Git history to revert mistakes. Public Git history retains previous public content and uploaded PDFs; do not publish private material.
- Visitors are informed that Cloudflare and Resend process contact details. Restrict database access, delete enquiries no longer needed, and review data retention/privacy requirements. The application has no public inbox listing and no contact message backups in Git.
- No admin data is cached by the API. The public dashboard is not itself an access barrier; the server verifies every inbox request.

## Security and costs

Owner-only content editing relies on GitHub account security, repository permissions, and the OAuth Worker. The inbox uses a random hashed session (one-hour expiration), verifies the exact origin and session for each request, validates fields and uses parameterized D1 statements. Sign-out revokes the current session. To revoke all inbox sessions after a suspected compromise, use the trusted Cloudflare D1 console: `DELETE FROM inbox_sessions;` and revoke the OAuth app within GitHub. Protect other projects that share the GitHub Pages origin and all credentials. This is not a guarantee against compromised accounts, devices or future vulnerabilities.

The previous no-database/FormSubmit approach is replaced only for the contact system: Workers + D1 + Turnstile + Resend enable server-side email plus private inbox. The public site uses no custom runtime or database for content. GitHub Pages, Decap, Workers, D1, Turnstile and Resend have options intended for free-tier use; usage limits, DNS/domain costs and future terms apply. Do not assume a lifetime-free service or guaranteed email delivery. Avoid paid upgrades unless intended.

## Files

```
portfolio/
├── index.html, about.html, projects.html, skills.html, services.html
├── experience.html, education.html, social-links.html, activity.html
├── contact.html, 404.html, robots.txt, sitemap.xml, .nojekyll
├── admin/
│   ├── index.html             # generated custom overview
│   ├── editor.html, editor.js # Decap editor
│   ├── inbox.html, inbox.js   # authenticated private inbox
│   └── config.yml             # content schema and Worker origin
├── assets/
│   ├── css/style.css          # one source stylesheet
│   ├── js/main.js, contact.js
│   ├── documents/Abhay-Singh-Resume.pdf
│   ├── images/abhay-singh.webp, favicon.svg, project-placeholder.svg
│   └── uploads/
├── data/                      # authoritative JSON content
├── oauth-worker/
│   ├── worker.mjs, contact.mjs # OAuth + contact API
│   ├── schema.sql             # private D1 schema only, no actual records
│   └── wrangler.toml
├── scripts/build.py, serve.py
├── tests/test_site.py, oauth.test.mjs, inbox.test.mjs, browser_check.py
├── .github/workflows/pages.yml
├── README.md, TEST-REPORT.md
└── .gitignore
```

The root HTML files are generated snapshots for easy viewing. JSON is the source of truth. Actions generates `_site/`; the Decap vendor script is bundled from its pinned npm version during deployment and is not included unverified in the ZIP. Do not hand-edit generated pages to change public content. Use Decap or JSON and regenerate. The static frontend keeps all paths under `/portfolio/`; 404 has explicit project-root links to work at nested nonexistent paths.

## Troubleshooting

| Issue | What to check |
| --- | --- |
| Contact form unavailable | Worker origin, D1 binding, Turnstile site/secret keys, Resend key, verified sender and fixed recipient; verify the published origin. |
| Inbox setup required | Actual Worker URL in admin/config.yml, OAuth configuration and D1 database binding. |
| GitHub OAuth popup denied | Exact callback /callback, authorized GitHub account, numeric ID, owner login and public repo permissions. |
| Contact saved but email failed | Resend sender verification, API key, quota and mailbox; use inbox Retry email. |
| Content not updating | GitHub Actions status, content validation, branch main, Pages source Actions. |
| Editor bundle missing | The pinned Decap bundle is packaged during Actions; use the published site. |
| Direct email link works but online form not active | The direct mailto link is an independent fallback, not a website submission. Finish service setup. |
| Git push rejected | Fetch and integrate remote changes or clone fresh; do not force-push. |

Official docs:
- https://decapcms.org/docs/backends-overview/
- https://decapcms.org/docs/collection-file/
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
- https://developers.cloudflare.com/d1/
- https://developers.cloudflare.com/d1/worker-api/
- https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- https://developers.cloudflare.com/workers/configuration/secrets/
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/docs/dashboard/domains/introduction
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

## Edit the portrait and image effects

Open `assets/css/style.css` and search for **STUDIO EDITION**. Adjust the following CSS custom properties in that section's first `:root` block. No additional stylesheet is required.

```css
--studio-float-distance: 14px;     /* Vertical distance above its resting point */
--studio-float-duration: 6s;       /* Full up/down cycle */
--studio-portrait-zoom: 1.045;     /* Hover magnification, 4.5% */
--studio-portrait-tilt: 5deg;      /* Maximum cursor tilt, clamped by JavaScript to 0–12 */
--studio-motion-duration: .55s;   /* Smooth tilt and zoom transition */
--studio-glow-strength: .28;      /* Blue portrait shadow opacity, 0–1 */
```

The animation is `studioAirFloat` and uses the individual CSS `translate` property, so it does not replace the separate perspective/rotation transform applied by mouse movement. `studioFrameShimmer` animates the border gradient and `studioShine` adds an occasional subtle light pass. Project hover zoom is set by the `.public-site .project-card:hover .project-image` rule (default 1.055). The pointer-tilt implementation is inside `assets/js/main.js` and runs only on fine pointers, never touch input or reduced-motion mode.

At 640px and under the default float height becomes 7px and duration 7 seconds; edit the mobile media query to change those values too. Reduced-motion preferences disable the floating, shimmer, cursor tilt and animated transitions. Use 0px float distance or 0deg tilt to disable those specific effects manually.

The hero/profile image is your existing uploaded portrait, not a generated identity. Existing project image URLs are preserved: their illustrative labels prevent them being mistaken for actual product screenshots. Use the CMS to upload real project screenshots, then remove or revise the illustrative label in the page template if appropriate.

## Visual redesign workflow

Public pages use the generated `public-site` and `page-<name>` body classes. All homepage content remains sourced from the editable JSON and settings; the page structure is generated by `scripts/build.py`. Edit source templates rather than generated snapshots, because GitHub Actions regenerates all pages on publish. After editing templates or CSS, run:

```sh
python scripts/build.py --snapshots
python -m unittest discover -s tests -p 'test_*.py'
node --test tests/oauth.test.mjs tests/inbox.test.mjs
```

The new visual design does not introduce a framework or change the backend configuration. If you already configured an OAuth Worker, D1, Turnstile or Resend, preserve your actual settings instead of copying placeholder configuration over them. Preserve any newer CMS JSON edits, updated resume, uploaded media, and deployed Worker secrets. The exact public origin, repository name and allowed GitHub owner in your existing Worker should remain unchanged.

