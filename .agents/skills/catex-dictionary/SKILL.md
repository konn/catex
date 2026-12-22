---
name: catex-dictionary
description: How to add, edit, and validate CaTeX LaTeX completion dictionaries (images, fonts, sections, environments, maketitles, larges).
---

# Maintaining CaTeX Dictionaries

## Dictionary Types

1. **Input Method dictionaries** (`defaults/images.json`, `defaults/fonts.json`, and `$GIM/defaults/greeks.json`):
   - Array of `{ "label": string, "body": string, "description"?: string, "type"?: "section" | "maketitle" | "environment" | "large" | "text", "args"?: ArgSpec[] }`.
   - `label` is the keystroke sequence typed after the trigger (`;`, `:`, `@`).
   - `body` is the LaTeX command name (without leading `\` unless `type === "text"`).
2. **Command dictionaries** (`defaults/sections.json`, `defaults/environments.json`, `defaults/maketitles.json`, `defaults/larges.json`):
   - Array of either plain command name strings (`"section"`) or objects:
     ```json
     {
       "name": "tabular",
       "args": [{ "kind": "fixed", "placeholder": "c" }],
       "contentPrefix": ""
     }
     ```
   - `args` entries can be `"fixed"`, `"optional"`, or `{ "kind": "fixed" | "optional", "placeholder"?: string, "candidates"?: string[], "prefix"?: string, "body"?: boolean }`.

## Validation Steps

1. Validate JSON syntax for all files in `defaults/`.
2. Ensure no unintended duplicate `label` / `name` keys (note: `uniquifyRightBiased` keeps the last occurrence).
3. Run `npm run compile && npm run lint && npm run test:unit`.
