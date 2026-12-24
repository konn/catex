import {
  CompletionItemProvider,
  QuickPickItem,
  SnippetString,
  TextEditor
} from "vscode";

export type ScopeProvider = (text: string, offset: number) => Iterable<string>;

export interface ContextGuardConfig {
  onlyIn?: string[];
  notIn?: string[];
  skipAfterEscape?: boolean;
}

export interface InputMethod extends CompletionItemProvider {
  name: string;
  languages: string[];
  triggers: string[];
  enabled: boolean;
  autoTrigger: boolean;
  contextGuard?: ContextGuardConfig;
  renderMode: Expander;
  commandName?: string;
  dictionary: InputMethodItem[];
  rebuildTrie?: () => void;
  quickPickItems(): Promise<RenderableQuickPickItem[]>;
  invokeQuickPick(editor: TextEditor, forced?: boolean): Promise<void>;
}

export interface InputMethodItem extends ToSnippet {
  label: string;
  body: string;
  description?: string;
}

export interface ToSnippet {
  toSnippet(selection?: string | { value: string }): SnippetString;
}

export enum RenderMode {
  Snippet = "snippet",
  String = "string"
}

export interface RenderableQuickPickItem extends QuickPickItem, ToSnippet {}

export interface InputMethodConf {
  name: string;
  languages: string[];
  triggers: string[];
  dictionary: (InputMethodItemConfig | string)[] | string;
  enabled?: boolean;
  autoTrigger?: boolean;
  context?: ContextGuardConfig;
  renderMode?: RenderMode | string | Expander;
  commandName?: string;
  showQuickPick?: (
    im: InputMethod,
    editor: TextEditor,
    forced?: boolean
  ) => any;
  configurationName?: string;
  onDidChangeConfiguration?: (config: any) => InputMethodItemConfig[];
}

export interface InputMethodItemConfig {
  label: string;
  body: string;
  description?: string;
  [index: string]: any;
}

export type Expander = (conf: InputMethodItemConfig) => InputMethodItem;
