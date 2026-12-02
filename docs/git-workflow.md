# Git and releases

Use short-lived feature or fix branches from main. Open a PR linked to an issue and include the affected assessment IDs and test evidence. When the remote is authorized, protect main with one independent review, passing checks and no force pushes. Remote enforcement is pending.

Add new Prisma migrations with the schema change. Preserve applied migrations. Validate fresh installs and upgrades with a disposable database. For destructive changes, use a staged expand-and-contract migration and verify a backup restore before release. Apply reviewed migrations with prisma migrate deploy and record the result.

After local verification, tag a reviewed release commit with an annotated semantic version using git tag -a vX.Y.Z -m "PropertySphere vX.Y.Z". Record the SHA, test results, migration notes and remaining limitations. Create the tag when the revision meets the release checks.
