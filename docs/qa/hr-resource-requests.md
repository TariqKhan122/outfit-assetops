# HR resource request verification

The change starts at `828d3734bb9ea46969f3039e37a67df8acf39f4a` on `feat/ui-ux-enhancement`. See the [assessment, user stories, permissions, workflow and API contracts](../requirements/hr-resource-requests.md).

- The backend compiled and all 12 migrations applied to fresh PostgreSQL 19 test databases. The two additive migrations also applied to the existing fictional review database.
- All seven custody integration cases passed. They cover a scoped HR review and shortage, independent purchase approval, two accepted receipts and partial issues, reconciliation, rejection, direct-issue and cross-department denial, one-winner serialized fulfillment, and employee acknowledgment. Assertions check request and receipt notifications, decision audit evidence, and legacy stock and custody controls.
- Frontend lint and the production build passed. The targeted Playwright run reported six passes and four profile-specific skips for desktop and emulated Android. It covered the shared workspace, directory and identity, custody, procurement, and report drill-downs. Backend lint passed and the existing PostgreSQL adapter printed a non-failing concurrent-query deprecation warning.

AC-12 and AC-13 remain open for the outstanding manual accessibility, physical-device, and staging acceptance procedures. Hosted verification for this enhancement remains pending.

## Fictional walkthrough screenshots

The browser walkthrough submitted a high-priority employee request, denied the employee direct entry to the HR desk, reviewed stock under the HR grant, approved two units, and issued one serialized unit. The employee then opened the mobile inbox and acknowledged custody. The remaining unit stays on the request. The dashboard and request screens use the existing design system with responsive filters, priority indicators, and keyboard-accessible scroll regions.

- [Employee request form](hr-resource-screenshots/desktop-employee-request-form.png)
- [HR queue](hr-resource-screenshots/desktop-hr-dashboard.png) and [live stock check](hr-resource-screenshots/desktop-hr-stock-check.png)
- [Partial serialized handover](hr-resource-screenshots/desktop-hr-partial-handover.png)
- [Mobile HR desk](hr-resource-screenshots/mobile-hr-dashboard.png) and [employee notification](hr-resource-screenshots/mobile-employee-notification.png)

The desktop and 390 CSS pixel mobile HR dashboard samples passed axe and page-width checks. Physical-device and assistive-technology acceptance still follow the separate manual procedure.
