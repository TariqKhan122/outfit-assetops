# Requirements traceability matrix

## QA-03 review of SRS v1.1

| Source | Current evidence | Remaining boundary |
|---|---|---|
| FR-U01 and FR-U02, page 11, T09 and AC-10 | [Decision evidence and scoped audit exports](../qa/remediation-register.md#qa-03-decision-evidence). Integration cases verify references, actor and correlation, redaction and cross-site denial. | Applies to new events. Historical summaries remain unchanged. |
| Access matrix, page 12, FR-A02, FR-P01?P06, FR-S02?S06 | [Administrator comparison](../security/permissions.md#administrator-reconciliation-pending-srs-03). Inventory actions and global read scope differ from the proposed matrix. | SRS-03 pending stakeholder resolution. |
| API behavior, page 16 | [Generated operation contract](../api/phase-02.md#generated-contract-qa-03). The contract test resolves success and error schemas and verifies correlation headers. | Describes current HTTP behavior. No blanket 422 policy was adopted. |

The following phase evidence remains historical. AC-12 and AC-13, trusted ingress, company approval of public visibility and the QA-02 business decisions remain open.

## Phase 10 matrix

Reviewed against the SRS Version 1.1 and approved pilot decisions in Phase 10. The evidence column links historical verification to the applicable deliverables. The disposition records coverage and any outstanding release verification. See the [Phase 10 verification record](../qa/phase-10.md) for current results and blockers.

| ID | SRS page | Obligation | Delivery phase | Evidence reference | Phase 10 disposition |
|---|---:|---|---|---|---|
| FR-A01 | 5 | Mandatory | 02 | T01, T02 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-A02 | 5 | Mandatory | 02 | T01, T02 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-A03 | 5 | Mandatory | 02 | T01, T02 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-A04 | 5 | Mandatory | 02 | T01, T02 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-A05 | 5 | Mandatory | 02 | T01, T02 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-D01 | 5 | Mandatory | 02 | T02, AC-04 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-D02 | 5 | Mandatory | 02 | T02, AC-04 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-D03 | 5 | Mandatory | 02 | T02, AC-04 | [Phase 02 evidence](../qa/phase-02.md). |
| FR-C01 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C02 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C03 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C04 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C05 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C06 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C07 | 6 | Included by decision | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-C08 | 6 | Mandatory | 03 | T03, AC-05 | [Phase 03 evidence](../qa/phase-03.md). |
| FR-P01 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P02 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P03 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P04 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P05 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P06 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P07 | 7 | Mandatory | 04 | T04, AC-06 | [Phase 04 evidence](../qa/phase-04.md). |
| FR-P08 | 7 | Included by decision | 04 | T04, AC-06 | Phase 04 implementation evidence. Live scanner and retention sign-off open. |
| FR-I01 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I02 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I03 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I04 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I05 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I06 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I07 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-I08 | 8 | Mandatory | 05 | T05, T06, AC-07 | [Phase 05 evidence](../qa/phase-05.md). |
| FR-S01 | 9 | Mandatory | 04, 05 | T05, T07, AC-08 | [Phase 04](../qa/phase-04.md), [05](../qa/phase-05.md) and [06](../qa/phase-06.md) posting evidence. |
| FR-S02 | 9 | Mandatory | 06 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S03 | 9 | Mandatory | 06 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S04 | 9 | Mandatory | 06 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S05 | 9 | Mandatory | 06 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S06 | 9 | Mandatory | 03 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S07 | 9 | Mandatory | 06 | T05, T07, AC-08 | [Phase 06 evidence](../qa/phase-06.md). |
| FR-S08 | 9 | Mandatory | 03–06 | T05, T07, AC-08 | [Phase 04](../qa/phase-04.md), [05](../qa/phase-05.md) and [06](../qa/phase-06.md) posting evidence. |
| FR-M01 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M02 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M03 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M04 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M05 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M06 | 10 | Mandatory | 07 | T08, AC-09 | [Phase 07 evidence](../qa/phase-07.md). |
| FR-M07 | 10 | Optional, pending cadence | 07 | T08, AC-09 | Preventive reminder cadence awaits stakeholder confirmation. |
| FR-R01 | 11 | Mandatory | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-R02 | 11 | Mandatory | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-R03 | 11 | Mandatory | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-R04 | 11 | Mandatory | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-N01 | 11 | Mandatory | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-N02 | 11 | Included by decision | 08 | T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-U01 | 11 | Mandatory | 02–08 | T02, T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| FR-U02 | 11 | Mandatory | 02–08 | T02, T09, AC-10 | [Phase 08 evidence](../qa/phase-08.md). |
| NFR-01 | 17 | Mandatory | 01–10 as applicable | T01, AC-11 | Implemented controls. Both local dependency audits passed. |
| NFR-02 | 17 | Mandatory | 01–10 as applicable | T02 | Phase 09 API authorization evidence. Phase 10 hosted candidate CI passed. |
| NFR-03 | 17 | Mandatory | 01–10 as applicable | T04–T08 | Phase 09 database regression and concurrency evidence. |
| NFR-04 | 17 | Mandatory | 01–10 as applicable | AC-12 | [QA-05 local 100-client benchmark](../qa/remediation-register.md#qa-05-performance-and-acceptance-evidence) passed. Hosted pilot capacity and manual acceptance remain open. |
| NFR-05 | 17 | Mandatory | 01–10 as applicable | AC-13 | Local restore rehearsed. Hosted recovery, SLA and retention sign-off open. |
| NFR-06 | 17 | Mandatory | 01–10 as applicable | AC-12 | Automated browser and axe evidence. Manual screen-reader checks open. |
| NFR-07 | 17 | Mandatory | 01–10 as applicable | T02, T09, AC-06 | Implemented privacy controls and scan gate. Live scanner and retention sign-off open. |
| NFR-08 | 17 | Mandatory | 01–10 as applicable | AC-11, AC-13 | Phase 10 hosted quality gates passed. Candidate evidence in QA. |
| NFR-09 | 17 | Mandatory | 01–10 as applicable | AC-12 | Desktop and emulated mobile browser evidence. Physical devices open. |
| NFR-10 | 17 | Mandatory | 01–10 as applicable | AC-10, AC-13 | Health, request IDs and reminder observability available. Hosted alert routing open. |
| CO-01 | — | Accepted | 05 | T06, AC-07 | Phase 05 custody and offboarding evidence. |
| CO-02 | — | Conditional on clearance policy | 07 | T08, AC-09 | Phase 07 configurable clearance evidence. Operating policy confirmation open. |
| CO-03 | — | Accepted with integration boundary | 00, 02, 10 | AC-04, AC-13 | Directory import and isolated demo supported. Pilot roster and cutover approval open. |
| SUP-01 | — | Shortage and procurement linkage | 04, 05 | AC-07 | Phase 04–05 shortage and partial fulfillment evidence. |
| SUP-02 | — | Cross-department fulfillment | 02, 05 | T02, AC-07 | Phase 05 scoped fulfillment and denial evidence. |

## Phase 02 evidence

FR-A01–A05 and FR-D01–D03 are exercised through the [Phase 02 verification record](../qa/phase-02.md). The Phase 02 [ERD](../database/erd.md), [API contract](../api/phase-02.md) and [permission policy](../security/permissions.md) document the implementation. Later-phase workflow evidence and the final acceptance sweep remain scheduled in the matrix.

## Phase 03 evidence

FR-C01–C08, FR-S06 and the opening portion of FR-S01 and FR-S08 are covered in the [Phase 03 verification record](../qa/phase-03.md). Opening adjustments are recorded in inventory history. Routine receipts, issues, transfers and count variances continue in their assigned phases.

## Phase 04 evidence

FR-P01–P08, receiving portions of FR-S01 and FR-S08, and T04/AC-06 evidence are recorded in the [Phase 04 verification record](../qa/phase-04.md).

## Phase 05 evidence

FR-I01–I08, SUP-01, SUP-02, CO-01, the issuance and return portions of FR-S01/FR-S08, and T05, T06 and AC-07 are verified in the [Phase 05 verification record](../qa/phase-05.md).

## Phase 06 evidence

FR-S02 through FR-S05, FR-S07, and the transfer and adjustment portions of FR-S08 are covered by T07 and AC-08 in the [Phase 06 verification record](../qa/phase-06.md).

## Phase 07 evidence

FR-M01 through FR-M06 and configurable CO-02 are covered by T08 and AC-09 in the [Phase 07 verification record](../qa/phase-07.md). FR-M07 cadence remains a stakeholder decision.

## Phase 08 evidence

FR-R01 through FR-R04, FR-N01/FR-N02 and FR-U01/FR-U02 are verified through T09 and AC-10 in the [Phase 08 verification record](../qa/phase-08.md).

## HR completion evidence

The approved HR enhancement extends FR-I01 to FR-I04, FR-I08, SUP-01, FR-N01 and FR-U01 with an HR-only desk context. Regressions compare dashboard counts and filtered rows for mixed grants, exercise partial and full receipt reversals, and verify that receipts on fully fulfilled lines do not keep a request in the post-receipt queue. See [HR user stories and API contracts](hr-resource-requests.md) and [final QA evidence](../qa/hr-final.md).
