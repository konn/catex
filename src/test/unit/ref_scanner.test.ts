import * as assert from "assert";
import {
  DEFAULT_REF_COMMANDS,
  DEFAULT_REF_LABEL_PLACEMENT,
  DEFAULT_REF_PREFIXES,
  DEFAULT_REF_TARGETS,
  detectNewtheoremEnvs,
  filterCandidatesForCommand,
  findEnclosingRefCommand,
  maskLatexComments,
  scanLatexRefTargets
} from "../../ref_scanner";

suite("LaTeX Ref Scanner", () => {
  test("maskLatexComments masks % comments while preserving offsets and \\%", () => {
    const tex = "100\\% real % \\section{Fake}\n\\section{Real}";
    const masked = maskLatexComments(tex);
    assert.strictEqual(masked.length, tex.length);
    assert.ok(!masked.includes("Fake"));
    assert.ok(masked.includes("\\section{Real}"));
    assert.ok(masked.includes("100\\% real"));
  });

  test("scans unlabeled sections with nested braces and places \\label inside closing }", () => {
    const tex = [
      "% \\section{Commented Out}",
      "\\section{私の\\textbf{セクション}}",
      "\\section*{Starred Ignored}",
      "\\subsection{既存ラベル\\label{sec:existing}}"
    ].join("\n");

    const { candidates, existingLabels } = scanLatexRefTargets(tex);
    assert.strictEqual(existingLabels.has("sec:existing"), true);
    assert.strictEqual(candidates.length, 2);

    const unlabeled = candidates[0];
    assert.strictEqual(unlabeled.kind, "section");
    assert.strictEqual(unlabeled.commandName, "section");
    assert.strictEqual(unlabeled.label, undefined);
    assert.strictEqual(unlabeled.suggestedPrefix, "sec:");
    // Inserting at labelInsertOffset produces \section{私の\textbf{セクション}\label{sec:my}}
    const patched =
      tex.slice(0, unlabeled.labelInsertOffset) +
      "\\label{sec:my}" +
      tex.slice(unlabeled.labelInsertOffset);
    assert.ok(
      patched.includes("\\section{私の\\textbf{セクション}\\label{sec:my}}")
    );

    const labeled = candidates[1];
    assert.strictEqual(labeled.label, "sec:existing");
  });

  test("supports 'after' placement for sections and 'inside' for captions in figure/table", () => {
    const tex = [
      "\\section{Intro}",
      "\\begin{figure}",
      "  \\caption[Short]{A nice figure}",
      "\\end{figure}",
      "\\begin{table}",
      "  \\caption{Results table}",
      "\\end{table}"
    ].join("\n");

    const { candidates } = scanLatexRefTargets(
      tex,
      DEFAULT_REF_TARGETS,
      { section: "after", caption: "inside", environment: "afterBegin" },
      DEFAULT_REF_PREFIXES
    );

    const sec = candidates.find(c => c.kind === "section")!;
    assert.strictEqual(tex[sec.labelInsertOffset - 1], "}");

    const figCap = candidates.find(
      c => c.kind === "caption" && c.enclosingEnv === "figure"
    )!;
    assert.strictEqual(figCap.suggestedPrefix, "fig:");
    assert.strictEqual(tex[figCap.labelInsertOffset], "}");

    const tabCap = candidates.find(
      c => c.kind === "caption" && c.enclosingEnv === "table"
    )!;
    assert.strictEqual(tabCap.suggestedPrefix, "tab:");
    assert.strictEqual(tex[tabCap.labelInsertOffset], "}");
  });

  test("detects \\newtheorem environments and filters by ref command", () => {
    const tex = [
      "\\newtheorem{claim}{Claim}",
      "\\newtheorem*{remark*}{Remark}",
      "\\section{Main}",
      "\\begin{equation}",
      "  E = mc^2",
      "\\end{equation}",
      "\\begin{claim}[Key Claim]",
      "  Something true.",
      "\\end{claim}",
      "\\begin{figure}",
      "  \\caption{Plot}",
      "\\end{figure}"
    ].join("\n");

    const newthms = detectNewtheoremEnvs(tex);
    assert.strictEqual(newthms.has("claim"), true);
    assert.strictEqual(newthms.has("remark*"), false);

    const { candidates } = scanLatexRefTargets(
      tex,
      DEFAULT_REF_TARGETS,
      DEFAULT_REF_LABEL_PLACEMENT,
      DEFAULT_REF_PREFIXES
    );

    const claim = candidates.find(
      c => c.kind === "environment" && c.commandName === "claim"
    );
    assert.ok(claim);
    assert.strictEqual(claim!.preview, "[Key Claim]");
    assert.strictEqual(claim!.enclosingSection, "Main");
    assert.ok(claim!.contextSnippet.includes("Something true."));
    assert.ok(claim!.contextSnippet.includes("> "));

    // eqref should only show equation
    const eqCands = filterCandidatesForCommand(
      candidates,
      "eqref",
      DEFAULT_REF_COMMANDS
    );
    assert.deepStrictEqual(
      eqCands.map(c => c.commandName),
      ["equation"]
    );

    // figref should only show figure & caption inside figure
    const figCands = filterCandidatesForCommand(
      candidates,
      "figref",
      DEFAULT_REF_COMMANDS
    );
    assert.deepStrictEqual(
      figCands.map(c => `${c.kind}:${c.commandName}`),
      ["environment:figure", "caption:caption"]
    );
  });

  test("findEnclosingRefCommand detects cursor inside \\ref{...} and \\eqref{...}", () => {
    const line = "See \\eqref{eq:1} and \\ref{}";
    const m1 = findEnclosingRefCommand(
      line,
      line.indexOf("eq:1") + 2,
      Object.keys(DEFAULT_REF_COMMANDS)
    );
    assert.ok(m1);
    assert.strictEqual(m1!.commandName, "eqref");
    assert.strictEqual(
      line.slice(m1!.replaceStartChar, m1!.replaceEndChar),
      "eq:1"
    );

    const m2 = findEnclosingRefCommand(
      line,
      line.length - 1,
      Object.keys(DEFAULT_REF_COMMANDS)
    );
    assert.ok(m2);
    assert.strictEqual(m2!.commandName, "ref");
    assert.strictEqual(m2!.replaceStartChar, m2!.replaceEndChar);

    const m3 = findEnclosingRefCommand(
      "Plain text",
      5,
      Object.keys(DEFAULT_REF_COMMANDS)
    );
    assert.strictEqual(m3, undefined);
  });
});
