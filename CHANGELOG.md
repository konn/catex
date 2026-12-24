# Change Log

## [Unreleased]

Requires the next release of Generic Input Method (`registerScopeProvider`).

### Changed

- Greek (`:`), image (`;`) and font (`@`) completions are only triggered in math by default, and never in the arguments of `\label`, `\ref`- and `\cite`-like commands. Configurable with `context.onlyIn` / `context.notIn`, which replace `context.skipInComments` etc.
- `$` is closed by VS Code's own auto-closing pairs, so that a single backspace deletes an empty `$|$`.

### Fixed

- Characters typed right after `$` no longer end up behind the closing `$`.

## [0.1.1] - 2026-12-23

### Added

- YaTeX-style `\*ref` completion with automatic `\label` insertion (`Ctrl+C S`, `extension.catex.ref`, and inline `\ref{` / `\Cref{` / `\eqref{` completion alongside TexLab / LaTeX Workshop, with surrounding source context preview in the documentation panel).
- Configurable `catex.ref.targets`, `catex.ref.commands`, `catex.ref.labelPlacement`, `catex.ref.prefixes`, `catex.ref.scanWorkspace`, and `catex.ref.inlineCompletionMode`.
- Support for `.sty` and `.cls` files (`tex`, `plaintex`, `doctex`, `latex-expl3` language IDs) across all CaTeX completions, `$` auto-closing, and workspace `\newtheorem` scanning.

## [0.1.0] - 2026-12-22

### Added

- Smart `$` auto-closing in LaTeX (`catex.autoCloseDollar`, default `true`): automatically inserts matching `$`, upgrades `$|$` to `$$|$$`, skips over closing `$`, and ignores escaped `\$` and `%` comments.
- Default context guards (`skipInComments: true`, `skipAfterEscape: true`) for image (`;`), greek (`:`), and font (`@`) completions.
- Pure Mocha unit test suite (`npm run test:unit`).

### Fixed

- Fixed command ID typo (`extension.complete.catex.section`) and font settings title in `package.json`.
- Replaced deprecated `util.isString` and avoided mutating frozen `WorkspaceConfiguration` objects.
- Modernized TypeScript, ESLint, Mocha, and removed unused legacy runtime dependencies (0 `npm audit` vulnerabilities).
