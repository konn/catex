import {
  Disposable,
  Range,
  Selection,
  TextDocumentChangeEvent,
  window,
  workspace
} from "vscode";
import { decideDollarAction } from "./dollar_logic";

/**
 * Automatically inserts a matching closing `$` in LaTeX documents when typing `$`,
 * with support for `$$|$$` display math upgrade, skip-over on closing `$`,
 * and skipping escaped `\$` / comments.
 */
export class DollarAutoCloser implements Disposable {
  private readonly disposable: Disposable;
  private isApplying = false;

  constructor() {
    this.disposable = workspace.onDidChangeTextDocument(e =>
      this.onDidChangeTextDocument(e)
    );
  }

  public dispose(): void {
    this.disposable.dispose();
  }

  private async onDidChangeTextDocument(
    event: TextDocumentChangeEvent
  ): Promise<void> {
    if (this.isApplying) {
      return;
    }
    const editor = window.activeTextEditor;
    if (!editor || event.document !== editor.document) {
      return;
    }
    const lang = event.document.languageId;
    if (
      lang !== "latex" &&
      lang !== "tex" &&
      lang !== "plaintex" &&
      lang !== "doctex" &&
      lang !== "latex-expl3"
    ) {
      return;
    }

    const enabled = workspace
      .getConfiguration("catex")
      .get<boolean>("autoCloseDollar", true);
    if (!enabled) {
      return;
    }

    if (event.contentChanges.length !== 1) {
      return;
    }

    const change = event.contentChanges[0];
    const postText = event.document.getText();
    const action = decideDollarAction(
      postText,
      change.rangeOffset,
      change.rangeLength,
      change.text
    );

    if (action.kind === "none") {
      return;
    }

    this.isApplying = true;
    try {
      if (action.kind === "insertClosingDollar") {
        const insertPos = event.document.positionAt(action.insertOffset);
        await editor.edit(
          eb => {
            eb.insert(insertPos, "$");
          },
          { undoStopBefore: false, undoStopAfter: false }
        );
        editor.selection = new Selection(insertPos, insertPos);
      } else if (action.kind === "skipOverClosingDollar") {
        const startPos = event.document.positionAt(action.deleteStart);
        const endPos = event.document.positionAt(action.deleteEnd);
        await editor.edit(
          eb => {
            eb.delete(new Range(startPos, endPos));
          },
          { undoStopBefore: false, undoStopAfter: false }
        );
      }
    } finally {
      this.isApplying = false;
    }
  }
}
