# Software Bill of Materials (SBOM)

CycloneDX **1.5** JSON SBOMs generated from the locked npm dependency graphs (`package-lock.json`) on **2026-12-30**.

| Application | SBOM File | Unique Components | Known `npm audit` Vulnerabilities |
|---|---|---:|---|
| `@securechat/api` (`backend/`) | [backend.cdx.json](./backend.cdx.json) | 263 | 0 critical, 4 high (Prisma CLI chain — see [security docs](../security/README.md)) |
| `@securechat/web` (`frontend/`) | [frontend.cdx.json](./frontend.cdx.json) | 105 | 0 |

Each component entry includes:
- `name` and `version`
- `purl` (Package URL, e.g., `pkg:npm/express@5.3.0`)
- `scope` (`required` for runtime dependencies, `optional` for dev dependencies)
- `licenses` (SPDX expression when declared in lockfile)
- `hashes` (`SHA-512` integrity hash converted from npm lockfile SRI when present)

## Regenerating

Re-run SBOM generation whenever `backend/package-lock.json` or `frontend/package-lock.json` changes (e.g., via `@cyclonedx/cyclonedx-npm` in CI or locally from the lockfiles), then review diffs and run `npm audit` in both `backend/` and `frontend/`.
