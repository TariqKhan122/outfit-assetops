# Release candidate checklist

Use the acceptance criteria and Phase 10 evidence for the exact revision under review. Record owners, dates and artifacts alongside any approvals.

- [ ] Identify the immutable candidate SHA, repository destination, deployment configuration and application version.
- [x] Verify hosted candidate CI for `58411658b5f87f7661a34eac70395050130b1def`. PostgreSQL 17 migrations, isolated integration suites, browser coverage, dependency review and all three image builds passed. [GitHub Actions run](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50990169360)
- [ ] Demonstrate the fictional evaluator workflows and role-scope denial to the designated business and engineering signatories.
- [ ] Attach physical-device and screen-reader results to AC-12.
- [ ] Confirm staging enforcement of TLS, ingress, scanner availability, environment isolation, backup schedules, recovery and alerts.
- [ ] Rehearse migration and application rollback on staging. Confirm retention, restore evidence, cutover sign-off and operational ownership against AC-13.
- [ ] Review open findings and record remediation evidence.
- [ ] Obtain separate authorization for each GitHub push and each external pull request action, merge, tag, release or deployment.

See the [QA record](../qa/phase-10.md), [operations runbook](deployment.md) and [manual acceptance procedure](manual-acceptance.md).
