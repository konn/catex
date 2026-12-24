import {
  AutoClosingPair,
  Disposable,
  extensions,
  languages,
  Range,
  SnippetString,
  SyntaxTokenType,
  TextDocument,
  TextDocumentChangeEvent,
  TextEditor,
  window,
  workspace
} from "vscode";
import { inheritedAutoClosingPairs } from "./auto_closing_pairs";
import {
  decideDollarAction,
  DollarAction,
  isDollarChange
} from "./dollar_logic";

const TOKEN_TYPES: Readonly<Record<string, SyntaxTokenType>> = {
  comment: SyntaxTokenType.Comment,
  string: SyntaxTokenType.String,
  regex: SyntaxTokenType.RegEx
};

const DOLLAR_PAIRS: readonly AutoClosingPair[] = [
  { open: "$", close: "$", notIn: [SyntaxTokenType.Comment] },
  // The longest `open` wins, so this keeps `\$` from being closed
  { open: "\\$", close: "" }
];

/** How long to wait for the cursor to move before assuming that it won't. */
const CURSOR_SETTLE_MS = 30;
const MAX_ATTEMPTS = 10;

interface DollarChange {
  document: TextDocument;
  version: number;
  offset: number;
  rangeLength: number;
  text: string;
}

/**
 * Closes `$` in LaTeX documents.
 *
 * `$` is registered as a VS Code auto-closing pair, so that opening and closing a
 * math span happens synchronously with the keystroke. This class then covers what
 * a language configuration cannot express (`$|$` -> `$$|$$`, closing before a
 * word, not closing inside math) with edits that never move the cursor.
 */
export class DollarAutoCloser implements Disposable {
  private readonly disposables: Disposable[];
  private readonly pairs = new Map<string, Disposable>();
  private pending?: DollarChange;
  private settleTimer?: NodeJS.Timeout;
  private isApplying = false;
  /** Where a closing `$` was last inserted by us, with the resulting version */
  private lastInsertion?: { version: number; offset: number };

  constructor(private readonly languageIds: readonly string[]) {
    this.registerPairs();
    this.disposables = [
      workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration("catex.autoCloseDollar")) {
          this.registerPairs();
        }
      }),
      workspace.onDidChangeTextDocument(e => this.onDidChangeTextDocument(e)),
      window.onDidChangeTextEditorSelection(e => {
        if (this.pending?.document === e.textEditor.document) {
          void this.settle(e.textEditor);
        }
      })
    ];
  }

  public dispose(): void {
    clearTimeout(this.settleTimer);
    this.disposables.forEach(d => d.dispose());
    this.unregisterPairs();
  }

  private isEnabled(): boolean {
    return workspace
      .getConfiguration("catex")
      .get<boolean>("autoCloseDollar", true);
  }

  private unregisterPairs(): void {
    this.pairs.forEach(d => d.dispose());
    this.pairs.clear();
  }

  private registerPairs(): void {
    this.unregisterPairs();
    if (!this.isEnabled()) {
      return;
    }
    for (const id of this.languageIds) {
      const inherited = inheritedAutoClosingPairs(id, extensions.all);
      if (!inherited) {
        continue;
      }
      const autoClosingPairs = inherited
        .filter(p => !DOLLAR_PAIRS.some(d => d.open === p.open))
        .map(({ open, close, notIn }) => ({
          open,
          close,
          notIn: notIn?.map(t => TOKEN_TYPES[t]).filter(t => t !== undefined)
        }));
      this.pairs.set(
        id,
        languages.setLanguageConfiguration(id, {
          autoClosingPairs: [...autoClosingPairs, ...DOLLAR_PAIRS]
        })
      );
    }
  }

  private onDidChangeTextDocument(event: TextDocumentChangeEvent): void {
    if (this.isApplying || event.contentChanges.length === 0) {
      return;
    }
    const { document, contentChanges, reason } = event;
    const editor = window.activeTextEditor;
    if (document !== editor?.document) {
      return;
    }
    this.pending = undefined;
    clearTimeout(this.settleTimer);

    const change = contentChanges[0];
    if (
      reason !== undefined ||
      contentChanges.length !== 1 ||
      !isDollarChange(change.rangeLength, change.text) ||
      // Not updated yet: a selection here means it was replaced, not typed over
      !editor.selection.isEmpty ||
      !this.languageIds.includes(document.languageId) ||
      !this.isEnabled()
    ) {
      return;
    }

    this.pending = {
      document,
      version: document.version,
      offset: change.rangeOffset,
      rangeLength: change.rangeLength,
      text: change.text
    };
    this.settleTimer = setTimeout(
      () => void this.settle(editor),
      CURSOR_SETTLE_MS
    );
  }

  /** Handles the pending change, now that the cursor position is up to date. */
  private async settle(editor: TextEditor): Promise<void> {
    const change = this.pending;
    this.pending = undefined;
    clearTimeout(this.settleTimer);
    const { document } = editor;
    if (
      !change ||
      change.document !== document ||
      change.version !== document.version ||
      editor.selections.length !== 1
    ) {
      return;
    }

    const text = document.getText();
    const cursor = document.offsetAt(editor.selection.active);
    if (cursor === change.offset + 1) {
      const action = decideDollarAction(
        text,
        change.offset,
        change.rangeLength,
        change.text
      );
      if (!this.isLeftToEditor(document, change, text)) {
        await this.apply(editor, action);
      }
    } else if (
      cursor === change.offset &&
      change.text === "$" &&
      change.rangeLength === 0 &&
      text[cursor - 1] === "$"
    ) {
      // The cursor stayed: VS Code closed a `$` typed through an IME, which it
      // does only when the composition ends.
      const alreadyClosed =
        this.lastInsertion?.offset === cursor &&
        this.lastInsertion.version === change.version - 1;
      await this.apply(
        editor,
        alreadyClosed
          ? { kind: "deleteAfterCursor", length: 1 }
          : decideDollarAction(text, cursor - 1, 0, "$$")
      );
    }
  }

  /**
   * Whether an unclosed `$` is one that VS Code always closes by itself. It is
   * then being composed in an IME, and will be closed when the composition ends.
   */
  private isLeftToEditor(
    document: TextDocument,
    change: DollarChange,
    text: string
  ): boolean {
    return (
      change.text === "$" &&
      change.rangeLength === 0 &&
      this.pairs.has(document.languageId) &&
      text[change.offset - 1] !== "\\" &&
      /^\s?$/.test(text[change.offset + 1] ?? "") &&
      workspace
        .getConfiguration("editor", document)
        .get<string>("autoClosingBrackets") !== "never"
    );
  }

  /**
   * Applies `action` at the cursor. Edits are rejected when the document changed
   * in the meantime; they are then retried after whatever the user has typed.
   */
  private async apply(editor: TextEditor, action: DollarAction): Promise<void> {
    if (action.kind === "none") {
      return;
    }
    const { document } = editor;
    const start = document.offsetAt(editor.selection.active);
    const rest = document.getText().slice(start);

    this.isApplying = true;
    try {
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const text = document.getText();
        const cursor = document.offsetAt(editor.selection.active);
        const target = text.length - rest.length;
        if (
          cursor < start ||
          cursor > target ||
          !text.endsWith(rest) ||
          /[$\n]/.test(text.slice(start, target))
        ) {
          return;
        }

        const position = document.positionAt(target);
        const undoStops = { undoStopBefore: false, undoStopAfter: false };
        let applied: boolean;
        if (action.kind === "insertAfterCursor" && cursor === target) {
          // A plain edit would push the cursor behind the inserted text
          applied = await editor.insertSnippet(
            new SnippetString().appendTabstop(0).appendText(action.text),
            position,
            undoStops
          );
        } else {
          applied = await editor.edit(eb => {
            if (action.kind === "insertAfterCursor") {
              eb.insert(position, action.text);
            } else {
              const end = document.positionAt(target + action.length);
              eb.delete(new Range(position, end));
            }
          }, undoStops);
        }
        if (applied) {
          if (action.kind === "insertAfterCursor") {
            this.lastInsertion = { version: document.version, offset: target };
          }
          return;
        }
      }
    } finally {
      this.isApplying = false;
    }
  }
}
