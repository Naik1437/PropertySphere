# Incident exercises

Use synthetic data in an isolated demo database. Save request IDs, relevant row counts and test output. These exercises await execution.

| Incident | Reproduction and evidence | Expected invariant |
|---|---|---|
| Incorrect availability | Activate overlapping leases concurrently against the same unit and inspect both responses and lease rows | Only one activation commits |
| Duplicate application | Submit the same applicant and unit twice simultaneously and inspect the application count | One row persists |
| Payment mismatch | Send a validly signed simulation callback with the wrong invoice amount, then retry the correct event twice | Wrong amount leaves invoice unpaid and matching replay creates one event |
| Document exposure | Request a synthetic contract as its tenant and as an unrelated account, then inspect response body and cache headers | Unrelated account receives no document |
| Failed lease workflow | Force invoice insertion failure in an isolated test database during simulated signing, then inspect the lease and invoice rows | Activation and associated writes roll back together |
