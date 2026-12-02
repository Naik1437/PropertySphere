# Git and releases

Use short-lived feature or fix branches from main. Open a PR linked to an issue using the assessment issue template and include the affected assessment IDs, test evidence and migration notes in the PR template.

Once the history is approved for publication, a repository administrator must protect `main`. Require one independent approval, dismiss stale approvals, require conversation resolution and up-to-date required checks, and prevent force pushes and branch deletion. Apply these rules to administrators as well. Select the `node`, `python`, `dependency-audit`, `migration-policy` and `integration` check contexts after GitHub Actions has reported them. Verify the rules with an open PR. The PR author cannot supply their own approval.

Add new Prisma migrations with the schema change. The PR check rejects edits to existing migration SQL. The integration job applies migrations to a fresh disposable PostgreSQL instance, seeds test data and runs the live incident and Newman workflows. For schema changes, also verify an upgrade from the previous release. For destructive changes, use a staged expand-and-contract migration and verify a backup restore before release. Apply reviewed migrations with prisma migrate deploy and record the result.

After local verification, tag a reviewed release commit with an annotated semantic version using git tag -a vX.Y.Z -m "PropertySphere vX.Y.Z". Record the SHA, test results, migration notes and remaining limitations. Create the tag when the revision meets the release checks.
