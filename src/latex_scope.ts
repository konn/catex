/** Scopes that input methods can refer to in `context.onlyIn` / `context.notIn`. */
export type LaTeXScopeName = "text" | "math" | "key" | "verbatim" | "comment";

interface Frame {
  /** The token closing this frame */
  end: string;
  scope: LaTeXScopeName;
  /** Whether the frame merely groups tokens in the scope of its parent */
  inherited?: boolean;
}

const MATH_ENVIRONMENTS = new Set([
  "math",
  "displaymath",
  "equation",
  "align",
  "alignat",
  "xalignat",
  "xxalignat",
  "flalign",
  "gather",
  "multline",
  "eqnarray",
  "IEEEeqnarray",
  "dmath",
  "dgroup",
  "darray",
  "empheq",
  "mathpar",
  "aligned",
  "alignedat",
  "gathered",
  "split",
  "cases",
  "array",
  "matrix",
  "smallmatrix",
  "pmatrix",
  "bmatrix",
  "Bmatrix",
  "vmatrix",
  "Vmatrix",
  "CD",
  "tikzcd"
]);

const VERBATIM_ENVIRONMENTS = new Set([
  "verbatim",
  "Verbatim",
  "lstlisting",
  "minted",
  "comment"
]);

/** Commands whose argument is a key: `\label`, `\eqref`, `\autocite`, ... */
const KEY_COMMAND = /^(label|(?!href)[A-Za-z]*(ref|cite)[A-Za-z]*)$/i;
/** Commands whose argument is typeset in text mode even inside math */
const TEXT_COMMAND =
  /^(text(?!style$)[a-z]*|mbox|hbox|fbox|(short)?intertext|tag)$/;

const ENVIRONMENT = /\\(begin|end)\{([^{}]*)\}/y;
const VERB = /\\verb\*?([^\sA-Za-z*])/y;
const COMMAND = /\\([A-Za-z@]+)\*?/y;
const ARGUMENT_START = /\s*(?:\[[^\]]*\]\s*)*\{/y;
const BLANK_LINE = /\n[ \t]*(?=\n)/y;

function matchAt(re: RegExp, text: string, offset: number) {
  re.lastIndex = offset;
  return re.exec(text);
}

/** Returns the innermost LaTeX scope at `offset`. */
export function latexScopeAt(text: string, offset: number): LaTeXScopeName {
  const src = text.slice(0, offset);
  let frames: Frame[] = [];
  const scope = () => frames.at(-1)?.scope ?? "text";
  const inherit = (end: string) =>
    frames.push({ end, scope: scope(), inherited: true });
  const closeLast = (end: string) => {
    const index = frames.findLastIndex(f => f.end === end);
    if (index >= 0) {
      frames.length = index;
    }
  };

  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    if (ch === "%") {
      const newline = src.indexOf("\n", i);
      if (newline < 0) {
        return "comment";
      }
      i = newline + 1;
    } else if (ch === "\n" && matchAt(BLANK_LINE, src, i)) {
      // `$` cannot span paragraphs: confine the effect of an unbalanced one
      const index = frames.findIndex(f => f.end.startsWith("$"));
      if (index >= 0) {
        frames = frames.slice(0, index);
      }
      i++;
    } else if (ch === "{") {
      inherit("}");
      i++;
    } else if (ch === "}") {
      if (frames.at(-1)?.end === "}") {
        frames.pop();
      }
      i++;
    } else if (ch === "$" && scope() !== "key") {
      const index = frames.findLastIndex(f => !f.inherited);
      const end = frames[index]?.end;
      const isDouble = src[i + 1] === "$";
      if (end === "$" || (end === "$$" && isDouble)) {
        frames.length = index;
        i += end.length;
      } else if (scope() === "math") {
        i++;
      } else {
        const opened = isDouble ? "$$" : "$";
        frames.push({ end: opened, scope: "math" });
        i += opened.length;
      }
    } else if (ch === "\\") {
      const environment = matchAt(ENVIRONMENT, src, i);
      const verb = matchAt(VERB, src, i);
      const command = matchAt(COMMAND, src, i);
      if (environment) {
        const [token, kind, name] = environment;
        const end = `\\end{${name}}`;
        i += token.length;
        if (kind === "end") {
          closeLast(end);
        } else if (VERBATIM_ENVIRONMENTS.has(name.replace(/\*$/, ""))) {
          const close = src.indexOf(end, i);
          if (close < 0) {
            return "verbatim";
          }
          i = close + end.length;
        } else if (MATH_ENVIRONMENTS.has(name.replace(/\*$/, ""))) {
          frames.push({ end, scope: "math" });
        } else {
          inherit(end);
        }
      } else if (verb) {
        i += verb[0].length;
        while (i < src.length && src[i] !== verb[1] && src[i] !== "\n") {
          i++;
        }
        if (i === src.length) {
          return "verbatim";
        }
        i++;
      } else if (command) {
        i += command[0].length;
        const opened = KEY_COMMAND.test(command[1])
          ? "key"
          : TEXT_COMMAND.test(command[1])
            ? "text"
            : undefined;
        const argument = opened && matchAt(ARGUMENT_START, src, i);
        if (argument) {
          frames.push({ end: "}", scope: opened });
          i += argument[0].length;
        }
      } else {
        const next = src[i + 1];
        if (next === "(" || next === "[") {
          const end = next === "(" ? "\\)" : "\\]";
          frames.push({ end, scope: "math" });
        } else if (next === ")" || next === "]") {
          closeLast(`\\${next}`);
        }
        i += 2;
      }
    } else {
      i++;
    }
  }
  return scope();
}
