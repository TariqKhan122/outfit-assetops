# HR workflow completion and final QA

This review starts from `56c2cc74a7f2aeb149997550fa8eda411eeb189f` on `feat/ui-ux-enhancement`. The [HR user stories, acceptance criteria, scope, and API addendum](../requirements/hr-resource-requests.md) retain the original SRS baseline and document the proposed policy.

## Functional and regression evidence

The HR desk applies the same HR-only grant context to dashboard counts, the list, detail, availability, location choices, and request actions. The shared standard custody workspace continues to honor its existing role grants. The same net receipt eligibility query supplies the HR count and paginated received queue. It requires a positive unreversed acceptance on a line whose approved quantity exceeds posted fulfillment.

All seven targeted custody integration cases passed on PostgreSQL 19. The extended HR scenario covered mixed grants, out-of-scope denial, a partially reversed receipt, a fully reversed receipt, and a fulfilled received line while a separate unreceived line remained open. The existing cases covered independent approvals, two procurement receipts, concurrent stock operations, assignment, rejection, acknowledgment, and ledger reconciliation. Frontend and backend production builds and lint checks passed.

## SRS performance benchmark

Ran the unchanged Phase 09 workload on Windows with Node 24.24.0 and PostgreSQL 19.0. The dedicated benchmark database contained 10,000 assets and 50,000 movements. Each measurement used 100 authenticated clients and 300 timed requests.

| Route | p95 | SRS target | HTTP errors |
| --- | ---: | ---: | ---: |
| Serialized register | 319 ms | <500 ms | 0 |
| Stock balances | 291 ms | <500 ms | 0 |
| Bounded movement report | 643 ms | <2,000 ms | 0 |
| Dashboard | 1,429 ms | <2,000 ms | 0 |

## Browser workflow

In the fictional review database, an employee submitted a two-line request and a separate duplicate request. HR rejected the duplicate with a reason, checked stock for the two-line request, approved it, assigned a serialized monitor, and linked the unavailable toner demand to procurement. A manager independently approved the purchase request and order, the buyer issued the order, and Inventory posted the receipt. The HR queue surfaced the still-open request. HR issued one cartridge, verified partial fulfillment, and issued the remaining two. The employee saw the notification and acknowledged monitor custody on the mobile viewport. The administrator found the approval in filtered audit history.

- [Employee submission](hr-final-screenshots/01-employee-submission.png) and [HR rejection](hr-final-screenshots/02-hr-rejection.png)
- [Unavailable stock](hr-final-screenshots/03-hr-unavailable-stock.png), [linked procurement](hr-final-screenshots/04-hr-linked-procurement.png) and [independent approval](hr-final-screenshots/05-independent-approval.png)
- [Accepted receipt](hr-final-screenshots/06-received-procurement.png), [open-after-receipt queue](hr-final-screenshots/07-hr-open-after-receipt.png), [partial consumable issue](hr-final-screenshots/08-hr-partial-consumable-issue.png) and [final fulfillment](hr-final-screenshots/09-hr-final-fulfillment.png)
- [Mobile notifications](hr-final-screenshots/10-mobile-notifications.png), [mobile acknowledgment](hr-final-screenshots/11-mobile-acknowledgment.png) and [audit history](hr-final-screenshots/12-audit-history.png)

The browser completed order `HR-PO-AC74E9E9`, receipt `HR-RX-AC74E9E9`, and acknowledgment of fictional asset `REVIEW-MON-27-02`.

## Post-HR visual and accessibility review

Captured the final production frontend with fictional data at 1920 ? 1080 and 390 ? 844. All 36 sampled desktop and mobile states passed axe and page-width checks. The nine operational and administration workspaces also reflowed at 860 CSS pixels. The completed HR request reflowed at 320 CSS pixels and displayed the employee acknowledgment and review decision. The receipt queue cleared after final fulfillment.

The following timings measure one local Chromium navigation to the first rendered KPI. They describe the review workstation and are separate from the 100-client API benchmark.

| Role | Desktop KPI | Mobile KPI | Desktop capture | Mobile capture |
| --- | ---: | ---: | --- | --- |
| Administrator | 416 ms | 263 ms | [Desktop](hr-final-screenshots/desktop-dashboard-administrator.png) | [Mobile](hr-final-screenshots/mobile-dashboard-administrator.png) |
| Inventory | 278 ms | 151 ms | [Desktop](hr-final-screenshots/desktop-dashboard-inventory.png) | [Mobile](hr-final-screenshots/mobile-dashboard-inventory.png) |
| Employee | 342 ms | 113 ms | [Desktop](hr-final-screenshots/desktop-dashboard-employee.png) | [Mobile](hr-final-screenshots/mobile-dashboard-employee.png) |
| Manager | 253 ms | 171 ms | [Desktop](hr-final-screenshots/desktop-dashboard-manager.png) | [Mobile](hr-final-screenshots/mobile-dashboard-manager.png) |
| Procurement | 240 ms | 173 ms | [Desktop](hr-final-screenshots/desktop-dashboard-procurement.png) | [Mobile](hr-final-screenshots/mobile-dashboard-procurement.png) |
| IT | 157 ms | 139 ms | [Desktop](hr-final-screenshots/desktop-dashboard-it.png) | [Mobile](hr-final-screenshots/mobile-dashboard-it.png) |
| HR | 173 ms | 169 ms | [Desktop](hr-final-screenshots/desktop-dashboard-hr.png) | [Mobile](hr-final-screenshots/mobile-dashboard-hr.png) |

| Screen | Desktop capture | Mobile capture |
| --- | --- | --- |
| Sign-in | [Desktop](hr-final-screenshots/desktop-sign-in.png) | [Mobile](hr-final-screenshots/mobile-sign-in.png) |
| Activation | [Desktop](hr-final-screenshots/desktop-activation.png) | [Mobile](hr-final-screenshots/mobile-activation.png) |
| Directory | [Desktop](hr-final-screenshots/desktop-workspace-directory.png) | [Mobile](hr-final-screenshots/mobile-workspace-directory.png) |
| User access | [Desktop](hr-final-screenshots/desktop-workspace-user-access.png) | [Mobile](hr-final-screenshots/mobile-workspace-user-access.png) |
| Account | [Desktop](hr-final-screenshots/desktop-workspace-account.png) | [Mobile](hr-final-screenshots/mobile-workspace-account.png) |
| Inventory | [Desktop](hr-final-screenshots/desktop-workspace-inventory.png) | [Mobile](hr-final-screenshots/mobile-workspace-inventory.png) |
| Stock control | [Desktop](hr-final-screenshots/desktop-workspace-stock-control.png) | [Mobile](hr-final-screenshots/mobile-workspace-stock-control.png) |
| Requests and custody | [Desktop](hr-final-screenshots/desktop-workspace-requests-custody.png) | [Mobile](hr-final-screenshots/mobile-workspace-requests-custody.png) |
| Insights | [Desktop](hr-final-screenshots/desktop-workspace-insights.png) | [Mobile](hr-final-screenshots/mobile-workspace-insights.png) |
| Procurement | [Desktop](hr-final-screenshots/desktop-workspace-procurement.png) | [Mobile](hr-final-screenshots/mobile-workspace-procurement.png) |
| Maintenance | [Desktop](hr-final-screenshots/desktop-workspace-maintenance.png) | [Mobile](hr-final-screenshots/mobile-workspace-maintenance.png) |

[Completed mobile request and review decision](hr-final-screenshots/mobile-completed-request.png).

## Outstanding acceptance

The proposed HR policy awaits stakeholder confirmation. Hosted CI and PostgreSQL 17 verification for this revision await authorized push. AC-12 remains open for physical-device and screen-reader verification. AC-13 remains open for approved staging, live scanning, operational rehearsals, and business sign-off. See the [manual acceptance procedure](../operations/manual-acceptance.md).
