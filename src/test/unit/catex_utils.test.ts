import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import EscapedString from "../../escaped_string";
import { inheritedAutoClosingPairs } from "../../auto_closing_pairs";
import { decideDollarAction } from "../../dollar_logic";

suite("CaTeX pure utilities & dictionaries", () => {
  test("EscapedString escapes backslashes, dollars, and closing braces", () => {
    const escaped = new EscapedString("\\alpha + $x$ }");
    assert.strictEqual(escaped.value, "\\\\alpha + \\$x\\$ \\}");
    assert.strictEqual(escaped.length, escaped.value.length);
  });

  test("all default JSON dictionaries parse cleanly", () => {
    const defaultsDir = path.resolve(__dirname, "../../../defaults");
    const files = fs
      .readdirSync(defaultsDir)
      .filter(f => f.endsWith(".json"));
    assert.ok(files.length >= 6);
    for (const file of files) {
      const content = fs.readFileSync(path.join(defaultsDir, file), "utf8");
      const parsed = JSON.parse(content);
      const isNonEmptyArray = Array.isArray(parsed) && parsed.length > 0;
      const isNonEmptyObject =
        parsed !== null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Object.keys(parsed).length > 0;
      assert.ok(isNonEmptyArray || isNonEmptyObject, `${file} valid`);
    }
  });

  /**
   * `before` / `after` mark the cursor with `|`. `change` is the text VS Code
   * inserted for the typed `$`, and `typedOver` whether it replaced a `$`.
   */
  function checkDollar(
    before: string,
    after: string,
    change: "$" | "$$" = "$",
    typedOver = false
  ) {
    const offset = before.indexOf("|");
    const post =
      before.slice(0, offset) +
      change +
      before.slice(offset + 1 + (typedOver ? 1 : 0));
    const action = decideDollarAction(post, offset, typedOver ? 1 : 0, change);
    const head = post.slice(0, offset + 1);
    let tail = post.slice(offset + 1);
    if (action.kind === "insertAfterCursor") {
      tail = action.text + tail;
    } else if (action.kind === "deleteAfterCursor") {
      assert.match(tail.slice(0, action.length), /^\$+$/);
      tail = tail.slice(action.length);
    }
    assert.strictEqual(`${head}|${tail}`, after, `${before} + ${change}`);
  }

  test("closes $ regardless of whether VS Code already did", () => {
    for (const change of ["$", "$$"] as const) {
      checkDollar("Hello |", "Hello $|$", change);
      checkDollar("$x$ and |", "$x$ and $|$", change);
      checkDollar("\\\\|", "\\\\$|$", change);
      checkDollar("$|$", "$$|$$", change);
      checkDollar("$x|$", "$x$|", change);
      checkDollar("$x|", "$x$|", change);
      checkDollar("$$x|$$", "$$x$|$", change);
      checkDollar("$$x$|$", "$$x$$|", change);
      checkDollar("$$\nx|\n$$", "$$\nx$|\n$$", change);
      checkDollar("\\|", "\\$|", change);
      checkDollar("% |", "% $|", change);
    }
  });

  test("handles $ typed over an auto-closed $", () => {
    checkDollar("$x|$", "$x$|", "$", true);
    checkDollar("$|$", "$$|$$", "$", true);
    checkDollar("$x\\|$", "$x\\$|$", "$", true);
  });

  test("ignores changes other than a typed $", () => {
    assert.deepStrictEqual(decideDollarAction("x", 0, 0, "x"), {
      kind: "none"
    });
    assert.deepStrictEqual(decideDollarAction("$", 0, 3, "$"), {
      kind: "none"
    });
  });

  test("inherits auto-closing pairs from the last contributing extension", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "catex-"));
    try {
      const contributor = (name: string, config: unknown) => {
        fs.writeFileSync(path.join(root, name), JSON.stringify(config));
        return {
          extensionPath: root,
          packageJSON: {
            contributes: {
              languages: [{ id: "latex", configuration: `./${name}` }]
            }
          }
        };
      };
      const first = contributor("a.json", { autoClosingPairs: [["(", ")"]] });
      const second = contributor("b.json", {
        autoClosingPairs: [
          ["{", "}"],
          { open: "`", close: "'", notIn: ["string"] }
        ]
      });
      const noPairs = contributor("c.json", {});
      const conditional = contributor("d.json", {
        autoClosingPairs: [{ open: "<", close: ">", beforeText: "x" }]
      });

      assert.deepStrictEqual(
        inheritedAutoClosingPairs("latex", [first, second, noPairs]),
        [
          { open: "{", close: "}" },
          { open: "`", close: "'", notIn: ["string"] }
        ]
      );
      assert.strictEqual(inheritedAutoClosingPairs("tex", [first]), undefined);
      assert.strictEqual(
        inheritedAutoClosingPairs("latex", [first, conditional]),
        undefined
      );
    } finally {
      fs.rmSync(root, { recursive: true });
    }
  });
});
