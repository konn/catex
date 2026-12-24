# AGENTS.md — `catex`

## Overview

CaTeX (`mr-konn.catex`) is a YaTeX-like LaTeX completion extension for VS Code built on top of [`vscode-generic-input-method`](../vscode-generic-input-method) (`mr-konn.generic-input-method`).

It provides:
- Trigger-based YaTeX completions in LaTeX:
  - `;` — Image completion (`defaults/images.json`)
  - `:` — Greek letter completion (`$GIM/defaults/greeks.json`)
  - `@` — Math font completion (`defaults/fonts.json`)
- QuickPick snippet completions with dynamic user dictionary registration:
  - `Ctrl+C S` — `\section{...}`-like commands (`defaults/sections.json`)
  - `Ctrl+C B` — `\begin{...}\end{...}` environments (`defaults/environments.json`)
  - `Ctrl+C L` — `{\Large ...}`-like commands (`defaults/larges.json`)
  - `Ctrl+C M` — `\maketitle`-like commands (`defaults/maketitles.json`)

## Architecture

- `src/extension.ts`: Activates `mr-konn.generic-input-method`, registers the `"latex"` expander (`LaTeXExpander`), and registers the trigger-based IMs (`greek`, `image`, `font`) and QuickPick completers (`section`, `environment`, `maketitle`, `large`).
- `src/catex_input_method.ts`: `CaTeXInputMethod` and `RegistererItem` — custom QuickPick UI that lets users register unknown LaTeX commands/environments with argument specs directly into Global/Workspace/WorkspaceFolder settings.
- `src/latex_expander.ts`: `LaTeXExpander`, `LaTeXInputMethodItem`, and `renderArgs` — converts LaTeX command definitions into VS Code `SnippetString`s with placeholders, choices, and selection wrapping.
- `src/latex_scope.ts`: Pure scanner for the innermost LaTeX scope (`math`, `text`, `key`, `verbatim`, `comment`), registered as `generic-input-method`'s scope provider for LaTeX.
- `src/auto_close_dollar.ts`: `$` auto-closing. Registers `$` as a VS Code auto-closing pair, so that it is handled synchronously with the keystroke, and fixes up the remaining cases with edits that never move the cursor. `src/dollar_logic.ts` holds the pure decision logic, `src/auto_closing_pairs.ts` collects the pairs contributed by other extensions (`setLanguageConfiguration` replaces the whole list).
- `src/definitions.ts`: Dictionary parsing, `$GIM/` and relative path expansion, right-biased deduplication, and command preview formatting.
- `src/latex_syntax.ts`: Enums and types (`ArgKind`, `ArgSpec`, `CommandType`, `LaTeXScope`).
- `src/escaped_string.ts`: Escapes `\`, `$`, `}` for safe insertion into `SnippetString`.
- `src/utils.ts`: JSON loading, `canonicalisePath` (resolving `$GIM/...`), and `uniquifyRightBiased`.
- `src/generic-input-method/`: Type declarations mirroring `vscode-generic-input-method`'s public API (`api.ts`, `input_method.ts`, `exception.ts`). Keep in sync with `../vscode-generic-input-method/src/`.
- `defaults/`: Built-in LaTeX dictionaries (`images.json`, `fonts.json`, `sections.json`, `environments.json`, `environment-shortcuts.json`, `larges.json`, `maketitles.json`).

## Commands

```bash
npm run compile        # TypeScript compilation (tsc -p ./)
npm run watch          # Watch mode compilation
npm run lint           # ESLint check on src/**/*.ts
npm run test:unit      # Fast Mocha unit tests (pure logic tests)
npm test               # Full VS Code extension integration tests
npm audit              # Check for dependency vulnerabilities
```

## Conventions & Guidelines

- **TypeScript strict mode** is enabled (`strict: true`, `noUnusedLocals: true`).
- **No runtime npm dependencies** unless genuinely imported by `src/`.
- **Do not use deprecated Node APIs** such as `util.isString` (use `isString` from `./utils` or `typeof x === "string"`).
- **Command IDs**: `generic-input-method` registers QuickPick commands as `extension.complete.<commandName>`, so `package.json` command declarations and keybindings must match `extension.complete.catex.<dict>`.
- **Scope awareness**: CaTeX trigger-based IMs (`;`, `:`, `@`) are only triggered in math (`context.onlyIn: ["math"]`) and skip escaped triggers (`\;`, `\:`, `\@`) by default.
- **Keep `src/generic-input-method/` in sync** whenever `../vscode-generic-input-method/src/api.ts` or `input_method.ts` types change.
