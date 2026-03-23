// ─── SVG Icons ───────────────────────────────────────────────────────────────
const paintSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.37 2.63 14 7l-1.59-1.59a2 2 0 0 0-2.82 0L8 7l9 9 1.59-1.59a2 2 0 0 0 0-2.82L17 10l4.37-4.37a2.12 2.12 0 1 0-3-3Z"/><path d="M9 8c-2 3-4 3.5-7 4l8 10c2-1 6-5 6-7"/><path d="M14.5 17.5 4.5 15"/></svg>';
const eraserSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>';
const moveSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>';
const selectSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/><path d="m13 13 6 6"/></svg>';
const undoSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>';
const redoSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>';
const exitSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>';

// ─── Tool definitions per mode ───────────────────────────────────────────────
interface ToolDef {
  name: string;
  icon: string;
  title: string;
}

const TILESET_TOOLS: ToolDef[] = [
  { name: 'paint', icon: paintSvg, title: 'Paint (B)' },
  { name: 'eraser', icon: eraserSvg, title: 'Eraser (E)' },
  { name: 'move', icon: moveSvg, title: 'Move (M)' },
];

const GAME_EDITOR_TOOLS: ToolDef[] = [
  { name: 'select', icon: selectSvg, title: 'Select (S)' },
  { name: 'move', icon: moveSvg, title: 'Move (M)' },
];

// ─── Callback interface ──────────────────────────────────────────────────────
export interface EditorToolbarCallbacks {
  onToolSelected: (tool: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onExit: () => void;
}

// ─── EditorToolbar ───────────────────────────────────────────────────────────
export class EditorToolbar {
  private container: HTMLDivElement;
  private toolBtns: Record<string, HTMLButtonElement> = {};
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private toolGroup!: HTMLDivElement;
  private activeTool = '';
  private currentMode: 'tileset' | 'gameEditor' = 'tileset';
  private callbacks: EditorToolbarCallbacks;

  constructor(callbacks: EditorToolbarCallbacks) {
    this.callbacks = callbacks;

    // Main container — centered top toolbar
    this.container = this.el('div', [
      'pointer-events-auto fixed top-4',
      'flex items-center gap-1 px-2 py-1.5 rounded-lg',
      'bg-panel-bg/[0.96] border border-brd backdrop-blur-sm',
    ].join(' '));
    this.container.style.left = 'calc(260px + (100% - 260px) / 2)';
    this.container.style.transform = 'translateX(-50%)';
    this.container.style.zIndex = '10001';

    // Tool buttons group
    this.toolGroup = this.el('div', 'flex items-center gap-1');
    this.container.appendChild(this.toolGroup);

    // Separator
    const sep = this.el('div', 'w-px h-6 bg-brd/60 mx-1');
    this.container.appendChild(sep);

    // Undo button
    this.undoBtn = this.el('button', this.actionBtnClass()) as HTMLButtonElement;
    this.undoBtn.innerHTML = undoSvg;
    this.undoBtn.title = 'Undo (Ctrl+Z)';
    this.undoBtn.disabled = true;
    this.undoBtn.addEventListener('click', () => this.callbacks.onUndo());
    this.container.appendChild(this.undoBtn);

    // Redo button
    this.redoBtn = this.el('button', this.actionBtnClass()) as HTMLButtonElement;
    this.redoBtn.innerHTML = redoSvg;
    this.redoBtn.title = 'Redo (Ctrl+Shift+Z)';
    this.redoBtn.disabled = true;
    this.redoBtn.addEventListener('click', () => this.callbacks.onRedo());
    this.container.appendChild(this.redoBtn);

    // Separator
    const sep2 = this.el('div', 'w-px h-6 bg-brd/60 mx-1');
    this.container.appendChild(sep2);

    // Exit button
    const exitBtn = this.el('button', [
      'w-9 h-9 flex items-center justify-center rounded transition-colors',
      'bg-success-dark border border-success/40 text-success',
      'hover:bg-success/20 hover:border-success/60',
    ].join(' ')) as HTMLButtonElement;
    exitBtn.innerHTML = exitSvg;
    exitBtn.title = 'Play (ESC)';
    exitBtn.addEventListener('click', () => this.callbacks.onExit());
    this.container.appendChild(exitBtn);

    // Build initial tool buttons
    this.buildToolButtons(TILESET_TOOLS);

    document.body.appendChild(this.container);
  }

  setMode(mode: 'tileset' | 'gameEditor'): void {
    if (mode === this.currentMode) return;
    this.currentMode = mode;
    const tools = mode === 'tileset' ? TILESET_TOOLS : GAME_EDITOR_TOOLS;
    this.buildToolButtons(tools);
  }

  setActiveTool(tool: string): void {
    this.activeTool = tool;
    this.refreshToolHighlight();
  }

  setUndoRedoState(canUndo: boolean, canRedo: boolean): void {
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
  }

  show(): void {
    this.container.style.display = '';
  }

  hide(): void {
    this.container.style.display = 'none';
  }

  destroy(): void {
    this.container.remove();
  }

  // ── Private ──────────────────────────────────────────────────────────────

  private buildToolButtons(tools: ToolDef[]): void {
    this.toolGroup.innerHTML = '';
    this.toolBtns = {};

    for (const tool of tools) {
      const btn = this.el('button', this.toolBtnClass(false)) as HTMLButtonElement;
      btn.innerHTML = tool.icon;
      btn.title = tool.title;
      btn.addEventListener('click', () => this.callbacks.onToolSelected(tool.name));
      this.toolGroup.appendChild(btn);
      this.toolBtns[tool.name] = btn;
    }

    this.refreshToolHighlight();
  }

  private refreshToolHighlight(): void {
    for (const name of Object.keys(this.toolBtns)) {
      const btn = this.toolBtns[name];
      btn.className = this.toolBtnClass(name === this.activeTool);
    }
  }

  private toolBtnClass(active: boolean): string {
    return [
      'w-9 h-9 flex items-center justify-center rounded transition-colors',
      active
        ? 'bg-accent/20 border border-accent text-accent'
        : 'bg-panel-button border border-brd text-txt-muted hover:bg-brd-bright hover:border-brd-bright',
    ].join(' ');
  }

  private actionBtnClass(): string {
    return [
      'w-9 h-9 flex items-center justify-center rounded transition-colors',
      'bg-panel-button border border-brd text-txt-muted',
      'hover:bg-brd-bright hover:border-brd-bright',
      'disabled:opacity-30 disabled:pointer-events-none',
    ].join(' ');
  }

  private el<K extends keyof HTMLElementTagNameMap = 'div'>(
    tag: K, className: string,
  ): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  }
}
