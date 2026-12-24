import { InputMethodConf, Expander, ScopeProvider } from "./input_method";
import { Disposable, TextEditor } from "vscode";

export default interface GenericInputMethodAPI {
  registerInputMethod: (imConf: InputMethodConf) => void;
  registerExpander: (name: string, expander: Expander) => boolean;
  registerScopeProvider: (
    languages: readonly string[],
    provider: ScopeProvider
  ) => Disposable;
  unregisterInputMethodByName: (name: string) => Thenable<boolean>;
  invokeInputMethod: (
    editor: TextEditor,
    name?: string | InputMethodConf
  ) => void;
}
