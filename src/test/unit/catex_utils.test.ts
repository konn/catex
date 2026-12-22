import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import EscapedString from "../../escaped_string";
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

  test("decideDollarAction auto-closes $, upgrades $|$ to $$|$$, and skips over closing $", () => {
    // Opening `$` in plain text ("Hello $") -> insert closing `$` at offset 7
    assert.deepStrictEqual(decideDollarAction("Hello $", 6, 0, "$"), {
      kind: "insertClosingDollar",
      insertOffset: 7
    });

    // Upgrading empty `$|$` to `$$|$$`: document after typing `$` is "Hello $$$" with new `$` at 7
    assert.deepStrictEqual(decideDollarAction("Hello $$$", 7, 0, "$"), {
      kind: "insertClosingDollar",
      insertOffset: 8
    });

    // Skipping over closing `$`: had "$x|$", typed `$` -> "$x$$" with new `$` at 2
    assert.deepStrictEqual(decideDollarAction("$x$$", 2, 0, "$"), {
      kind: "skipOverClosingDollar",
      deleteStart: 3,
      deleteEnd: 4
    });

    // Closing unclosed `$x|` -> "$x$" with new `$` at 2 -> no extra `$`
    assert.deepStrictEqual(decideDollarAction("$x$", 2, 0, "$"), {
      kind: "none"
    });

    // Escaped `\$` -> do nothing
    assert.deepStrictEqual(decideDollarAction("\\$", 1, 0, "$"), {
      kind: "none"
    });

    // Comment `% $` -> do nothing
    assert.deepStrictEqual(decideDollarAction("% $", 2, 0, "$"), {
      kind: "none"
    });

    // Already auto-closed `$$` by another extension -> do nothing
    assert.deepStrictEqual(decideDollarAction("$$", 0, 0, "$$"), {
      kind: "none"
    });
  });
});
