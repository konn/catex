import * as fs from "fs";
import * as path from "path";

export interface InheritedPair {
  open: string;
  close: string;
  notIn?: string[];
}

export interface LanguageContributor {
  extensionPath: string;
  packageJSON: {
    contributes?: { languages?: { id?: string; configuration?: string }[] };
  };
}

function toPair(raw: unknown): InheritedPair | undefined {
  if (Array.isArray(raw)) {
    const [open, close] = raw as unknown[];
    return typeof open === "string" && typeof close === "string"
      ? { open, close }
      : undefined;
  }
  const pair = raw as (InheritedPair & { beforeText?: unknown }) | null;
  if (
    typeof pair?.open !== "string" ||
    typeof pair.close !== "string" ||
    pair.beforeText !== undefined
  ) {
    return undefined;
  }
  return { open: pair.open, close: pair.close, notIn: pair.notIn };
}

/**
 * Collects the `autoClosingPairs` in effect for a language from the language
 * configuration files of `contributors` (the last contributor wins, as in VS Code).
 *
 * `languages.setLanguageConfiguration` replaces the whole list, so this returns
 * `undefined` unless every pair can be carried over faithfully.
 */
export function inheritedAutoClosingPairs(
  languageId: string,
  contributors: Iterable<LanguageContributor>
): InheritedPair[] | undefined {
  let result: InheritedPair[] | undefined;
  for (const { extensionPath, packageJSON } of contributors) {
    for (const lang of packageJSON.contributes?.languages ?? []) {
      if (lang.id !== languageId || !lang.configuration) {
        continue;
      }
      let raw: unknown;
      try {
        const file = path.join(extensionPath, lang.configuration);
        raw = JSON.parse(fs.readFileSync(file, "utf8")).autoClosingPairs;
      } catch {
        return undefined;
      }
      if (!Array.isArray(raw)) {
        continue;
      }
      const pairs = raw.map(toPair);
      if (pairs.includes(undefined)) {
        return undefined;
      }
      result = pairs as InheritedPair[];
    }
  }
  return result;
}
