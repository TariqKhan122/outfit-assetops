# Administrator and operator guide

## Set up the pilot

1. Start with the [installation and deployment runbook](deployment.md). Provision the pilot separately from the fictional demo and bootstrap the first administrator through the approved secret channel.
2. In the workspace, set up the Lahore office, departments and storage locations. Review the configured currency and time zone. PKR and Asia/Karachi are the approved pilot defaults. Add employee records through the validated directory import or individual forms. Review rejected rows before committing a batch.
3. Invite users and assign the smallest role and scope they need. Keep example accounts in the fictional demo. Review alternate approval routes with the workflow owner, verify the approver can see the right records, and exercise self-approval denial. Review access after employee transfers and revoke account access on offboarding while retaining required history.
4. Set up categories, items, vendors and location-specific reorder rules. Reconcile physical opening stock before posting it. Register serialized assets and verify the printed labels against the asset lookup. Reconcile balances to movement references and document exceptions.
5. Confirm approval routes and limits, emergency issuance authority, offboarding and custody procedures, reminder timings, scanner coverage, retention, recovery and management ownership with the people named in the [decision register](../discovery/decision-log.md). Phase 00 approvals are design inputs. Record operational confirmation separately.

## Operate and support

- Review pending requests, receipts, overdue custody, maintenance and variance approvals through the relevant workspace. Use Insights to investigate scope-filtered queues and activity.
- Handle an access complaint by checking account status, active role grants and resource location, department or ownership. Use the request ID and time of the failure when opening a support incident. Reproduce with a fictional account before changing scope.
- Handle stock corrections through authorized adjustments, reversals and count workflows. Keep the original posting and reference. Escalate discrepancies between ledger and balance before further posting.
- Confirm scanner signatures and reminder runs are current. Monitor the application and rehearse restoration using the [runbook](deployment.md).
- Use the [permission matrix](../security/permissions.md), [ERD](../database/erd.md), [Prisma schema](../../backend/prisma/schema.prisma) and [API index](../api/README.md) for troubleshooting and integration review.
