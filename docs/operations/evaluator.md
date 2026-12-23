# Evaluator walkthrough

Prepare an isolated local database ending in `_demo` or `_test` and use the fictional seed and a locally generated password as described in the [setup guide](../../README.md#postgresql-and-accounts). Keep the dataset isolated from every real environment. All demo account addresses end in `example.test`.

| Sign in as | Exercise | Expected evidence |
|---|---|---|
| Samira Qureshi, administrator | View the workspace, directory and role grants. Review the permissions and Lahore defaults. | Account scopes and functional navigation. |
| Zayan Mir, inventory | Search for `DEMO-LHR-0002`, open history, verify the label and check the paper balance. | Asset lookup and opening stock with a corresponding ledger reference. |
| Noor Gill, employee | Submit a supply request and review existing custody. | Scoped requests and custody, with unrelated resources hidden. |
| Mira Siddiqui, HR Officer | Review a request within scope and check the approval history. | Independent approval recorded with a decision and actor. |
| Hamza Naveed, procurement | Link a shortage to procurement, then record a partial receipt. | The remaining quantity and receipt history reconcile. |
| Asad Saleem, IT | Review lifecycle work for a scoped asset. | Maintenance history and transition controls reflect the asset state. |

Use Insights with permitted grants to reconcile dashboard totals against report filters, export the same selection, and review audit and notifications. Verify a denied action with an account lacking the grant. Reset the demo by creating a new isolated database. Never load a copy of a real roster or stock register into the walkthrough.

## Screenshots

[Inventory catalog with two fictional items](screenshots/inventory.png) and [Insights while the dashboard loads](screenshots/insights.png) were captured in desktop Chromium from the local production-mode web build.

For final business acceptance, demonstrate the serialized workflow from employee request through approval, order, partial receipt, issue, acknowledgment, inspected return and maintenance or retirement. Then demonstrate consumable receipt, issue, transfer, low-stock review, physical count, approved adjustment and report. Include a rejected operation in each path and show the relevant audit and movement records. Record the evaluator and signatory outcome in the release checklist.
