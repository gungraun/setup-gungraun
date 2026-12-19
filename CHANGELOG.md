<!--
Added for new features.
Changed for changes in existing functionality.
Deprecated for soon-to-be removed features.
Removed for now removed features.
Fixed for any bug fixes.
Security in case of vulnerabilities.
-->

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](http://keepachangelog.com/en/1.0.0/)
and this project adheres to
[Semantic Versioning](http://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Support macOS runners (`macos-26`, `macos-26-intel`) with the `builder`
  Valgrind strategy. On macOS, `valgrind-version` selects the
  `gungraun/valgrind-builder` asset by its label.
- If no builder asset matches, the error lists the Valgrind versions available
  for the arch and platform.

## [1.1.4] - 2026-12-15

- ([#88]): Update dependencies and fix security vulnerabilities.

[#88]: https://github.com/gungraun/setup-gungraun/pull/88

## [1.1.3] - 2026-08-01

### Fixed

- ([#60]): Pass github token through to binstall installation strategy

[#60]: https://github.com/gungraun/setup-gungraun/pull/60

## [1.1.2] - 2026-07-31

### Fixed

- ([#57]): Improve resilience and diagnostics when resolving Valgrind source
  versions. Use git:// sourceware transport instead of https. Use random retry
  delay.
- ([#57]): Install findutils on zypper based distros

[#57]: https://github.com/gungraun/setup-gungraun/pull/57

## [1.1.1] - 2026-07-23

### Changed

- ([#50], [#52]): Migrate from CJS to ESM
- ([#52] and various other PRs): Update project dependencies: @actions/core,
  @actions/exec, @actions/github, @actions/io, @actions/tool-cache, shell-quote,
  @eslint/js, @types/node, @vercel/ncc, eslint, jest, prettier, ts-jest,
  typescript-eslint

[#50]: https://github.com/gungraun/setup-gungraun/pull/50
[#52]: https://github.com/gungraun/setup-gungraun/pull/52

## [1.1.0] - 2026-06-11

### Changed

- ([#33]): Avoid GitHub error annotations for recoverable strategy-level
  failures. Emit a GitHub error annotation only when the last runner or Valgrind
  install strategy fails.
- ([#33]): Prefix action log messages with `setup-gungraun:` for info, warning,
  and error output.
- Update dependencies

[#33]: https://github.com/gungraun/setup-gungraun/pull/33

## [1.0.2] - 2026-04-29

### Added

- Retry logic for Octokit requests with configurable retry count for higher
  resilience against network errors.

### Changed

- Package installations no longer run silently
- Improved debugging output: `isDebug()` now also checks `ACTIONS_STEP_DEBUG`
  and `RUNNER_DEBUG` environment variables (not just `GUNGRAUN_ACTION_DEBUG`)
- `DEBUGINFOD_URLS` is now read from `/etc/debuginfod/*.urls` files instead of
  being hardcoded to archlinux's URL
- Updated dependency `typescript-eslint` to v8.59.1

### Fixed

- Addressed security warnings from repo code scanning

## [1.0.1] - 2026-04-21

### Changed

- Upgrade @actions/core to v2, @actions/exec to v2, @actions/github to v8,
  @actions/io to v2, @actions/tool-cache to v3

### Fixed

- Fix a dependency vulnerability undici <=6.23.0 with severity: high by updating
  @actions/github to v8

## [1.0.0] - 2026-04-21

### Added

- Initial release
