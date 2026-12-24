export type RefTargetKind = "section" | "caption" | "environment" | "item";

export interface RefTargetsConfig {
  sections: string[];
  captions: string[];
  environments: string[];
  items: boolean;
  detectNewtheorem: boolean;
}

export interface RefLabelPlacementConfig {
  /** "inside": \section{Title\label{...}}, "after": \section{Title}\label{...} */
  section: "inside" | "after";
  /** "inside": \caption{Text\label{...}}, "after": \caption{Text}\label{...} */
  caption: "inside" | "after";
  /** "afterBegin": \begin{env}\label{...}, "nextLine": \begin{env}\n  \label{...} */
  environment: "afterBegin" | "nextLine";
}

export type RefCommandsConfig = Record<string, string[]>;

export interface RefPrefixesConfig {
  section: string;
  caption: string;
  tableCaption: string;
  equation: string;
  item: string;
  environment: string;
  [key: string]: string;
}

export interface RefCandidate {
  kind: RefTargetKind | "label";
  /** Command or environment name (e.g. "section", "caption", "equation", "theorem", "item") */
  commandName: string;
  /** Existing label name if already labeled; undefined if unlabeled */
  label?: string;
  /** Human-readable preview text */
  preview: string;
  /** 0-based line number */
  line: number;
  /** Offset in the document where `\label{...}` should be inserted when unlabeled */
  labelInsertOffset: number;
  /** Whether to insert on a new indented line before `\label{...}` */
  insertOnNextLine: boolean;
  /** Suggested prefix for the InputBox prompt */
  suggestedPrefix: string;
  /** Enclosing environment name (e.g. "figure" or "table" for `\caption`) */
  enclosingEnv?: string;
  /** Nearest preceding section title (for context in documentation popup) */
  enclosingSection?: string;
  /** Surrounding LaTeX source lines around `line` for documentation preview */
  contextSnippet: string;
}

export const DEFAULT_REF_TARGETS: RefTargetsConfig = {
  sections: [
    "part",
    "chapter",
    "section",
    "subsection",
    "subsubsection",
    "paragraph",
    "subparagraph"
  ],
  captions: ["caption"],
  environments: [
    "equation",
    "align",
    "gather",
    "multline",
    "eqnarray",
    "flalign",
    "figure",
    "table",
    "theorem",
    "lemma",
    "proposition",
    "corollary",
    "definition",
    "remark",
    "example"
  ],
  items: true,
  detectNewtheorem: true
};

export const DEFAULT_REF_COMMANDS: RefCommandsConfig = {
  ref: ["section", "caption", "environment", "item"],
  eqref: [
    "environment:equation",
    "environment:align",
    "environment:gather",
    "environment:multline",
    "environment:eqnarray",
    "environment:flalign"
  ],
  pageref: ["section", "caption", "environment", "item"],
  cref: ["section", "caption", "environment", "item"],
  Cref: ["section", "caption", "environment", "item"],
  autoref: ["section", "caption", "environment", "item"],
  nameref: ["section", "caption", "environment"],
  figref: ["caption:figure", "environment:figure"],
  tabref: ["caption:table", "environment:table"]
};

export const DEFAULT_REF_LABEL_PLACEMENT: RefLabelPlacementConfig = {
  section: "inside",
  caption: "inside",
  environment: "afterBegin"
};

export const DEFAULT_REF_PREFIXES: RefPrefixesConfig = {
  section: "sec:",
  caption: "fig:",
  tableCaption: "tab:",
  equation: "eq:",
  item: "item:",
  environment: ""
};

const MATH_ENV_NAMES = new Set([
  "equation",
  "align",
  "gather",
  "multline",
  "eqnarray",
  "flalign"
]);

function isEscaped(text: string, offset: number): boolean {
  let count = 0;
  let i = offset - 1;
  while (i >= 0 && text[i] === "\\") {
    count++;
    i--;
  }
  return count % 2 === 1;
}

/**
 * Replaces LaTeX `%` comments with spaces of identical length so all
 * character offsets and line numbers remain 1-to-1 with `text`.
 */
export function maskLatexComments(text: string): string {
  const chars = text.split("");
  let inComment = false;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === "\n") {
      inComment = false;
      continue;
    }
    if (!inComment && chars[i] === "%" && !isEscaped(text, i)) {
      inComment = true;
    }
    if (inComment && chars[i] !== "\r") {
      chars[i] = " ";
    }
  }
  return chars.join("");
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, hi);
}

function skipWhitespace(text: string, pos: number): number {
  while (pos < text.length && /\s/.test(text[pos])) {
    pos++;
  }
  return pos;
}

function skipBalancedGroup(
  text: string,
  pos: number,
  openChar: string,
  closeChar: string
): { open: number; close: number } | undefined {
  const open = skipWhitespace(text, pos);
  if (open >= text.length || text[open] !== openChar) {
    return undefined;
  }
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i++;
      continue;
    }
    if (text[i] === openChar) {
      depth++;
    } else if (text[i] === closeChar) {
      depth--;
      if (depth === 0) {
        return { open, close: i };
      }
    }
  }
  return undefined;
}

/**
 * Extracts non-starred `\newtheorem{envName}` environment names from a LaTeX file.
 */
export function detectNewtheoremEnvs(text: string): Set<string> {
  const masked = maskLatexComments(text);
  const envs = new Set<string>();
  const re = /\\newtheorem\s*\{([a-zA-Z][a-zA-Z0-9_-]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(masked)) !== null) {
    envs.add(match[1]);
  }
  return envs;
}

function cleanPreview(raw: string): string {
  return raw
    .replace(/\\label\s*\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function extractFirstLabel(
  masked: string,
  start: number,
  end: number
): { name: string; offset: number } | undefined {
  const slice = masked.slice(start, end);
  const m = /\\label\s*\{([^}]+)\}/.exec(slice);
  if (!m) {
    return undefined;
  }
  return { name: m[1].trim(), offset: start + m.index };
}

function suggestPrefixForEnv(
  envName: string,
  prefixes: RefPrefixesConfig
): string {
  if (prefixes[envName] !== undefined) {
    return prefixes[envName];
  }
  if (MATH_ENV_NAMES.has(envName)) {
    return prefixes.equation ?? "eq:";
  }
  if (envName === "figure") {
    return prefixes.caption ?? "fig:";
  }
  if (envName === "table") {
    return prefixes.tableCaption ?? "tab:";
  }
  return prefixes.environment ?? "";
}

/**
 * Extracts surrounding lines around `targetLine` (0-based) for display in
 * VS Code's completion documentation panel, similar to TexLab / LaTeX Workshop.
 */
export function extractContextSnippet(
  lines: string[],
  targetLine: number,
  beforeLines: number = 2,
  afterLines: number = 5
): string {
  const start = Math.max(0, targetLine - beforeLines);
  const end = Math.min(lines.length - 1, targetLine + afterLines);
  const width = String(end + 1).length;
  const out: string[] = [];
  for (let i = start; i <= end; i++) {
    const lineNo = String(i + 1).padStart(width, " ");
    const marker = i === targetLine ? ">" : " ";
    out.push(`${marker} ${lineNo} | ${lines[i]}`);
  }
  return out.join("\n");
}

/**
 * Scans a LaTeX document (ignoring `%` comments) for existing `\label{...}`
 * definitions and unlabeled referenceable targets (sections, captions,
 * environments, and enumerate `\item`s).
 */
export function scanLatexRefTargets(
  text: string,
  targets: RefTargetsConfig = DEFAULT_REF_TARGETS,
  placement: RefLabelPlacementConfig = DEFAULT_REF_LABEL_PLACEMENT,
  prefixes: RefPrefixesConfig = DEFAULT_REF_PREFIXES,
  extraEnvs?: ReadonlySet<string>
): { candidates: RefCandidate[]; existingLabels: Set<string> } {
  const masked = maskLatexComments(text);
  const lineStarts = buildLineStarts(text);
  const lines = text.split(/\r?\n/);

  const sectionSet = new Set(targets.sections);
  const captionSet = new Set(targets.captions);
  const envSet = new Set(targets.environments);
  if (targets.detectNewtheorem) {
    for (const env of detectNewtheoremEnvs(text)) {
      envSet.add(env);
    }
  }
  if (extraEnvs) {
    for (const env of extraEnvs) {
      envSet.add(env);
    }
  }

  const candidates: RefCandidate[] = [];
  const existingLabels = new Set<string>();
  const claimedLabelOffsets = new Set<number>();

  // Record all \label{...} in document first
  const allLabels: Array<{ name: string; offset: number }> = [];
  const labelRe = /\\label\s*\{([^}]+)\}/g;
  let lm: RegExpExecArray | null;
  while ((lm = labelRe.exec(masked)) !== null) {
    const name = lm[1].trim();
    existingLabels.add(name);
    allLabels.push({ name, offset: lm.index });
  }

  // Track environment spans using a stack
  interface EnvFrame {
    name: string;
    startOffset: number;
    afterBeginOffset: number;
    optionalTitle?: string;
    endOffset: number;
    depth: number;
  }
  const envStack: EnvFrame[] = [];
  const completedEnvs: EnvFrame[] = [];

  const envTokenRe = /\\(begin|end)\s*\{([^}]+)\}/g;
  let em: RegExpExecArray | null;
  while ((em = envTokenRe.exec(masked)) !== null) {
    const kind = em[1];
    const envName = em[2].trim();
    if (kind === "begin") {
      let afterBegin = em.index + em[0].length;
      let optionalTitle: string | undefined;
      // Skip optional [...] (e.g. \begin{theorem}[Main])
      const opt = skipBalancedGroup(masked, afterBegin, "[", "]");
      if (opt) {
        optionalTitle = cleanPreview(text.slice(opt.open + 1, opt.close));
        afterBegin = opt.close + 1;
      }
      // Skip fixed {...} immediately following \begin{alignat}{2}
      const fixed = skipBalancedGroup(masked, afterBegin, "{", "}");
      if (fixed && envName === "alignat") {
        afterBegin = fixed.close + 1;
      }
      envStack.push({
        name: envName,
        startOffset: em.index,
        afterBeginOffset: afterBegin,
        optionalTitle,
        endOffset: text.length,
        depth: envStack.length
      });
    } else {
      for (let i = envStack.length - 1; i >= 0; i--) {
        if (envStack[i].name === envName) {
          const frame = envStack.splice(i, 1)[0];
          frame.endOffset = em.index;
          completedEnvs.push(frame);
          break;
        }
      }
    }
  }
  // Any unclosed environments
  while (envStack.length > 0) {
    completedEnvs.push(envStack.pop()!);
  }

  const findEnclosingEnv = (offset: number): string | undefined => {
    let best: EnvFrame | undefined;
    for (const env of completedEnvs) {
      if (env.startOffset < offset && offset < env.endOffset) {
        if (!best || env.startOffset > best.startOffset) {
          best = env;
        }
      }
    }
    return best?.name;
  };

  // 1. Scan sections and captions
  const cmdRe = /\\([a-zA-Z]+)(\*)?/g;
  let cm: RegExpExecArray | null;
  while ((cm = cmdRe.exec(masked)) !== null) {
    const cmdName = cm[1];
    const isStarred = cm[2] === "*";
    if (isStarred) {
      continue;
    }
    const isSection = sectionSet.has(cmdName);
    const isCaption = captionSet.has(cmdName);
    if (!isSection && !isCaption) {
      continue;
    }

    let pos = cm.index + cm[0].length;
    // Skip optional short title [...]
    const opt = skipBalancedGroup(masked, pos, "[", "]");
    if (opt) {
      pos = opt.close + 1;
    }
    const arg = skipBalancedGroup(masked, pos, "{", "}");
    if (!arg) {
      continue;
    }

    const enclosingEnv = findEnclosingEnv(cm.index);
    const kind: RefTargetKind = isSection ? "section" : "caption";

    // Check for \label{...} inside {...} or immediately after }
    let foundLabel = extractFirstLabel(masked, arg.open + 1, arg.close);
    if (!foundLabel) {
      const afterPos = skipWhitespace(masked, arg.close + 1);
      if (masked.startsWith("\\label", afterPos)) {
        const trailing = extractFirstLabel(
          masked,
          afterPos,
          Math.min(masked.length, afterPos + 200)
        );
        if (trailing && trailing.offset === afterPos) {
          foundLabel = trailing;
        }
      }
    }

    if (foundLabel) {
      claimedLabelOffsets.add(foundLabel.offset);
    }

    const placeMode = isSection ? placement.section : placement.caption;
    const labelInsertOffset =
      placeMode === "inside" ? arg.close : arg.close + 1;

    let suggestedPrefix: string;
    if (isSection) {
      suggestedPrefix = prefixes.section ?? "sec:";
    } else if (enclosingEnv === "table") {
      suggestedPrefix = prefixes.tableCaption ?? "tab:";
    } else {
      suggestedPrefix = prefixes.caption ?? "fig:";
    }

    const candLine = offsetToLine(lineStarts, cm.index);
    candidates.push({
      kind,
      commandName: cmdName,
      label: foundLabel?.name,
      preview: cleanPreview(text.slice(arg.open + 1, arg.close)),
      line: candLine,
      labelInsertOffset,
      insertOnNextLine: false,
      suggestedPrefix,
      enclosingEnv,
      contextSnippet: extractContextSnippet(lines, candLine, 1, 5)
    });
  }

  // 2. Scan target environments
  for (const env of completedEnvs) {
    if (!envSet.has(env.name)) {
      continue;
    }

    // Find first unclaimed \label inside this environment
    const envLabel = allLabels.find(
      l =>
        !claimedLabelOffsets.has(l.offset) &&
        l.offset >= env.afterBeginOffset &&
        l.offset < env.endOffset
    );
    if (envLabel) {
      claimedLabelOffsets.add(envLabel.offset);
    }

    // Build preview from optional title or first non-empty body line
    let preview = env.optionalTitle ? `[${env.optionalTitle}]` : "";
    if (!preview) {
      const bodyLines = masked
        .slice(env.afterBeginOffset, env.endOffset)
        .split("\n")
        .map(l => cleanPreview(l))
        .filter(l => l.length > 0);
      preview = bodyLines[0] ?? `\\begin{${env.name}}`;
    }

    const envLine = offsetToLine(lineStarts, env.startOffset);
    const envEndLine = offsetToLine(lineStarts, env.endOffset);
    const envAfterLines = Math.min(8, Math.max(4, envEndLine - envLine));
    candidates.push({
      kind: "environment",
      commandName: env.name,
      label: envLabel?.name,
      preview,
      line: envLine,
      labelInsertOffset: env.afterBeginOffset,
      insertOnNextLine: placement.environment === "nextLine",
      suggestedPrefix: suggestPrefixForEnv(env.name, prefixes),
      contextSnippet: extractContextSnippet(lines, envLine, 2, envAfterLines)
    });
  }

  // 3. Scan \item inside enumerate environments
  if (targets.items) {
    for (const env of completedEnvs) {
      if (env.name !== "enumerate") {
        continue;
      }
      const slice = masked.slice(env.afterBeginOffset, env.endOffset);
      const itemRe = /\\item(?![a-zA-Z])/g;
      const itemMatches: Array<{ offset: number; afterItem: number }> = [];
      let im: RegExpExecArray | null;
      while ((im = itemRe.exec(slice)) !== null) {
        const absOffset = env.afterBeginOffset + im.index;
        let afterItem = absOffset + 5;
        const opt = skipBalancedGroup(masked, afterItem, "[", "]");
        if (opt) {
          afterItem = opt.close + 1;
        }
        itemMatches.push({ offset: absOffset, afterItem });
      }

      for (let i = 0; i < itemMatches.length; i++) {
        const cur = itemMatches[i];
        const nextBoundary =
          i + 1 < itemMatches.length ? itemMatches[i + 1].offset : env.endOffset;
        const itemLabel = allLabels.find(
          l =>
            !claimedLabelOffsets.has(l.offset) &&
            l.offset >= cur.afterItem &&
            l.offset < nextBoundary
        );
        if (itemLabel) {
          claimedLabelOffsets.add(itemLabel.offset);
        }

        const itemPreview = cleanPreview(
          masked.slice(cur.afterItem, nextBoundary).split("\n")[0] ?? ""
        );
        const itemLine = offsetToLine(lineStarts, cur.offset);
        candidates.push({
          kind: "item",
          commandName: "item",
          label: itemLabel?.name,
          preview: itemPreview || "\\item",
          line: itemLine,
          labelInsertOffset: cur.afterItem,
          insertOnNextLine: false,
          suggestedPrefix: prefixes.item ?? "item:",
          enclosingEnv: "enumerate",
          contextSnippet: extractContextSnippet(lines, itemLine, 1, 4)
        });
      }
    }
  }

  // 4. Include any remaining standalone \label{...}
  for (const lbl of allLabels) {
    if (claimedLabelOffsets.has(lbl.offset)) {
      continue;
    }
    const line = offsetToLine(lineStarts, lbl.offset);
    const lineStart = lineStarts[line];
    const lineEnd =
      line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length;
    candidates.push({
      kind: "label",
      commandName: "label",
      label: lbl.name,
      preview: cleanPreview(text.slice(lineStart, lineEnd)) || lbl.name,
      line,
      labelInsertOffset: lbl.offset,
      insertOnNextLine: false,
      suggestedPrefix: "",
      enclosingEnv: findEnclosingEnv(lbl.offset),
      contextSnippet: extractContextSnippet(lines, line, 2, 4)
    });
  }

  // Sort by line order and attach nearest preceding section title
  candidates.sort((a, b) => a.line - b.line);
  let currentSection: string | undefined;
  for (const c of candidates) {
    if (c.kind === "section") {
      currentSection = c.preview;
    } else if (currentSection) {
      c.enclosingSection = currentSection;
    }
  }
  return { candidates, existingLabels };
}

/**
 * Filters scanned candidates according to `catex.ref.commands[commandName]`.
 *
 * Allowed entries may be broad kinds (`"section"`, `"caption"`, `"environment"`, `"item"`)
 * or qualified targets (`"environment:equation"`, `"section:chapter"`, `"caption:figure"`).
 */
export function filterCandidatesForCommand(
  candidates: RefCandidate[],
  commandName: string,
  commandsConfig: RefCommandsConfig
): RefCandidate[] {
  const allowed = commandsConfig[commandName];
  if (!allowed || allowed.length === 0) {
    return candidates;
  }
  const allowedSet = new Set(allowed);

  return candidates.filter(c => {
    if (c.kind === "label") {
      // Standalone labels: include if allowed includes "label" or any broad kind
      // or matches enclosingEnv (e.g. environment:equation)
      if (allowedSet.has("label")) {
        return true;
      }
      if (c.enclosingEnv && allowedSet.has(`environment:${c.enclosingEnv}`)) {
        return true;
      }
      return (
        allowedSet.has("section") ||
        allowedSet.has("caption") ||
        allowedSet.has("environment") ||
        allowedSet.has("item")
      );
    }

    if (allowedSet.has(c.kind)) {
      return true;
    }
    if (allowedSet.has(`${c.kind}:${c.commandName}`)) {
      return true;
    }
    if (
      c.kind === "caption" &&
      c.enclosingEnv &&
      allowedSet.has(`caption:${c.enclosingEnv}`)
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Checks whether the cursor at `cursorChar` on `lineText` is inside `\<refCmd>{...}`
 * (for any `refCmd` in `refCommandNames`).
 */
export function findEnclosingRefCommand(
  lineText: string,
  cursorChar: number,
  refCommandNames: Iterable<string>
): { commandName: string; replaceStartChar: number; replaceEndChar: number } | undefined {
  const refSet = new Set(refCommandNames);
  const before = lineText.slice(0, cursorChar);
  const m = /\\([a-zA-Z]+)\{([^{}]*)$/.exec(before);
  if (!m) {
    return undefined;
  }
  const cmdName = m[1];
  if (!refSet.has(cmdName)) {
    return undefined;
  }
  const contentStart = m.index + cmdName.length + 2; // after `\` + cmdName + `{`
  const after = lineText.slice(cursorChar);
  const closeIdx = after.indexOf("}");
  const contentEnd = closeIdx !== -1 ? cursorChar + closeIdx : cursorChar;
  return {
    commandName: cmdName,
    replaceStartChar: contentStart,
    replaceEndChar: contentEnd
  };
}
