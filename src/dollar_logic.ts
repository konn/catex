export type DollarAction =
  | { kind: "none" }
  /** Insert `text` right after the cursor, leaving the cursor in place */
  | { kind: "insertAfterCursor"; text: string }
  /** Delete `length` characters right after the cursor */
  | { kind: "deleteAfterCursor"; length: number };

const NONE: DollarAction = { kind: "none" };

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

/** Whether the `$` right before `offset` opens a math span that is still empty. */
function followsLoneOpeningDollar(text: string, offset: number): boolean {
  return (
    offset > 0 &&
    text[offset - 1] === "$" &&
    !isEscaped(text, offset - 1) &&
    !isInsideDollarMath(text, offset - 1)
  );
}

/**
 * Whether a change is one VS Code produces when the user types `$`: a plain
 * insertion (`$`), an auto-closed pair (`$$`), or typing over an auto-closed `$`.
 */
export function isDollarChange(
  rangeLength: number,
  insertedText: string
): boolean {
  return (
    (rangeLength === 0 && (insertedText === "$" || insertedText === "$$")) ||
    (rangeLength === 1 && insertedText === "$")
  );
}

/**
 * Decides what is left to do after VS Code handled a typed `$`.
 *
 * `postText` is the document text AFTER the change at `changeOffset`; the cursor
 * is at `changeOffset + 1` in all cases.
 */
export function decideDollarAction(
  postText: string,
  changeOffset: number,
  rangeLength: number,
  insertedText: string
): DollarAction {
  if (!isDollarChange(rangeLength, insertedText)) {
    return NONE;
  }

  const typedOver = rangeLength === 1;
  const autoClosed = insertedText === "$$";

  if (isInLatexComment(postText, changeOffset)) {
    return autoClosed ? { kind: "deleteAfterCursor", length: 1 } : NONE;
  }
  if (isEscaped(postText, changeOffset)) {
    if (autoClosed) {
      return { kind: "deleteAfterCursor", length: 1 };
    }
    // `$x\|$` -> `$x\$|`: the closing `$` was consumed by the escape, restore it
    return typedOver ? { kind: "insertAfterCursor", text: "$" } : NONE;
  }

  const charAfter = postText[changeOffset + insertedText.length] ?? "";
  const upgradesToDisplay = followsLoneOpeningDollar(postText, changeOffset);

  if (typedOver) {
    // `$|$` -> `$$|`
    return upgradesToDisplay && charAfter !== "$"
      ? { kind: "insertAfterCursor", text: "$$" }
      : NONE;
  }

  // `$|$` -> `$$|$` or `$$|$$`
  if (upgradesToDisplay && charAfter === "$") {
    return autoClosed ? NONE : { kind: "insertAfterCursor", text: "$" };
  }

  if (isInsideDollarMath(postText, changeOffset)) {
    // The typed `$` closes the span, so drop the auto-closed `$` and any
    // existing closing `$` it was typed in front of.
    const length = (autoClosed ? 1 : 0) + (charAfter === "$" ? 1 : 0);
    return length > 0 ? { kind: "deleteAfterCursor", length } : NONE;
  }

  return autoClosed ? NONE : { kind: "insertAfterCursor", text: "$" };
}
