# Futuristic Studio Edition — QA report

## Scope
Redesigned the previous Premium CRUD Inbox package, not the live GitHub repository. Preserved all data JSON, original photo, resume, the 35 exact directory URLs (33 personal and two organization links), 11 public pages, 11 CMS sections, owner-only GitHub OAuth, private D1 inbox and email notification flow. No new personal claims or private credentials were added.

Distinctive changes: blue-violet-cyan palette, editorial split hero, floating photo with pointer-controlled perspective tilt and animated frame, two-wide large-image project gallery, asymmetric capability section, skill rows, independent career timeline columns, compact social tiles, styled internal pages, updated admin overview with distinct inline module icons. Existing light/dark modes, mobile navigation, accessibility, filtering, contact and deployment architecture retained.

## Verified locally
| Check | Result |
| --- | --- |
| Python validation and static generator | PASS: 11 public pages, 4 projects, 35 unique directory links, 11 editable CMS sections |
| All seven Python tests | PASS, including redesigned structure, dynamic project CRUD roundtrip, correct local asset and navigation destinations, page titles, metadata, single authored CSS file, form fields, social URL uniqueness, and escaping |
| All eight Node tests | PASS: OAuth/owner permission, CAPTCHA/CORS/validation, private session and CRUD, rate limit, duplicate prevention, store-before-mail, mock mail acceptance and retry |
| JS syntax and Python compile | PASS |
| Original content and files | PASS, all data JSON, original portrait, resume, admin config, editor/inbox source, Worker source and contact script unchanged byte-for-byte |
| Local HTTP paths | PASS, all 26 routes checked (including home, direct page URLs, admin, shared assets, PDF, SEO files), plus nested custom 404 |
| Reduced motion, mobile CSS, CSS/JS float/tilt controls | Present and covered by source-level assertions; actual browser interaction still pending |
| Chromium browser test | BLOCKED: Chromium executable missing; Playwright browser download did not succeed in this environment. Existing browser QA and GitHub Actions workflow retained; run them before production deployment. No rendered screenshot/visual verification claimed. |
| Live OAuth and CMS | PENDING: owner must configure real GitHub App/Worker and deploy (or preserve existing configuration). |
| Live D1 / Turnstile / Resend | PENDING: real credentials, verified sender, database and deployment required. |
| Actual email receipt | PENDING: automated tests simulate provider and do not send email. |
| Remote project images / brand icon assets and external profiles | NOT LIVE VERIFIED: original URLs retained; local project-image and logo fallbacks remain. Images are labeled illustrative. |
| GitHub Pages deployment | NOT PERFORMED: user's repository not changed. |

15 automated Python/Node tests passed. Tests do not change the real repository, send real email or store real contact submissions. The online contact form fails closed until configured; the direct email link is a fallback, not a website enquiry saved to the inbox.

## Editing the effect
See README.md, "Edit the portrait and image effects". Profile motion variables are in the STUDIO EDITION section of the only stylesheet. The JavaScript pointer tilt is separate from the CSS float, with reduced-motion and fine-pointer checks.

## Deployment
Review all files and retain your latest live data and configured service settings. Run the GitHub Actions workflow, including its browser test, after verifying your Worker settings and deploying the backend. Confirm actual contact delivery and inbox retrieval with a test enquiry. No guarantee of live operation can be made before these steps.
