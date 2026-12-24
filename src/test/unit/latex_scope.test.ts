import * as assert from "assert";
import { latexScopeAt, LaTeXScopeName } from "../../latex_scope";

suite("LaTeX scopes", () => {
  /** Checks the scope at `|`. */
  function check(scope: LaTeXScopeName, ...sources: string[]) {
    for (const source of sources) {
      const offset = source.indexOf("|");
      const text = source.slice(0, offset) + source.slice(offset + 1);
      assert.strictEqual(latexScopeAt(text, offset), scope, source);
    }
  }

  test("detects math", () => {
    check(
      "math",
      "$|$",
      "$$|$$",
      "$$ x $ |$$",
      "\\(|\\)",
      "\\[ x_{|} \\]",
      "\\begin{equation}|\\end{equation}",
      "\\begin{align*} a &= | \\end{align*}",
      "$\\begin{foo}|\\end{foo}$",
      "$\\textstyle{|}$",
      "\\begin{theorem} $|$ \\end{theorem}",
      "$\\frac{\\left\\{|"
    );
  });

  test("detects text", () => {
    check(
      "text",
      "|",
      "$x$ |",
      "$$x$$ |",
      "${$|",
      "\\$ |",
      "\\(x\\) |",
      "\\begin{align}x\\end{align} |",
      "\\begin{theorem}|",
      "\\section{Foo: |}",
      "$\\text{if |}$",
      "$\\text{if $x$ |}$",
      "$x$ \\\\ |"
    );
    check("math", "$\\text{if $|$}$", "$\\text{if} |$");
  });

  test("detects keys, also inside math", () => {
    check(
      "key",
      "\\cite{|}",
      "\\cite[p.~3]{foo:|}",
      "\\autocite*{|}",
      "\\eqref{eq:|}",
      "\\Cref{a,|}",
      "\\begin{equation}\\label{eq:|}",
      "$\\ref{|}$"
    );
    check("math", "\\begin{equation}\\label{eq:a} |");
    check("text", "\\cite{foo} |", "\\href{|}");
  });

  test("detects comments and verbatim text", () => {
    check("comment", "% |", "$x % |");
    check("math", "% $\n$|", "$x % $\n|");
    check("text", "100\\% |");
    check("verbatim", "\\verb+$|+", "\\begin{lstlisting}\n$|");
    check("text", "\\verb+$+ |", "\\begin{verbatim}$\\end{verbatim}|");
  });

  test("confines an unbalanced $ to its paragraph", () => {
    check("math", "costs $5\n|");
    check("text", "costs $5\n\n|", "costs $5\n  \n|");
    check("math", "costs $5\n\n$|$", "\\[\n\n|\\]");
  });
});
