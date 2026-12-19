# setup-gungraun Knowledge Base

## Overview

GitHub Action (Linux runners only) that installs `gungraun-runner` and Valgrind.
TypeScript ESM, bundled with `@vercel/ncc` into `dist/`, tested with Jest.

## Structure

```text
src/           # action source; entry point is src/main.ts
__tests__/     # Jest tests, one *.test.ts per src module (not under src/)
__mocks__/     # Jest mocks (@actions/github)
scripts/       # POSIX shell helpers called by .github/workflows/test.yml
dist/          # committed ncc bundle, referenced by action.yml
.bumpversion/  # version bump config (updates package.json)
```

## Where To Look

| Task                          | Location                                   | Notes                                        |
| ----------------------------- | ------------------------------------------ | -------------------------------------------- |
| Add or change an action input | `action.yml`, `src/inputs.ts`, `README.md` | Keep all three in sync                       |
| Install flow and strategies   | `src/install.ts`                           | `installRunner`, `installValgrind`           |
| Distro package managers       | `src/platform.ts`                          | `PackageManagerVisitor`, `PackagesInstaller` |
| Shared helpers                | `src/utils.ts`                             | `bail`, `retry`, logging                     |
| CI matrix and shell helpers   | `.github/workflows/test.yml`, `scripts/`   | `__tests__/scripts.test.ts` covers scripts   |

## Conventions

- Tests live in `__tests__/`, mirroring `src/` module names. `jest.config.mjs`
  only scans that directory.
- Relative imports in `src/` and tests use the `.js` extension (ESM,
  `nodenext`); Jest maps it back to `.ts`.
- TypeScript strict mode is on; unused variables and parameters must be prefixed
  `_` (ESLint).
- Package managers are handled through the visitor pattern in `src/platform.ts`:
  add a new manager by implementing the visitor, not by branching on names.
- Do not add comments to new code unless asked; the existing JSDoc stays.
- Node `>=24` (`.node-version`); `action.yml` runs `node24`.

## Anti-Patterns

- Do not hand-edit `dist/`. Regenerate it with `npm run build` and commit it
  with the source change; CI (`build:check`) fails on any diff.
- Do not change `version` in `package.json` by hand; use the bumpversion config.
- Do not add non-Linux code paths; `src/main.ts` rejects other platforms.

## Commands

```bash
npm run build          # tsc + ncc into dist/
npm run build:check    # build, then fail if dist/ changed
npm run check          # type-check only
npm run lint           # eslint
npm run format:write   # prettier (CI runs format:check)
npm test               # jest (ESM, needs --experimental-vm-modules; use the script)
npm run test:coverage  # jest with coverage
```

## Notes

- Git hooks (`simple-git-hooks`): pre-commit runs format, lint and
  `build:check`; pre-push runs format, lint, test, build and `npm install`.
- User-facing changes go in `CHANGELOG.md`.

## Local Rules

Load additional rules from `.opencode/AGENTS.md` (git-ignored, local). Treat it
like this file and use your Read tool to load it.
