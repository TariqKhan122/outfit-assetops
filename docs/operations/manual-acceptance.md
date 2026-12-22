# Manual release acceptance

Use the hosted fictional pilot after access and staging are authorized. Record the candidate SHA, browser and OS versions, device model, screen reader version, role, task, observed result and any defect. Include an artifact only if it contains fictional data.

## AC-12

- On Windows, use NVDA with a supported desktop browser. Navigate sign-in and the active workspace by keyboard and by headings and landmarks. Check skip link, focus order, visible focus, focus restoration, and table headers. Trigger validation and a successful update in inventory, maintenance and custody, and record whether labels, instructions, errors and status changes are announced.
- On a physical Android device use Chrome and TalkBack. On a physical iPhone use Safari and VoiceOver. Repeat the role-appropriate inventory, maintenance and custody tasks with touch, portrait and landscape, and zoom. Check form and modal readability, touch targets, scroll containment, announcements, action discoverability and recovery after validation failures.
- Record each pass or finding with a reproducible task. Re-test fixes on the affected device and screen reader. Phase 09 automated reflow, browser and axe evidence is available in the [hardening report](../qa/phase-09.md).

## AC-13

- Sponsor and operations owners confirm hosting, data residency, access and retention for records, exports, attachments, backups and logs. Confirm the supported browser/device matrix, scanning setup, backup schedule and service targets.
- Rehearse deployment, migration, access, scanner health, observability and rollback on the authorized staging host using the [runbook](deployment.md). Record elapsed time, evidence and alert recipients. Obtain approval before production deployment, merge, tag or release.
