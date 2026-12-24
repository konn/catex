import * as path from "path";
import {
  CancellationToken,
  CompletionContext,
  CompletionItem,
  CompletionItemKind,
  CompletionItemProvider,
  MarkdownString,
  Position,
  QuickPickItem,
  Range,
  TextDocument,
  TextEditor,
  Uri,
  window,
  workspace,
  WorkspaceEdit
} from "vscode";
import {
  DEFAULT_REF_COMMANDS,
  DEFAULT_REF_LABEL_PLACEMENT,
  DEFAULT_REF_PREFIXES,
  DEFAULT_REF_TARGETS,
  detectNewtheoremEnvs,
  filterCandidatesForCommand,
  findEnclosingRefCommand,
  RefCandidate,
  RefCommandsConfig,
  RefLabelPlacementConfig,
  RefPrefixesConfig,
  RefTargetsConfig,
  scanLatexRefTargets
} from "./ref_scanner";

interface ScannedCandidate extends RefCandidate {
  uri: Uri;
  fileLabel: string;
}

interface RefQuickPickItem extends QuickPickItem {
  candidate: ScannedCandidate;
}

export type InlineRefCompletionMode = "unlabeledOnly" | "all" | "off";

export interface RefConfig {
  targets: RefTargetsConfig;
  commands: RefCommandsConfig;
  labelPlacement: RefLabelPlacementConfig;
  prefixes: RefPrefixesConfig;
  scanWorkspace: boolean;
  inlineCompletionMode: InlineRefCompletionMode;
}

export function getRefConfig(): RefConfig {
  const cfg = workspace.getConfiguration("catex.ref");
  const userTargets = cfg.get<Partial<RefTargetsConfig>>("targets");
  const userCommands = cfg.get<RefCommandsConfig>("commands");
  const userPlacement =
    cfg.get<Partial<RefLabelPlacementConfig>>("labelPlacement");
  const userPrefixes = cfg.get<Partial<RefPrefixesConfig>>("prefixes");

  return {
    targets: {
      sections: userTargets?.sections ?? DEFAULT_REF_TARGETS.sections,
      captions: userTargets?.captions ?? DEFAULT_REF_TARGETS.captions,
      environments:
        userTargets?.environments ?? DEFAULT_REF_TARGETS.environments,
      items: userTargets?.items ?? DEFAULT_REF_TARGETS.items,
      detectNewtheorem:
        userTargets?.detectNewtheorem ?? DEFAULT_REF_TARGETS.detectNewtheorem
    },
    commands:
      userCommands && Object.keys(userCommands).length > 0
        ? userCommands
        : DEFAULT_REF_COMMANDS,
    labelPlacement: {
      section: userPlacement?.section ?? DEFAULT_REF_LABEL_PLACEMENT.section,
      caption: userPlacement?.caption ?? DEFAULT_REF_LABEL_PLACEMENT.caption,
      environment:
        userPlacement?.environment ?? DEFAULT_REF_LABEL_PLACEMENT.environment
    },
    prefixes: {
      ...DEFAULT_REF_PREFIXES,
      ...(userPrefixes ?? {})
    } as RefPrefixesConfig,
    scanWorkspace: cfg.get<boolean>("scanWorkspace", true),
    inlineCompletionMode: cfg.get<InlineRefCompletionMode>(
      "inlineCompletionMode",
      "unlabeledOnly"
    )
  };
}

export function isRefCommand(commandName: string): boolean {
  const { commands } = getRefConfig();
  return Object.prototype.hasOwnProperty.call(commands, commandName);
}

async function collectTexDocumentsFromDocument(
  activeDocument: TextDocument,
  scanWorkspace: boolean
): Promise<Array<{ uri: Uri; text: string; fileLabel: string }>> {
  const results: Array<{ uri: Uri; text: string; fileLabel: string }> = [];
  const seen = new Set<string>();

  const activeUri = activeDocument.uri;
  const activeKey = activeUri.toString();
  seen.add(activeKey);
  results.push({
    uri: activeUri,
    text: activeDocument.getText(),
    fileLabel: path.basename(activeUri.fsPath) || "current"
  });

  if (!scanWorkspace) {
    return results;
  }

  // Open editors first (reflects unsaved changes)
  for (const doc of workspace.textDocuments) {
    if (
      (doc.languageId === "latex" ||
        doc.languageId === "tex" ||
        doc.languageId === "plaintex" ||
        doc.languageId === "doctex" ||
        doc.languageId === "latex-expl3" ||
        /\.(tex|sty|cls)$/i.test(doc.uri.fsPath)) &&
      !seen.has(doc.uri.toString())
    ) {
      seen.add(doc.uri.toString());
      results.push({
        uri: doc.uri,
        text: doc.getText(),
        fileLabel: workspace.asRelativePath(doc.uri, false)
      });
    }
  }

  // Other .tex/.sty/.cls files in the workspace (also picks up \newtheorem in .sty/.cls)
  if (workspace.workspaceFolders && workspace.workspaceFolders.length > 0) {
    const uris = await workspace.findFiles(
      "**/*.{tex,sty,cls}",
      "**/{node_modules,.git,out,build}/**",
      200
    );
    const decoder = new TextDecoder("utf-8");
    for (const uri of uris) {
      if (seen.has(uri.toString())) {
        continue;
      }
      seen.add(uri.toString());
      try {
        const bytes = await workspace.fs.readFile(uri);
        results.push({
          uri,
          text: decoder.decode(bytes),
          fileLabel: workspace.asRelativePath(uri, false)
        });
      } catch {
        // Ignore unreadable files
      }
    }
  }

  return results;
}

async function scanAllCandidates(
  activeDocument: TextDocument,
  commandName: string,
  config: RefConfig
): Promise<{
  candidates: ScannedCandidate[];
  existingLabels: Set<string>;
}> {
  const docs = await collectTexDocumentsFromDocument(
    activeDocument,
    config.scanWorkspace
  );

  // Collect \newtheorem environments across all files (e.g. preamble.tex)
  const extraEnvs = new Set<string>();
  if (config.targets.detectNewtheorem) {
    for (const doc of docs) {
      for (const env of detectNewtheoremEnvs(doc.text)) {
        extraEnvs.add(env);
      }
    }
  }

  const allCandidates: ScannedCandidate[] = [];
  const allExistingLabels = new Set<string>();

  for (const doc of docs) {
    const { candidates, existingLabels } = scanLatexRefTargets(
      doc.text,
      config.targets,
      config.labelPlacement,
      config.prefixes,
      extraEnvs
    );
    for (const lbl of existingLabels) {
      allExistingLabels.add(lbl);
    }
    const filtered = filterCandidatesForCommand(
      candidates,
      commandName,
      config.commands
    );
    for (const c of filtered) {
      allCandidates.push({
        ...c,
        uri: doc.uri,
        fileLabel: doc.fileLabel
      });
    }
  }

  return { candidates: allCandidates, existingLabels: allExistingLabels };
}

async function promptForNewLabel(
  target: ScannedCandidate,
  existingLabels: ReadonlySet<string>
): Promise<string | undefined> {
  const input = await window.showInputBox({
    prompt: `Enter new \\label name for ${target.fileLabel}:${target.line + 1} (${target.preview || target.commandName})`,
    value: target.suggestedPrefix,
    valueSelection: [
      target.suggestedPrefix.length,
      target.suggestedPrefix.length
    ],
    validateInput: val => {
      const trimmed = val.trim();
      if (trimmed.length === 0) {
        return "Label name cannot be empty.";
      }
      if (/[{}]/.test(trimmed)) {
        return "Label name cannot contain '{' or '}'.";
      }
      if (existingLabels.has(trimmed)) {
        return `Label "${trimmed}" already exists.`;
      }
      return undefined;
    }
  });
  return input ? input.trim() : undefined;
}

async function addLabelInsertionEdit(
  edit: WorkspaceEdit,
  target: ScannedCandidate,
  labelName: string
): Promise<void> {
  const targetDoc = await workspace.openTextDocument(target.uri);
  const insertPos = targetDoc.positionAt(target.labelInsertOffset);
  let labelText = `\\label{${labelName}}`;
  if (target.insertOnNextLine) {
    const lineIndent =
      targetDoc.lineAt(insertPos.line).text.match(/^\s*/)?.[0] ?? "";
    const tabSize = workspace
      .getConfiguration("editor", target.uri)
      .get<number>("tabSize", 2);
    labelText = `\n${lineIndent}${" ".repeat(tabSize)}\\label{${labelName}}`;
  }
  edit.insert(target.uri, insertPos, labelText);
}

export interface AutoLabelCommandArgs {
  target: ScannedCandidate;
  existingLabels: string[];
  refUri: Uri;
  refLine: number;
  refInsertChar: number;
}

/**
 * Command handler invoked when the user accepts an unlabeled candidate from
 * inline `\ref{` / `\Cref{` IntelliSense completion.
 */
export async function applyAutoLabelFromCompletion(
  args: AutoLabelCommandArgs
): Promise<void> {
  if (!args || !args.target) {
    return;
  }
  const labelName = await promptForNewLabel(
    args.target,
    new Set(args.existingLabels)
  );
  if (!labelName) {
    return;
  }

  const edit = new WorkspaceEdit();
  await addLabelInsertionEdit(edit, args.target, labelName);
  edit.insert(
    args.refUri,
    new Position(args.refLine, args.refInsertChar),
    labelName
  );
  await workspace.applyEdit(edit);
}

function buildCandidateDocumentation(
  c: ScannedCandidate,
  refCommandName: string
): MarkdownString {
  const md = new MarkdownString();
  const location = `${c.fileLabel}:${c.line + 1}`;
  const tag =
    c.kind === "environment"
      ? `\\begin{${c.commandName}}`
      : `\\${c.commandName}`;

  if (c.label) {
    md.appendMarkdown(`**\`${c.label}\`** — \`${tag}\` (${location})\n\n`);
  } else {
    md.appendMarkdown(
      `**Auto-label** \`${tag}\` (${location})\n\n` +
        `Selecting this inserts a new \`\\label{...}\` here and references it in \`\\${refCommandName}{...}\`.\n\n`
    );
  }

  if (c.enclosingSection) {
    md.appendMarkdown(`*Section:* ${c.enclosingSection}\n\n`);
  }

  if (c.contextSnippet) {
    md.appendCodeblock(c.contextSnippet, "latex");
  }

  return md;
}

/**
 * Inline IntelliSense provider triggered when typing `\ref{`, `\Cref{`, `\eqref{`, etc.
 * Shows both existing `\label`s and unlabeled targets (selecting an unlabeled target
 * prompts for a label name and inserts `\label{...}` into the target automatically).
 */
export class RefCompletionProvider implements CompletionItemProvider {
  public async provideCompletionItems(
    document: TextDocument,
    position: Position,
    _token: CancellationToken,
    _context: CompletionContext
  ): Promise<CompletionItem[] | undefined> {
    const config = getRefConfig();
    if (config.inlineCompletionMode === "off") {
      return undefined;
    }
    const lineText = document.lineAt(position.line).text;
    const enclosing = findEnclosingRefCommand(
      lineText,
      position.character,
      Object.keys(config.commands)
    );
    if (!enclosing) {
      return undefined;
    }

    const { candidates, existingLabels } = await scanAllCandidates(
      document,
      enclosing.commandName,
      config
    );
    const itemsToShow =
      config.inlineCompletionMode === "unlabeledOnly"
        ? candidates.filter(c => c.label === undefined)
        : candidates;
    if (itemsToShow.length === 0) {
      return undefined;
    }

    const replaceRange = new Range(
      position.line,
      enclosing.replaceStartChar,
      position.line,
      enclosing.replaceEndChar
    );
    const existingList = Array.from(existingLabels);

    return itemsToShow.map((c, idx) => {
      const location = `${c.fileLabel}:${c.line + 1}`;
      if (c.label) {
        const ci = new CompletionItem(
          {
            label: c.label,
            description: `\\${c.commandName} · ${location}`
          },
          CompletionItemKind.Reference
        );
        ci.insertText = c.label;
        ci.filterText = `${c.label} ${c.preview}`;
        ci.range = replaceRange;
        ci.sortText = `0_${String(idx).padStart(5, "0")}`;
        ci.documentation = buildCandidateDocumentation(
          c,
          enclosing.commandName
        );
        return ci;
      }

      const tag =
        c.kind === "environment"
          ? `\\begin{${c.commandName}}`
          : `\\${c.commandName}`;
      const displayTitle = c.preview || tag;
      const ci = new CompletionItem(
        {
          label: displayTitle,
          description: `[auto-label] ${tag} · ${location}`
        },
        CompletionItemKind.Snippet
      );
      ci.insertText = "";
      ci.filterText = `${displayTitle} ${c.commandName} ${c.suggestedPrefix}`;
      ci.range = replaceRange;
      ci.sortText = `1_${String(idx).padStart(5, "0")}`;
      ci.documentation = buildCandidateDocumentation(c, enclosing.commandName);
      ci.command = {
        title: "CaTeX: Auto-label target",
        command: "extension.catex.applyAutoLabel",
        arguments: [
          {
            target: c,
            existingLabels: existingList,
            refUri: document.uri,
            refLine: position.line,
            refInsertChar: enclosing.replaceStartChar
          } satisfies AutoLabelCommandArgs
        ]
      };
      return ci;
    });
  }
}

function formatCandidateItem(c: ScannedCandidate): RefQuickPickItem {
  const location = `${c.fileLabel}:${c.line + 1}`;
  if (c.label) {
    return {
      label: `$(bookmark) ${c.label}`,
      description: `\\${c.commandName} · ${location}`,
      detail: c.preview,
      candidate: c
    };
  }
  const tag =
    c.kind === "environment"
      ? `\\begin{${c.commandName}}`
      : `\\${c.commandName}`;
  return {
    label: `$(tag) ${c.preview || tag}`,
    description: `[unlabeled] ${tag} · ${location}`,
    candidate: c
  };
}

/**
 * Interactive YaTeX-style `\ref` / `\eqref` / `\cref` picker with automatic
 * `\label{...}` insertion for unlabeled sections, captions, environments, and items.
 */
export async function invokeRefPicker(
  editor: TextEditor,
  explicitCommandName?: string
): Promise<void> {
  const config = getRefConfig();
  const cursorPos = editor.selection.active;
  const lineText = editor.document.lineAt(cursorPos.line).text;
  const enclosing = findEnclosingRefCommand(
    lineText,
    cursorPos.character,
    Object.keys(config.commands)
  );

  const commandName = explicitCommandName ?? enclosing?.commandName ?? "ref";
  const replaceInsideBraces = !explicitCommandName && enclosing !== undefined;

  const { candidates: allCandidates, existingLabels: allExistingLabels } =
    await scanAllCandidates(editor.document, commandName, config);

  if (allCandidates.length === 0) {
    window.showInformationMessage(
      `CaTeX: No referenceable targets found for \\${commandName}.`
    );
    return;
  }

  // Show existing labels first, then unlabeled candidates
  const labeled = allCandidates.filter(c => c.label !== undefined);
  const unlabeled = allCandidates.filter(c => c.label === undefined);
  const pickItems: RefQuickPickItem[] = [
    ...labeled.map(formatCandidateItem),
    ...unlabeled.map(formatCandidateItem)
  ];

  const picked = await window.showQuickPick(pickItems, {
    placeHolder: `Select target for \\${commandName}{...} (unlabeled items will prompt for a new \\label)`,
    matchOnDescription: true,
    matchOnDetail: true
  });
  if (!picked) {
    return;
  }

  const target = picked.candidate;
  let labelName = target.label;

  if (!labelName) {
    labelName = await promptForNewLabel(target, allExistingLabels);
    if (!labelName) {
      return;
    }
  }

  const edit = new WorkspaceEdit();

  // 1. If target was unlabeled, insert \label{labelName} into the target document
  if (!target.label) {
    await addLabelInsertionEdit(edit, target, labelName);
  }

  // 2. Insert \ref{labelName} (or just labelName if already inside \ref{...})
  if (replaceInsideBraces && enclosing) {
    const replaceRange = new Range(
      cursorPos.line,
      enclosing.replaceStartChar,
      cursorPos.line,
      enclosing.replaceEndChar
    );
    edit.replace(editor.document.uri, replaceRange, labelName);
  } else {
    edit.replace(
      editor.document.uri,
      editor.selection,
      `\\${commandName}{${labelName}}`
    );
  }

  await workspace.applyEdit(edit);
}
