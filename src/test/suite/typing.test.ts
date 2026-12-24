import * as assert from "assert";
import * as vscode from "vscode";

const SETTLE_MS = 150;
const MARKER = "‸";
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Opens a LaTeX document whose cursor is at the `|` in `marked`. */
async function open(marked: string): Promise<vscode.TextEditor> {
  const offset = marked.indexOf("|");
  const document = await vscode.workspace.openTextDocument({
    language: "latex",
    content: marked.replace("|", "")
  });
  const editor = await vscode.window.showTextDocument(document);
  const position = document.positionAt(offset);
  editor.selection = new vscode.Selection(position, position);
  await sleep(SETTLE_MS);
  return editor;
}

/**
 * Shows the cursor as `|`. Types a marker to find it, because VS Code does not
 * always report the cursor position after inserting a snippet.
 */
async function render(editor: vscode.TextEditor): Promise<string> {
  await burst(MARKER);
  return editor.document.getText().replace(MARKER, "|");
}

/** Sends all keystrokes at once, leaving extensions no time to react in between. */
async function burst(keys: string): Promise<void> {
  await Promise.all(
    [...keys].map(text => vscode.commands.executeCommand("type", { text }))
  );
  await sleep(SETTLE_MS);
}

async function slowly(keys: string): Promise<void> {
  for (const key of keys) {
    await burst(key);
  }
}

async function compose(text: string): Promise<void> {
  const run = vscode.commands.executeCommand;
  await run("compositionStart");
  await run("compositionType", {
    text,
    replacePrevCharCnt: 0,
    replaceNextCharCnt: 0,
    positionDelta: 0
  });
  await sleep(SETTLE_MS);
  await run("compositionEnd");
  await sleep(SETTLE_MS);
}

suite("Typing in LaTeX", function () {
  this.timeout(20000);

  suiteSetup(async function () {
    const catex = vscode.extensions.getExtension("mr-konn.catex");
    if (!vscode.extensions.getExtension("torn4dom4n.latex-support") || !catex) {
      this.skip();
    }
    const editor = await open("|");
    await catex.activate();
    // Keystrokes go to whatever has the focus
    while (!editor.document.getText()) {
      await vscode.commands.executeCommand(
        "workbench.action.closeAuxiliaryBar"
      );
      await vscode.commands.executeCommand(
        "workbench.action.focusActiveEditorGroup"
      );
      await burst(MARKER);
    }
  });

  teardown(() =>
    vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor")
  );

  const cases: [
    name: string,
    before: string,
    keys: string,
    after: string,
    type?: (keys: string) => Promise<void>
  ][] = [
    ["closes", "|", "$", "$|$"],
    ["keeps a burst inside", "foo | bar", "$abc", "foo $abc|$ bar"],
    ["closes a burst", "|", "$abc$ d", "$abc$ d|"],
    ["closes before a word", "この|は", "$", "この$|$は"],
    ["keeps a burst inside before a word", "この|は", "$abc", "この$abc|$は"],
    ["keeps brackets inside before a word", "この|は", "$f(x", "この$f(x|$は"],
    ["closes a burst before a word", "この|は", "$x$", "この$x$|は"],
    ["upgrades to display math", "|", "$$", "$$|$$", slowly],
    ["upgrades to display math in a burst", "|", "$$x", "$$x|$$"],
    ["upgrades an existing pair", "$|$", "$", "$$|$$"],
    ["leaves display math", "|", "$$x$$", "$$x$$|", slowly],
    ["leaves existing math", "$x|$", "$", "$x$|"],
    ["leaves multi-line math", "$x\ny|$", "$", "$x\ny$|"],
    ["closes unclosed math", "$x|", "$", "$x$|"],
    ["ignores escapes", "|", "\\$", "\\$|"],
    ["ignores escapes in a burst", "|", "\\$x", "\\$x|"],
    ["closes after a line break command", "\\\\|", "$", "\\\\$|$"],
    ["keeps the closing $ when escaping", "|", "$x\\$", "$x\\$|$", slowly],
    ["ignores comments", "% |", "$", "% $|"],
    ["inherits other pairs", "|", "\\bigl(", "\\bigl(|\\bigr)"],
    ["commits an abbreviation", "|", "$:e$", "$\\epsilon$|", slowly],
    ["commits an abbreviation before a word", "この|は", "$:a$", "この$\\alpha$|は", slowly],
    ["completes Greek letters in math", "$|$", ":a ", "$\\alpha |$", slowly],
    ["completes images in math", "\\[|\\]", ";-> ", "\\[\\rightarrow |\\]", slowly],
    ["leaves : in text", "|", "a:a ", "a:a |", slowly],
    ["leaves ; in text", "|", "a;-> ", "a;-> |", slowly],
    ["leaves : in \\cite", "\\cite{|}", "a:a ", "\\cite{a:a |}", slowly],
    [
      "leaves : in \\label inside math",
      "\\begin{equation}\\label{|}\\end{equation}",
      "eq:a ",
      "\\begin{equation}\\label{eq:a |}\\end{equation}",
      slowly
    ],
    ["closes through an IME", "|", "$", "$|$", compose],
    ["closes through an IME before a word", "この|は", "$", "この$|$は", compose],
    ["leaves math through an IME", "$x|$", "$", "$x$|", compose],
    ["upgrades through an IME", "$|$", "$", "$$|$$", compose]
  ];
  for (const [name, before, keys, after, type = burst] of cases) {
    test(name, async () => {
      const editor = await open(before);
      await type(keys);
      assert.strictEqual(await render(editor), after);
    });
  }

  test("deletes an empty pair with a single backspace", async () => {
    const editor = await open("|");
    await burst("$");
    await vscode.commands.executeCommand("deleteLeft");
    await sleep(SETTLE_MS);
    assert.strictEqual(await render(editor), "|");
  });

  test("does not react to pasted $$", async () => {
    const editor = await open("$$x|");
    await vscode.commands.executeCommand("paste", { text: "$$" });
    await sleep(SETTLE_MS);
    assert.strictEqual(await render(editor), "$$x$$|");
  });

  test("does not close when disabled", async () => {
    const config = vscode.workspace.getConfiguration("catex");
    const target = vscode.ConfigurationTarget.Global;
    await config.update("autoCloseDollar", false, target);
    try {
      const editor = await open("|");
      await burst("$x");
      assert.strictEqual(await render(editor), "$x|");
    } finally {
      await config.update("autoCloseDollar", undefined, target);
    }
  });
});
