export type DollarAction =
  | { kind: "none" }
  | { kind: "insertClosingDollar"; insertOffset: number }
  | { kind: "skipOverClosingDollar"; deleteStart: number; deleteEnd: number };

function isEscaped(text: string, offset: number): boolean {
  let backslashes = 0;
  let i = offset - 1;
  while (i >= 0 && text[i] === "\\") {
    backslashes++;
    i--;
  }
  return backslashes % 2 === 1;
}

function isInLatexComment(text: string, offset: number): boolean {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  for (let i = lineStart; i < offset; i++) {
    if (text[i] === "%" && !isEscaped(text, i)) {
      return true;
    }
  }
  return false;
}

function isInsideDollarMath(text: string, offset: number): boolean {
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  const limit = Math.min(offset, text.length);

  while (i < limit) {
    if (text[i] === "%" && !isEscaped(text, i)) {
      const nl = text.indexOf("\n", i);
      if (nl === -1 || nl >= limit) {
        break;
      }
      i = nl + 1;
      continue;
    }
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === "$") {
      if (i + 1 < limit && text[i + 1] === "$") {
        inDouble = !inDouble;
        i += 2;
        continue;
      } else if (!inDouble) {
        inSingle = !inSingle;
        i += 1;
        continue;
      }
    }
    i++;
  }
  return inSingle || inDouble;
}

/**
 * Pure decision function for smart `$` auto-closing in LaTeX.
 *
 * `postText` is the document text AFTER the user typed `$` at `changeOffset`.
 */
export function decideDollarAction(
  postText: string,
  changeOffset: number,
  rangeLength: number,
  insertedText: string
): DollarAction {
  if (rangeLength !== 0 || insertedText !== "$") {
    return { kind: "none" };
  }

  if (
    isEscaped(postText, changeOffset) ||
    isInLatexComment(postText, changeOffset)
  ) {
    return { kind: "none" };
  }

  const charBefore = changeOffset > 0 ? postText[changeOffset - 1] : "";
  const charAfter = postText[changeOffset + 1] ?? "";

  // Case 1: User had `$|$` (empty inline math) and typed `$` again -> upgrade to `$$|$$`
  if (
    charBefore === "$" &&
    charAfter === "$" &&
    !isEscaped(postText, changeOffset - 1)
  ) {
    const beforePair = postText.slice(0, changeOffset - 1);
    if (!isInsideDollarMath(beforePair, beforePair.length)) {
      return { kind: "insertClosingDollar", insertOffset: changeOffset + 1 };
    }
  }

  // Case 2: User had `$x|$` (cursor right before closing `$`) and typed `$` -> skip over
  if (charAfter === "$" && isInsideDollarMath(postText, changeOffset)) {
    return {
      kind: "skipOverClosingDollar",
      deleteStart: changeOffset + 1,
      deleteEnd: changeOffset + 2
    };
  }

  // Case 3: Cursor was already inside unclosed `$...$` -> user is closing it
  if (isInsideDollarMath(postText, changeOffset)) {
    return { kind: "none" };
  }

  // Case 4: Opening a new `$...$` math span -> insert matching closing `$`
  return { kind: "insertClosingDollar", insertOffset: changeOffset + 1 };
}
