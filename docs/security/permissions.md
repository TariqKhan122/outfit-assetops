# Phase 02 permission policy

| Capability | Permission and scope |
|---|---|
| Liveness, readiness and API description | Public; minimal responses and no account or data access |
| Login and redeem access | Public entry points with exact Origin check and throttles |
| Own session, sign out and password change | An active user and unexpired, unrevoked server session |
| List, invite, reset and deactivate accounts or replace grants | Active global administrator with a valid session. Self-deactivation, own grant replacement, and self-reset through the admin route are disallowed. |
| Read sites | Global administrator or inventory, manager and auditor grants for that site |
| Read department or location | Global administrator or a directory reader grant that covers the record. A grant restricted to the other scope dimension must also name the desired record to list it. |
| Read employees and employee totals | Global administrator, inventory/manager/auditor grant meeting every restriction on that grant, or employee permission for own record |
| Change directories and import the employee roster | Global administrator |

Each role grant holds its own scope. Combining roles cannot borrow another role's access to a site, department, location or action. Directory mutation is centralized with administration in this phase. Procurement and IT roles receive operational permissions when their domains are implemented. Business approval remains independent of technical administration and the database disallows self-approval.

Account activation and reset use 30-minute one-time tokens. PostgreSQL stores SHA-256 digests of random 256-bit session and activation tokens. Passwords use versioned Argon2id profiles with individual salts and constant-time comparison. Sessions expire after eight hours, are created on login, and are revoked on logout, reset, password change, grant changes and deactivation. Production requires an HTTPS application origin and uses Secure, HttpOnly, SameSite=Lax cookies. Body size is bounded. API failures expose a correlation ID and generic server errors.

The login limit is 10 attempts per submitted account and 40 per connection IP per 15 minutes. The development relay uses the backend peer address. Production ingress and trusted client-address handling require an approved topology before real-user rollout. Do not configure untrusted forwarded addresses. Recovery uses administrator-provided access codes while email and SSO remain undecided. Set the retention schedule for audit, throttle and expired session records before production onboarding.
