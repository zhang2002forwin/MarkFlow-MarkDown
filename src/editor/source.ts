import {
  EditorState,
  Compartment,
  Prec,
  type Extension,
} from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  highlightSpecialChars,
  placeholder,
  type Command,
} from '@codemirror/view';
import { bracketMatching } from '@codemirror/language';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
  undoDepth,
  redoDepth,
} from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import {
  syntaxHighlighting,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  foldGutter,
  foldKeymap,
} from '@codemirror/language';
import {
  search,
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  SearchCursor,
} from '@codemirror/search';
import { tags } from '@lezer/highlight';
import type { CursorInfo, ThemeId } from '../types';

export interface SourceCallbacks {
  onChange(value: string): void;
  onCursor(info: CursorInfo): void;
}

const markdownHighlightStyle = HighlightStyle.define([
  { tag: [tags.heading1], fontSize: '1.55em', fontWeight: '700', color: 'var(--heading-color)', lineHeight: '1.4' },
  { tag: [tags.heading2], fontSize: '1.35em', fontWeight: '700', color: 'var(--heading-color)', lineHeight: '1.4' },
  { tag: [tags.heading3], fontSize: '1.2em', fontWeight: '700', color: 'var(--heading-color)', lineHeight: '1.45' },
  { tag: [tags.heading4], fontSize: '1.08em', fontWeight: '700', color: 'var(--heading-color)' },
  { tag: [tags.heading5], fontSize: '1em', fontWeight: '700', color: 'var(--heading-color)' },
  { tag: [tags.heading6], fontSize: '0.95em', fontWeight: '700', color: 'var(--text-muted)' },
  { tag: tags.strong, fontWeight: '700', color: 'var(--text-strong)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--text-muted)' },
  { tag: [tags.link, tags.url], color: 'var(--accent)' },
  { tag: tags.monospace, color: 'var(--syntax-code)', backgroundColor: 'var(--code-bg-inline)', borderRadius: '4px' },
  { tag: [tags.quote, tags.comment], color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: [tags.meta, tags.contentSeparator], color: 'var(--text-faint)' },
  { tag: [tags.processingInstruction, tags.labelName], color: 'var(--syntax-punct)' },
  { tag: [tags.escape, tags.character], color: 'var(--syntax-special)' },
  { tag: [tags.keyword, tags.operator, tags.tagName], color: 'var(--syntax-keyword)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--syntax-string)' },
  { tag: [tags.number, tags.bool, tags.atom, tags.null], color: 'var(--syntax-number)' },
  { tag: [tags.typeName, tags.className, tags.attributeName], color: 'var(--syntax-type)' },
  { tag: [tags.variableName, tags.propertyName, tags.definition(tags.variableName)], color: 'var(--syntax-var)' },
  { tag: [tags.punctuation, tags.bracket, tags.angleBracket, tags.separator], color: 'var(--syntax-punct)' },
]);

function buildTheme(theme: ThemeId): Extension {
  const dark = theme === 'night';
  return [
    EditorView.theme(
      {
        '&': {
          height: '100%',
          backgroundColor: 'transparent',
          color: 'var(--text)',
          fontSize: '14.5px',
        },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': {
          fontFamily: 'var(--font-mono)',
          lineHeight: '1.85',
          overflow: 'auto',
        },
        '.cm-content': {
          caretColor: 'var(--accent)',
          padding: '42px 0 160px',
          maxWidth: '920px',
          minHeight: '100%',
          margin: '0 auto',
        },
        '.cm-line': { padding: '0 10px' },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          color: 'var(--text-faint)',
          border: 'none',
          paddingLeft: '16px',
          paddingRight: '2px',
          fontSize: '12.5px',
          userSelect: 'none',
        },
        '.cm-lineNumbers .cm-gutterElement': {
          padding: '0 10px 0 6px',
          minWidth: '34px',
          opacity: '0.75',
        },
        '.cm-activeLine': { backgroundColor: 'var(--source-active-line)' },
        '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-secondary)', opacity: '1' },
        '.cm-cursor, .cm-dropCursor': {
          borderLeftColor: 'var(--accent)',
          borderLeftWidth: '2px',
        },
        '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
          {
            backgroundColor: 'var(--selection)',
          },
        '.cm-searchMatch': {
          backgroundColor: 'var(--find-match)',
          outline: '1px solid var(--find-match-border)',
          borderRadius: '2px',
        },
        '.cm-searchMatch.cm-searchMatch-selected': {
          backgroundColor: 'var(--find-active)',
          outline: '1px solid var(--accent)',
        },
        '.cm-matchingBracket': {
          backgroundColor: 'var(--selection)',
          outline: '1px solid var(--accent-border)',
        },
        '.cm-foldGutter .cm-gutterElement': {
          color: 'var(--text-faint)',
          cursor: 'pointer',
          padding: '0 2px',
        },
        '.cm-foldPlaceholder': {
          backgroundColor: 'var(--code-bg-inline)',
          border: '1px solid var(--border)',
          color: 'var(--text-muted)',
          borderRadius: '4px',
          padding: '0 6px',
          margin: '0 4px',
        },
        '.cm-placeholder': { color: 'var(--text-faint)' },
        '.cm-selectionMatch': { backgroundColor: 'var(--selection)' },
      },
      { dark },
    ),
    syntaxHighlighting(markdownHighlightStyle, { fallback: true }),
  ];
}

export class SourceController {
  private view: EditorView | null = null;
  private parent: HTMLElement | null = null;
  private theme: ThemeId = 'github';
  private callbacks: SourceCallbacks = { onChange: () => undefined, onCursor: () => undefined };
  private themeCompartment = new Compartment();
  private silent = false;

  configure(callbacks: SourceCallbacks, theme: ThemeId): void {
    this.callbacks = callbacks;
    this.theme = theme;
  }

  get isMounted(): boolean {
    return Boolean(this.view);
  }

  mount(parent: HTMLElement): void {
    this.parent = parent;
    if (this.view) return;
    this.view = new EditorView({
      state: this.createState(''),
      parent,
    });
  }

  private createState(doc: string): EditorState {
    const wrap: (prefix: string, suffix?: string, placeholder?: string) => Command =
      (prefix, suffix = prefix, ph = '') =>
      (view) => {
        this.applyWrap(view, prefix, suffix, ph);
        return true;
      };

    const shortcuts = Prec.high(
      keymap.of([
        { key: 'Mod-b', run: wrap('**', '**', '加粗文本') },
        { key: 'Mod-i', run: wrap('*', '*', '斜体文本') },
        { key: 'Mod-d', run: wrap('~~', '~~', '删除文本') },
        { key: 'Mod-g', run: wrap('`', '`', '代码') },
        { key: 'Mod-u', run: this.wrapCodeBlockCommand('') },
        { key: 'Mod-y', run: redo },
      ]),
    );

    return EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter({ openText: '▾', closedText: '▸' }),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        bracketMatching(),
        rectangularSelection(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        placeholder('开始写作…'),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
          'aria-label': 'Markdown 源代码编辑器',
        }),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        search({ top: true }),
        this.themeCompartment.of(buildTheme(this.theme)),
        shortcuts,
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.silent) {
            this.callbacks.onChange(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            this.callbacks.onCursor({ line: line.number, col: head - line.from + 1 });
          }
        }),
      ],
    });
  }

  setValue(value: string): void {
    if (!this.view) return;
    this.silent = true;
    this.view.setState(this.createState(value));
    this.silent = false;
    this.reportCursor();
  }

  getValue(): string {
    return this.view?.state.doc.toString() ?? '';
  }

  focus(): void {
    this.view?.focus();
  }

  reportCursor(): void {
    if (!this.view) return;
    const head = this.view.state.selection.main.head;
    const line = this.view.state.doc.lineAt(head);
    this.callbacks.onCursor({ line: line.number, col: head - line.from + 1 });
  }

  /** 跳转到指定行（大纲导航）。 */
  goToLine(lineNumber: number): void {
    const view = this.view;
    if (!view) return;
    const line = view.state.doc.line(Math.min(Math.max(1, lineNumber), view.state.doc.lines));
    view.dispatch({
      selection: { anchor: line.from },
      scrollIntoView: true,
      effects: [],
    });
    view.focus();
  }

  setTheme(theme: ThemeId): void {
    this.theme = theme;
    if (!this.view) return;
    this.view.dispatch({ effects: this.themeCompartment.reconfigure(buildTheme(theme)) });
  }

  getSelectionText(): string {
    if (!this.view) return '';
    const sel = this.view.state.selection.main;
    return this.view.state.sliceDoc(sel.from, sel.to);
  }

  canUndo(): boolean {
    return Boolean(this.view && undoDepth(this.view.state) > 0);
  }

  canRedo(): boolean {
    return Boolean(this.view && redoDepth(this.view.state) > 0);
  }

  undo(): void {
    if (!this.view) return;
    undo(this.view);
    this.view.focus();
  }

  redo(): void {
    if (!this.view) return;
    redo(this.view);
    this.view.focus();
  }

  private applyWrap(view: EditorView, prefix: string, suffix: string, ph: string): void {
    const sel = view.state.selection.main;
    const selected = view.state.sliceDoc(sel.from, sel.to);
    if (selected) {
      const insert = `${prefix}${selected}${suffix}`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: {
          anchor: sel.from + prefix.length,
          head: sel.from + prefix.length + selected.length,
        },
        scrollIntoView: true,
      });
    } else {
      const insert = `${prefix}${ph}${suffix}`;
      const start = sel.from + prefix.length;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: start, head: start + ph.length },
        scrollIntoView: true,
      });
    }
    view.focus();
  }

  private wrapCodeBlockCommand(lang: string): Command {
    return (view) => {
      const sel = view.state.selection.main;
      const selected = view.state.sliceDoc(sel.from, sel.to);
      const block = `\`\`\`${lang}\n${selected}\n\`\`\``;
      this.insertBlock(block, true);
      view.focus();
      return true;
    };
  }

  wrapInline(prefix: string, suffix = prefix, placeholderText = ''): void {
    if (!this.view) return;
    this.applyWrap(this.view, prefix, suffix, placeholderText);
  }

  wrapCodeBlock(lang = ''): void {
    const view = this.view;
    if (!view) return;
    const sel = view.state.selection.main;
    const selected = view.state.sliceDoc(sel.from, sel.to);
    this.insertBlock(`\`\`\`${lang}\n${selected}\n\`\`\``, true);
  }

  /** 在光标处插入行内文本（若有选区则替换选区）。 */
  insertText(text: string, selectLength = 0): void {
    const view = this.view;
    if (!view) return;
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: text },
      selection: selectLength > 0 ? { anchor: sel.from, head: sel.from + selectLength } : { anchor: sel.from + text.length },
      scrollIntoView: true,
    });
    view.focus();
  }

  /** 以独立块形式插入文本，自动补齐前后空行；replaceSelection 为 true 时替换当前选区。 */
  insertBlock(block: string, caretAtEnd = true): void {
    const view = this.view;
    if (!view) return;
    const doc = view.state.doc;
    const sel = view.state.selection.main;
    const from = sel.from;
    const to = sel.to;
    const before = doc.sliceString(Math.max(0, from - 2), from);
    const after = doc.sliceString(to, Math.min(doc.length, to + 2));
    const lead = from === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trail = to === doc.length || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const insert = `${lead}${block}${trail}`;
    const caret = caretAtEnd ? from + lead.length + block.length : from + lead.length;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: caret },
      scrollIntoView: true,
    });
    view.focus();
  }

  private selectedLineNumbers(): { start: number; end: number } {
    const view = this.view!;
    const sel = view.state.selection.main;
    const doc = view.state.doc;
    const start = doc.lineAt(sel.from).number;
    let end = doc.lineAt(sel.to).number;
    if (sel.to > sel.from) {
      const endLine = doc.lineAt(sel.to);
      if (sel.to === endLine.from && end > start) end -= 1;
    }
    return { start, end };
  }

  private transformLines(transform: (line: string, index: number) => string): void {
    const view = this.view;
    if (!view) return;
    const doc = view.state.doc;
    const { start, end } = this.selectedLineNumbers();
    let index = 0;
    const changes: { from: number; to: number; insert: string }[] = [];
    for (let n = start; n <= end; n += 1) {
      const line = doc.line(n);
      const next = transform(line.text, index);
      index += 1;
      if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next });
    }
    if (changes.length) view.dispatch({ changes, scrollIntoView: true });
    view.focus();
  }

  setHeading(level: number): void {
    const view = this.view;
    if (!view) return;
    const doc = view.state.doc;
    const { start, end } = this.selectedLineNumbers();
    let allEmpty = true;
    for (let n = start; n <= end; n += 1) {
      if (doc.line(n).text.trim()) {
        allEmpty = false;
        break;
      }
    }
    this.transformLines((line) => {
      if (!line.trim() && !allEmpty) return line;
      const stripped = line.replace(/^ {0,3}#{1,6}[ \t]+/, '');
      if (level <= 0) return stripped;
      return `${'#'.repeat(level)} ${stripped}`;
    });
  }

  toggleLinePrefix(kind: 'quote' | 'unordered' | 'ordered' | 'task'): void {
    const view = this.view;
    if (!view) return;
    const doc = view.state.doc;
    const { start, end } = this.selectedLineNumbers();
    const lines: string[] = [];
    for (let n = start; n <= end; n += 1) lines.push(doc.line(n).text);
    const nonEmpty = lines.filter((l) => l.trim());

    const stripPatterns: Record<string, RegExp> = {
      quote: /^(\s*)>[ \t]?/,
      unordered: /^(\s*)(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/,
      ordered: /^(\s*)(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/,
      task: /^(\s*)(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\][ \t]+/,
    };
    const hasPattern: Record<string, RegExp> = {
      quote: /^\s*>[ \t]?/,
      unordered: /^\s*[-*+][ \t]+/,
      ordered: /^\s*\d+[.)][ \t]+/,
      task: /^\s*[-*+][ \t]+\[[ xX]\][ \t]+/,
    };
    const pattern = hasPattern[kind];
    const allHave = nonEmpty.length > 0 && nonEmpty.every((l) => pattern.test(l));
    const stripPattern = stripPatterns[kind];
    let order = 1;

    this.transformLines((line) => {
      if (!line.trim()) return line;
      const indentMatch = /^(\s*)/.exec(line);
      const indent = indentMatch ? indentMatch[1] : '';
      const content = line.replace(stripPattern, '$1');
      if (allHave) return content;
      if (kind === 'quote') return `${indent}> ${line.trimStart()}`;
      if (kind === 'unordered') return `${indent}- ${content.slice(indent.length)}`;
      if (kind === 'ordered') return `${indent}${order++}. ${content.slice(indent.length)}`;
      return `${indent}- [ ] ${content.slice(indent.length)}`;
    });
  }

  insertHorizontalRule(): void {
    this.insertBlock('---', true);
  }

  /** 全文替换（保留撤销历史）。 */
  replaceAllLiteral(query: string, replacement: string, caseSensitive: boolean): number {
    const view = this.view;
    if (!view || !query) return 0;
    const text = view.state.doc.toString();
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
    const changes: { from: number; to: number; insert: string }[] = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      changes.push({ from: match.index, to: match.index + match[0].length, insert: replacement });
    }
    if (changes.length) view.dispatch({ changes, scrollIntoView: true });
    return changes.length;
  }

  setSearchQuery(queryText: string, caseSensitive: boolean, replacement = ''): void {
    if (!this.view) return;
    const query = new SearchQuery({
      search: queryText,
      caseSensitive,
      literal: true,
      replace: replacement,
    });
    this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  countMatches(queryText: string, caseSensitive: boolean): number {
    if (!this.view || !queryText) return 0;
    const cursor = new SearchCursor(this.view.state.doc, queryText, 0, this.view.state.doc.length, (value) =>
      caseSensitive ? value : value.toLowerCase(),
    );
    let count = 0;
    while (!cursor.next().done) count += 1;
    return count;
  }

  findNext(keepFocus = true): boolean {
    if (!this.view) return false;
    const ok = findNext(this.view);
    if (ok && !keepFocus) this.view.focus();
    return ok;
  }

  findPrevious(keepFocus = true): boolean {
    if (!this.view) return false;
    const ok = findPrevious(this.view);
    if (ok && !keepFocus) this.view.focus();
    return ok;
  }

  replaceNext(keepFocus = true): boolean {
    if (!this.view) return false;
    const ok = replaceNext(this.view);
    if (ok && !keepFocus) this.view.focus();
    return ok;
  }

  replaceAll(keepFocus = true): boolean {
    if (!this.view) return false;
    const ok = replaceAll(this.view);
    if (ok && !keepFocus) this.view.focus();
    return ok;
  }

  destroy(): void {
    this.view?.destroy();
    this.view = null;
  }
}
