"use strict";

// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import {
  commands,
  languages,
  WorkspaceConfiguration,
  workspace,
  extensions,
  ExtensionContext
} from "vscode";
import { CommandDictionary, cmdDicToLaTeXItemConfs } from "./definitions";
import {
  ContextGuardConfig,
  InputMethodConf,
  InputMethodItemConfig
} from "./generic-input-method/input_method";
import GenericInputMethodAPI from "./generic-input-method/api";
import { latexScopeAt } from "./latex_scope";
import { CommandType } from "./latex_syntax";
import CaTeXInputMethod from "./catex_input_method";
import { LaTeXExpander } from "./latex_expander";
import { DollarAutoCloser } from "./auto_close_dollar";
import {
  applyAutoLabelFromCompletion,
  AutoLabelCommandArgs,
  invokeRefPicker,
  RefCompletionProvider
} from "./ref_picker";
import {
  parseJSON,
  uniquifyRightBiased,
  isString,
  canonicalisePath
} from "./utils";

export const LATEX_LANGUAGES = [
  "latex",
  "tex",
  "plaintex",
  "doctex",
  "latex-expl3"
];

export class CaTeXException implements Error {
  constructor(public name: string, public message: string) {}

  /**
   * toString
   */
  public toString() {
    return `CaTeX: ${this.name}: ${this.message}`;
  }
}

// this method is called when your extension is activated
// your extension is activated the very first time the command is executed
export async function activate(context: ExtensionContext) {
  const gim = extensions.getExtension("mr-konn.generic-input-method");
  if (!gim) {
    throw new CaTeXException(
      "Initialisation Error",
      "Generic Input Method not found"
    );
  }

  const api: GenericInputMethodAPI = await gim.activate();
  const conf: WorkspaceConfiguration = workspace.getConfiguration("catex");
  api.registerExpander("latex", LaTeXExpander);
  context.subscriptions.push(
    api.registerScopeProvider(LATEX_LANGUAGES, (text, offset) => [
      latexScopeAt(text, offset)
    ])
  );
  const defaultContext: ContextGuardConfig = {
    onlyIn: ["math"],
    skipAfterEscape: true
  };
  function register_input_method(dict: string, prefix: string) {
    const DICT_NAME = `${dict}-completion`;
    const defaultDicPath =
      dict === "greek" ? `$GIM/defaults/greeks.json` : `defaults/${dict}s.json`;
    const rawDic: InputMethodConf = conf.get(`${DICT_NAME}`, {
      languages: LATEX_LANGUAGES,
      name: `CaTeX ${dict.charAt(0).toUpperCase()}${dict.slice(1)} Completion`,
      commandName: `catex.${dict}`,
      triggers: [prefix],
      context: defaultContext,
      dictionary: defaultDicPath,
      renderMode: LaTeXExpander
    });
    const dic: InputMethodConf = {
      ...rawDic,
      commandName: rawDic.commandName ?? `catex.${dict}`,
      context: { ...defaultContext, ...rawDic.context }
    };

    dic.configurationName = `catex.${dict}-completion`;
    dic.onDidChangeConfiguration = (
      config: InputMethodConf
    ): InputMethodItemConfig[] => {
      let dictSource: string | (string | InputMethodItemConfig)[] =
        config.dictionary;
      while (typeof dictSource === "string") {
        dictSource = parseJSON(context, dictSource);
      }
      return uniquifyRightBiased<InputMethodItemConfig, string>(
        dictSource,
        isString,
        s => s.label,
        (path: string) => parseJSON(context, path)
      );
    };

    if (typeof dic.dictionary === "string") {
      dic.dictionary = canonicalisePath(context, dic.dictionary);
    } else {
      dic.dictionary = dic.dictionary.map(i => {
        if (typeof i === "string") {
          return canonicalisePath(context, i);
        } else {
          return i;
        }
      });
    }
    api.registerInputMethod(dic);
  }
  register_input_method("greek", ":");
  register_input_method("image", ";");
  register_input_method("font", "@");

  function register_completer(dict: string, type: CommandType) {
    const name = `${dict.charAt(0).toUpperCase()}${dict.slice(1)}`;
    const dictName = `${dict}.dictionary`;
    const items: CommandDictionary = conf.get(dictName, {
      include: `defaults/${dict}s.json`
    });

    const dic = cmdDicToLaTeXItemConfs(context, type, items);
    const imConf: InputMethodConf = {
      name: `CaTeX ${name} Completer`,
      commandName: `catex.${dict}`,
      languages: LATEX_LANGUAGES,
      triggers: [],
      dictionary: dic,
      renderMode: LaTeXExpander
    };
    const IM = new CaTeXInputMethod(dict, type, context, imConf);
    api.registerInputMethod(IM);
  }
  register_completer("section", CommandType.Section);
  register_completer("environment", CommandType.Environment);
  register_completer("maketitle", CommandType.Maketitle);
  register_completer("large", CommandType.Large);

  context.subscriptions.push(
    new DollarAutoCloser(LATEX_LANGUAGES),
    commands.registerTextEditorCommand(
      "extension.catex.ref",
      (editor, _edit, commandName?: string) => {
        void invokeRefPicker(editor, commandName);
      }
    ),
    commands.registerCommand(
      "extension.catex.applyAutoLabel",
      (args: AutoLabelCommandArgs) => {
        void applyAutoLabelFromCompletion(args);
      }
    ),
    languages.registerCompletionItemProvider(
      LATEX_LANGUAGES,
      new RefCompletionProvider(),
      "{"
    )
  );
}

// this method is called when your extension is deactivated
export function deactivate() {}
