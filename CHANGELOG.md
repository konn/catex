# Change Log

## [0.1.0] - 2026-12-22

### Added

- Smart `$` auto-closing in LaTeX (`catex.autoCloseDollar`, default `true`): automatically inserts matching `$`, upgrades `$|$` to `$$|$$`, skips over closing `$`, and ignores escaped `\$` and `%` comments.
- Default context guards (`skipInComments: true`, `skipAfterEscape: true`) for image (`;`), greek (`:`), and font (`@`) completions.
- Pure Mocha unit test suite (`npm run test:unit`).

### Fixed

- Fixed command ID typo (`extension.complete.catex.section`) and font settings title in `package.json`.
- Replaced deprecated `util.isString` and avoided mutating frozen `WorkspaceConfiguration` objects.
- Modernized TypeScript, ESLint, Mocha, and removed unused legacy runtime dependencies (0 `npm audit` vulnerabilities).
