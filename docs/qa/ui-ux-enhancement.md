# Outfit AssetOps UI enhancement

The local enhancement branch starts at verified delivery commit `4346835d460fc79d1f5a2061523ca57959428fcd`. The redesign uses Outfit AssetOps branding, a shared workspace frame, a permission-aware navigation rail, responsive controls, account and notification shortcuts, and a common table, form, status and feedback treatment. The authentication screens use a shared branded layout with keyboard-accessible password visibility. The workspace prioritizes scoped metrics by role and links through to the existing filtered reports. Counts and notifications come from the existing authorized API endpoints.

The shared confirmation dialog preserves the intent of the existing approval, cancellation, archive, account and correction prompts. The browser owns modal focus handling. The dialogs call the existing API operations, which enforce permission, integrity and transaction rules.

## Visual review

The comparison uses fictional data from the local review database. Desktop captures are 1440 x 1000 CSS pixels. The mobile capture uses the emulated Pixel 7 profile.

| Screen | Before | After |
| --- | --- | --- |
| Sign-in | [Desktop](ui-ux-screenshots/before-sign-in.png) | [Desktop](ui-ux-screenshots/after-sign-in.png) |
| Workspace | [Desktop](ui-ux-screenshots/before-workspace.png) | [Desktop](ui-ux-screenshots/after-workspace.png) · [Mobile](ui-ux-screenshots/after-mobile.png) |
| Inventory | [Desktop](../operations/screenshots/inventory.png) | [Desktop](ui-ux-screenshots/after-inventory.png) |

## Verification

- Frontend ESLint, Next.js production build and its TypeScript check passed.
- The final targeted Playwright run passed 12 cases with six profile-specific skips. It covered sign-in and logout, directory archive cancellation and confirmation, scoped dashboard drill-down and filtered export, opening stock and QR-label access, mobile inventory, employee request through inspected return, and maintenance intake and release.
- The compatibility scenario passed desktop Chromium, Chrome, Edge and Firefox, Pixel Chromium and emulated iPhone WebKit. Desktop and Pixel scans reported zero axe violations in the sampled workspace states. Desktop also checked 320 CSS pixel reflow and skip-link focus across all seven workspaces.
- The broader first run passed the foundation, procurement and stock-control workflows. Follow-up fixed two navigation test selectors and the account menu's accessible name. The final rerun covered the affected workflows and shared shell.
- A separate Chromium review opened all seven workspaces and signed in as each of the six fictional roles. It checked tablet reflow, mobile navigation and Escape, password visibility, and axe on sign-in and account activation. The final build is running against the separate fictional review database.

## Acceptance boundaries

AC-12 remains open for physical devices and manual screen-reader review. AC-13 remains open for target staging validation, live attachment scanning and operational sign-off. The [manual acceptance procedure](../operations/manual-acceptance.md) and [Phase 10 evidence](phase-10.md) retain those conditions.
