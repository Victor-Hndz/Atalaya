// The contract of an extension (docs/ia/extensions.md), as types. For editors, agents and `npm run types`: nothing loads this file.
//
//   server.js   /** @type {import('../atalaya').ExtensionServer} */
//               module.exports = { … };
//   page.js     // @ts-check
//               /// <reference path="../atalaya.d.ts" />
//               Atalaya.register('name', { … });
//
// An extension in its own repository can keep a copy of this file next to it.

export type Priority = 'high' | 'medium' | 'low';
export type Lang = 'es' | 'en';
export type Text = Partial<Record<Lang, string>>;

export interface Validation { name: string; ok: boolean }

/** A card. Extensions add their own fields (extension.json, `fields.card`), stored flat. */
export interface Card {
  id: string;
  title: string;
  description: string;
  /** Id of its column. */
  column: string;
  order: number;
  /** Id of its epic; '' for a loose card. */
  epic: string;
  /** Code of a group of its epic, or ''. */
  group: string;
  /** Id of the card it is a subtask of, or ''. */
  parent: string;
  priority: Priority;
  tags: string[];
  dependsOn: string[];
  type: string;
  size: string;
  estimateH: number;
  /** The day it has to be done by (`YYYY-MM-DD`), or ''. */
  due: string;
  validations: Validation[];
  /** Why it is blocked; '' when it is not. */
  blocked: string;
  /** Why it was left for now; '' when it is not paused. Reaching done clears it. */
  paused: string;
  creator: string;
  /** The first one is the main one. */
  owners: string[];
  archived: boolean;
  /** When it arrived at the column with role `done`, or ''. */
  doneAt: string;
  createdAt: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  [field: string]: any;
}

export interface Epic {
  id: string;
  title: string;
  color: string;
  description: string;
  groups: { code: string; title: string }[];
  completed: boolean;
  archived: boolean;
  version: number;
  [field: string]: any;
}

export interface Column { id: string; name: string; /** Stable: look columns up by role, never by name or id. */ role: string; color: string; /** The most cards it should hold; missing: no limit. It only warns. */ limit?: number }
export interface Catalogs { types: string[]; sizes: { id: string; hours: number }[]; validations: string[] }
export interface Person { name: string; color: string }
export interface User extends Person { id: string }

export interface Board {
  id: string;
  title: string;
  mode: 'private' | 'shared';
  archiveAfterH: number;
  package: string;
  /** Extensions that are on, with their settings on this board. */
  extensions: Record<string, Settings>;
  /** Data of each extension on this board. */
  ext: Record<string, any>;
  next: { T: number; E: number };
  columns: Column[];
  catalogs: Catalogs;
  people: Record<string, Person>;
  epics: Epic[];
  cards: Card[];
}

export type Settings = Record<string, any>;
/** What a write touches: `ext:<name>` is the data of an extension. */
export type Kind = 'card' | 'epic' | 'board' | 'columns' | 'catalogs' | 'extensions' | `ext:${string}`;
/** A change being made: the state before the first touch. */
export interface Change { kind: Kind; id: string | null; before: any }
/** A line of the history. */
export interface Entry {
  id: string;
  at: string;
  by: string;
  changes: (Change & { after: any })[];
  /** The extension (or `auto-archive`) that wrote it on its own: undo skips it. */
  via?: string;
  /** The AI the person did it with, as its app calls itself; without it, they did it on the page. */
  with?: string;
  undoes?: string;
  redoes?: string;
  /** The entry it took the board back to. */
  back?: string;
  /** Brought from somewhere else, such as another computer. */
  foreign?: boolean;
  /** What the extension that brought it knows of who signed it; its `history` says it on the page. */
  signs?: string[];
}

// ---------- extension.json ----------
export interface FieldSpec {
  type: 'text' | 'list' | 'number' | 'object' | 'json';
  default?: any;
  /** A new subtask takes it from its parent. */
  inherit?: boolean;
  /** Only the server code of the extension writes it. */
  readOnly?: boolean;
  /** A number that may be negative. */
  signed?: boolean;
  /** Not shown in the generic form of the card. */
  hidden?: boolean;
  /** A text edited in a textarea. */
  multiline?: boolean;
}
export type FieldSpecs = Record<string, FieldSpec>;

export interface SettingSpec {
  type: 'text' | 'number' | 'boolean' | 'list';
  label?: Text;
  help?: Text;
  placeholder?: string;
  advanced?: boolean;
  /** Belongs to this computer or person: never written to a shared board. */
  private?: boolean;
}

export interface Manifest {
  /** The name of its folder. */
  name: string;
  version?: string;
  author?: string;
  license?: string;
  /** Versions of Atalaya it works with, such as `>=2.1.0 <3.0.0`. */
  atalaya?: string;
  description?: string;
  about?: Partial<Record<Lang, { title: string; text: string; for?: string }>>;
  deprecated?: string;
  uses?: ('team' | 'time' | 'code')[];
  programs?: string[];
  /** What it uses, for whoever installs it. `programs`: those that come with the system or it can do without. Shown with what its code does. */
  touches?: { programs?: string[]; sites?: string[]; folders?: Text };
  settings?: Record<string, SettingSpec>;
  roles?: string[];
  requires?: string[];
  exclusive?: boolean;
  fields?: { card?: FieldSpecs; epic?: FieldSpecs };
  labels?: Partial<Record<Lang, Record<string, string>>>;
}

// ---------- server.js ----------
type Awaitable<T> = T | Promise<T>;

export interface ServerContext {
  board: Board;
  /** The name of the extension. */
  name: string;
  user: User;
  /** Language of the page. */
  lang: Lang;
  /** Its settings on this board. */
  config: Settings;
  /** What tests inject instead of the real thing, such as `services.az`. */
  services: Record<string, any>;
  now(): Date;
  /** The error to throw: the client gets the message and the status. */
  error(message: string, status?: number, extra?: object): Error & { status: number };
  /** Its data on this board (`board.ext[name]`), created empty. */
  data(): any;
  /** Before changing something. */
  touch(kind: Kind, id?: string | null): void;
  /** Once, after changing. Null when nothing really changed. */
  commit(extra?: { via?: string; foreign?: boolean; by?: string; [key: string]: any }): Entry | null;
  /** Replaces (or removes, with null) a whole object, touching it first. */
  set(kind: Kind, id: string | null, value: any): void;
  column(role: string): Column | undefined;
  /** Position of a column on the board. */
  rank(columnId: string): number;
  /** To the end of a column. */
  move(card: Card, columnId: string): void;
  createCard(fields: Partial<Card>): Card;
  /** `api` of another extension. */
  use(name: string): any;
  /** What an extension lets the board hold of that data (its `keep`); the data itself if it has none. */
  keep(name: string, data: any): any;
  unshared(): { extensions: { name: string; card: string[]; epic: string[] }[]; settings: Record<string, string[]> };
  /** Whether another member of a shared board can turn that extension on ('free'), the person has to accept it ('ask': it declares `programs` or was installed by them) or it is not installed ('missing'). */
  consentOf(name: string): 'free' | 'ask' | 'missing';
  /** The other boards, with their settings of this extension. */
  others(): { id: string; title: string; config: Settings }[];
  /** Its own folder; it may not exist yet. */
  dir: string;
  /** Whether it could write at once; if not, it keeps trying. */
  writeJson(file: string, value: any): boolean;
  /** A key that must not be left readable: protected with the account of the system, if it can. `''` if the file is not there; it throws if it cannot be opened with this account. */
  readSecret(file: string): string;
  /** It throws if the keys cannot be opened just now. One that this account cannot open is set aside, not deleted. */
  writeSecret(file: string, text: string): void;
  /** `line` ends in `\n`. It is never lost while Atalaya is open: if it cannot be written now, not even for lack of room, it keeps trying, in order. */
  appendLine(file: string, line: string): boolean | number;
  /** Tells the open pages that the board changed, without a write. */
  notify(): void;
  /** In onChange, `via` of the write. */
  via?: string;
  /** In validators, the card or epic before the change; null when new. */
  before?: any;
}

export interface RouteContext extends ServerContext {
  /** `prs/:key` gives `params.key`. */
  params: Record<string, string>;
  query: Record<string, string>;
  body: any;
}

export interface Tool {
  name: string;
  description: string;
  /** One of its routes, such as `GET summary`. */
  route: string;
  /** JSON Schema of the arguments; `board` is added on its own. */
  inputSchema: { type: 'object'; properties?: Record<string, object>; required?: string[] };
}

export interface Task {
  minutes?: number;
  seconds?: number;
  atStart?: boolean;
  run(ctx: ServerContext): Awaitable<unknown>;
}

export interface ExtensionServer {
  /**
   * What the board may hold of its data (`board.ext[name]`), which everyone on a shared board sees: a list of what stays, not of what
   * goes. It runs when the board is opened and in every write, also with what comes from another computer. It must take anything.
   */
  keep?(data: any): any;
  /** After the checks of the core and before saving: throw `ctx.error()` to refuse. */
  validateCard?(card: Card, input: any, ctx: ServerContext): void;
  validateEpic?(epic: Epic, input: any, ctx: ServerContext): void;
  /** Inside every write of the board, except undo, redo and foreign ones. It may touch and change more. */
  onChange?(changes: Change[], ctx: ServerContext): void;
  /** The person turns it off on the board: the last chance to close what it has open, in the same write. If it throws, it is turned off all the same. */
  onTurnOff?(ctx: ServerContext): void;
  /**
   * Before every write is saved, undo and import too: the reason why this person may not make it (403), or nothing. `share` answers here
   * for the boards with permissions. A task that is refused stops without a line in the log.
   */
  refuses?(entry: Partial<Entry> & { changes: (Change & { after: any })[] }, ctx: ServerContext): string;
  /** After each saved write. */
  onCommit?(entry: Entry, ctx: ServerContext): void;
  /** What the page gets as `ctx.view`. */
  view?(ctx: ServerContext): any;
  /** What it adds to the summary of some days (both included, `YYYY-MM-DD`): the page gets it in its `recap` and the AI as it is. */
  recap?(ctx: ServerContext, days: { from: string; to: string }): any;
  /** `'GET summary'`, `'DELETE prs/:key'`: returns the body, or `[status, body]`. */
  routes?: Record<string, (ctx: RouteContext) => Awaitable<any>>;
  tools?: Tool[];
  tasks?: Task[];
  /** For other extensions (`ctx.use(name)`) and for tests. */
  api?: any;
}

// ---------- page.js ----------
export type Badge = Node | string | { text: string; title?: string; className?: string; tone?: '' | 'info' | 'ok' | 'warn' | 'accent' | 'bad'; quiet?: boolean } | { bar: number; over?: boolean; label?: string; title?: string };

export interface PageContext {
  name: string;
  board: Board;
  me: User;
  lang: Lang;
  /** What `view` of its server.js returned. */
  view: any;
  config: Settings;
  /** `board.ext[name]`. */
  data: any;
  el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K];
  button(text: string, onClick?: (e: MouseEvent) => void, className?: string): HTMLButtonElement;
  avatar(personId: string, big?: boolean): HTMLElement;
  api(method: string, url: string, body?: any): Promise<any>;
  /** The address of one of its routes on this board. */
  url(rest?: string): string;
  /** Shows the error if it fails. */
  run<T>(promise: Promise<T>): Promise<T | void>;
  toast(text: string, change?: string, kind?: 'undo' | 'redo'): void;
  ask(options: { title: string; text?: string; ok?: string; input?: any; choices?: any; danger?: boolean }): Promise<any>;
  copy(text: string, message: string): Promise<void>;
  /** A message of the server in the language of the page. */
  errorText(message: string): string;
  openCard(id: string | null): void;
  openGuide(): void;
  openView(title: string, ...nodes: Node[]): void;
  closeView(): void;
  showBoard(id: string): Promise<void>;
  refresh(): Promise<void>;
  extTitle(name: string): string;
  /** For `ask`, if the extension has the setting `onlyMe`: whether what it does on its own stays on this computer ('me') or reaches everyone ('all'). */
  onlyMeChoices(name: string): string[][] | null;
  /** Why a card is blocked, as its extension says it (its `blocked`), or the same text. */
  blockedText(text: string): string;
  /** What the active extensions say to whoever is about to share the board (their `sharing`). */
  sharingNotes(): string[];
  homepage: string;
  docsLink(to: string, text: string): HTMLAnchorElement;
}

export interface ExtensionPage {
  badges?(card: Card, ctx: PageContext): Badge[];
  header?(ctx: PageContext): Node[] | undefined;
  /** `read` returns the fields to save; without it, the part only shows. */
  detail?(card: Card, ctx: PageContext): { node: Node; read?(): Partial<Card> } | null | undefined;
  filters?(ctx: PageContext): { id: string; label: string; options: /** [value, text] */ string[][]; match(card: Card, value: string): boolean }[];
  keys?: Record<string, (ctx: PageContext) => void>;
  highlight?(card: Card, ctx: PageContext): { color: string; seconds: number; title: string } | null | undefined;
  /**
   * The reason of a block that its server.js wrote, in the language of the page and with what this computer knows; '' if it is not its
   * own. The board holds the reason without names or language: on a shared board, everyone reads it.
   */
  blocked?(text: string, ctx: PageContext): string;
  /**
   * What to show in the summary of the board from what each `recap` of a server.js returned, by extension: figures `[value, label]`, and a
   * short text for each card. A card with text that did not move is shown too.
   */
  recap?(found: Record<string, any>, ctx: PageContext): { figures?: [string, string][]; cards?: Record<string, string> } | null | undefined;
  /** What to add to an entry of the history, next to who wrote it. */
  history?(entry: Entry, ctx: PageContext): Node[] | null | undefined;
  /**
   * Why this person cannot change something, or '' if they can: the page turns off its buttons and shows the reason. `kind`: card, epic,
   * board, columns, catalogs, extensions or back (to an earlier moment); `what`: which one, if it is about one. It only shows it: what
   * refuses is `refuses` in server.js.
   */
  locked?(kind: string, what: any, ctx: PageContext): string;
  /** A warning for whoever is about to share the board, or '' if there is nothing to say. */
  sharing?(ctx: PageContext): string;
  guide?(ctx: PageContext): { title: string; nodes: Node[] } | null | undefined;
  /** [pattern of the message in English, its text], as in String.replace. */
  errors?: Partial<Record<Lang, (RegExp | string)[][]>>;
}

declare global {
  /** In page.js. */
  var Atalaya: { register(name: string, page: ExtensionPage): void };
}
