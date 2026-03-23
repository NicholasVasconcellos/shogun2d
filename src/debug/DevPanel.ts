import { SerializedField } from '../gameObject/GameObject';

export interface DevPanelTargetOptions {
  isOverridden?: (key: string) => boolean;
  onResetField?: (key: string) => void;
  playerUpdate?: () => {
    fps: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    state: string;
  };
}

export class DevPanel {
  private container: HTMLDivElement;
  private openLevelBuilder: () => void;
  private openSpriteEditor: () => void;
  private visible = true;
  private inputMap: Map<string, HTMLInputElement> = new Map();

  // Runtime info elements (created once in constructor)
  private runtimeSection: HTMLDivElement;
  private fpsText: HTMLSpanElement;
  private posText: HTMLSpanElement;
  private velText: HTMLSpanElement;
  private stateText: HTMLSpanElement;

  // View colliders toggle
  private viewCollidersInput?: HTMLInputElement;

  // Content area for fields (rebuilt on setTarget)
  private fieldContainer: HTMLDivElement;

  // Current target state
  private currentOnChange: ((key: string, value: unknown) => void) | null = null;
  private currentTargetOptions: DevPanelTargetOptions | null = null;
  private currentFields: SerializedField[] = [];

  // Content wrapper for toggle collapse
  private contentWrapper: HTMLDivElement;

  // Collapsed state per category (persists across setTarget calls)
  private collapsedCategories: Set<string> = new Set();

  constructor(
    openLevelBuilder: () => void,
    openSpriteEditor: () => void,
    options?: {
      viewColliders?: boolean;
      onViewCollidersChange?: (enabled: boolean) => void;
    }
  ) {
    this.openLevelBuilder = openLevelBuilder;
    this.openSpriteEditor = openSpriteEditor;

    // Build DOM
    this.container = document.createElement('div');
    this.container.id = 'dev-panel';
    Object.assign(this.container.style, {
      position: 'fixed',
      top: '0',
      right: '0',
      width: '320px',
      maxHeight: '100vh',
      overflowY: 'auto',
      background: 'rgba(10,10,30,0.92)',
      color: '#e0e0e0',
      fontFamily: '"JetBrains Mono", "Fira Code", monospace',
      fontSize: '11px',
      padding: '8px',
      zIndex: '9999',
      borderLeft: '2px solid #e85d04',
      userSelect: 'none',
    });

    // Header
    const header = document.createElement('div');
    Object.assign(header.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: '8px',
      borderBottom: '1px solid #333',
      paddingBottom: '6px',
    });

    const title = document.createElement('span');
    title.textContent = 'DEV PANEL';
    title.style.color = '#e85d04';
    title.style.fontWeight = 'bold';
    title.style.fontSize = '13px';

    const toggleBtn = document.createElement('button');
    toggleBtn.textContent = '[ - ]';
    Object.assign(toggleBtn.style, {
      background: 'none',
      border: '1px solid #555',
      color: '#aaa',
      cursor: 'pointer',
      fontSize: '11px',
      padding: '2px 6px',
    });

    const docsLink = document.createElement('a');
    docsLink.textContent = '[ DOCS ]';
    docsLink.href = '/docs.html';
    docsLink.target = '_blank';
    Object.assign(docsLink.style, {
      color: '#7fdbca',
      textDecoration: 'none',
      fontSize: '11px',
      border: '1px solid #555',
      padding: '2px 6px',
      cursor: 'pointer',
    });

    const levelBuilderBtn = document.createElement('button');
    levelBuilderBtn.textContent = '[ LEVEL BUILDER ]';
    Object.assign(levelBuilderBtn.style, {
      background: 'none',
      border: '1px solid #555',
      color: '#7fdbca',
      cursor: 'pointer',
      fontSize: '11px',
      padding: '2px 6px',
    });
    levelBuilderBtn.addEventListener('click', () => {
      this.openLevelBuilder();
    });

    const spriteEditorBtn = document.createElement('button');
    spriteEditorBtn.textContent = '[ SPRITE EDITOR ]';
    Object.assign(spriteEditorBtn.style, {
      background: 'none',
      border: '1px solid #555',
      color: '#7fdbca',
      cursor: 'pointer',
      fontSize: '11px',
      padding: '2px 6px',
    });
    spriteEditorBtn.addEventListener('click', () => {
      this.openSpriteEditor();
    });

    header.appendChild(title);
    const headerBtns = document.createElement('div');
    Object.assign(headerBtns.style, { display: 'flex', gap: '4px' });
    headerBtns.appendChild(docsLink);
    headerBtns.appendChild(levelBuilderBtn);
    headerBtns.appendChild(spriteEditorBtn);
    headerBtns.appendChild(toggleBtn);
    header.appendChild(headerBtns);
    this.container.appendChild(header);

    // Content wrapper (everything below header, collapsible)
    this.contentWrapper = document.createElement('div');
    this.container.appendChild(this.contentWrapper);

    // Runtime info (hidden by default, shown when playerUpdate is provided)
    this.runtimeSection = this.createSection('Runtime', this.contentWrapper);
    this.fpsText = this.createInfoLine(this.runtimeSection, 'FPS');
    this.posText = this.createInfoLine(this.runtimeSection, 'Position');
    this.velText = this.createInfoLine(this.runtimeSection, 'Velocity');
    this.stateText = this.createInfoLine(this.runtimeSection, 'State');
    this.viewCollidersInput = this.createToggleRow(
      this.runtimeSection,
      'View Colliders',
      options?.viewColliders ?? false,
      (enabled) => options?.onViewCollidersChange?.(enabled)
    );
    this.runtimeSection.style.display = 'none';

    // Field container (rebuilt on setTarget)
    this.fieldContainer = document.createElement('div');
    this.contentWrapper.appendChild(this.fieldContainer);

    // Default: nothing selected
    this.showPlaceholder();

    document.body.appendChild(this.container);

    // Toggle collapse
    toggleBtn.addEventListener('click', () => {
      const isHidden = this.contentWrapper.style.display === 'none';
      this.contentWrapper.style.display = isHidden ? '' : 'none';
      toggleBtn.textContent = isHidden ? '[ - ]' : '[ + ]';
    });

    // Toggle visibility with backtick/F1
    document.addEventListener('keydown', (e) => {
      if (e.key === '`' || e.key === 'F1') {
        e.preventDefault();
        this.visible = !this.visible;
        this.container.style.display = this.visible ? '' : 'none';
      }
    });
  }

  setTarget(
    fields: SerializedField[],
    onChange: (key: string, value: unknown) => void,
    options?: DevPanelTargetOptions
  ): void {
    this.currentFields = fields;
    this.currentOnChange = onChange;
    this.currentTargetOptions = options ?? null;
    this.inputMap.clear();

    // Clear field container
    this.fieldContainer.innerHTML = '';

    // Show/hide runtime section
    this.runtimeSection.style.display = options?.playerUpdate ? '' : 'none';

    // Render field sections by category (collapsible)
    const categories = [...new Set(fields.map(f => f.category))];
    for (const cat of categories) {
      const section = this.createSection(cat, this.fieldContainer, true);
      const catFields = fields.filter(f => f.category === cat);
      for (const field of catFields) {
        this.createFieldRow(section, field);
      }
    }

    // Reset button
    const resetBtn = document.createElement('button');
    resetBtn.textContent = 'Reset All to Defaults';
    Object.assign(resetBtn.style, {
      width: '100%',
      padding: '6px',
      marginTop: '8px',
      background: '#2a1a1a',
      border: '1px solid #e85d04',
      color: '#e85d04',
      cursor: 'pointer',
      fontSize: '11px',
    });
    resetBtn.addEventListener('click', () => this.resetDefaults());
    this.fieldContainer.appendChild(resetBtn);
  }

  clearTarget(): void {
    this.currentFields = [];
    this.currentOnChange = null;
    this.currentTargetOptions = null;
    this.inputMap.clear();
    this.fieldContainer.innerHTML = '';
    this.runtimeSection.style.display = 'none';
    this.showPlaceholder();
  }

  private showPlaceholder(): void {
    const placeholder = document.createElement('div');
    Object.assign(placeholder.style, {
      color: '#666',
      textAlign: 'center',
      padding: '24px 8px',
      fontStyle: 'italic',
    });
    placeholder.textContent = 'Nothing selected';
    this.fieldContainer.appendChild(placeholder);
  }

  private createSection(title: string, parent: HTMLElement, collapsible = false): HTMLDivElement {
    const section = document.createElement('div');
    section.style.marginBottom = '6px';

    const label = document.createElement('div');
    const isCollapsed = collapsible && this.collapsedCategories.has(title);
    label.textContent = (collapsible ? (isCollapsed ? '\u25b6 ' : '\u25bc ') : '') + title.toUpperCase();
    Object.assign(label.style, {
      color: '#e85d04',
      fontSize: '10px',
      fontWeight: 'bold',
      letterSpacing: '1px',
      marginTop: '6px',
      marginBottom: '4px',
      borderBottom: '1px solid #333',
      paddingBottom: '2px',
      cursor: collapsible ? 'pointer' : 'default',
    });

    const content = document.createElement('div');
    if (isCollapsed) {
      content.style.display = 'none';
    }

    if (collapsible) {
      label.addEventListener('click', () => {
        const nowCollapsed = content.style.display === 'none';
        content.style.display = nowCollapsed ? '' : 'none';
        if (nowCollapsed) {
          this.collapsedCategories.delete(title);
          label.textContent = '\u25bc ' + title.toUpperCase();
        } else {
          this.collapsedCategories.add(title);
          label.textContent = '\u25b6 ' + title.toUpperCase();
        }
      });
    }

    section.appendChild(label);
    section.appendChild(content);
    parent.appendChild(section);
    return content;
  }

  private createInfoLine(parent: HTMLDivElement, label: string): HTMLSpanElement {
    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      justifyContent: 'space-between',
      padding: '1px 0',
    });

    const lbl = document.createElement('span');
    lbl.textContent = label;
    lbl.style.color = '#888';

    const val = document.createElement('span');
    val.textContent = '--';
    val.style.color = '#7fdbca';

    row.appendChild(lbl);
    row.appendChild(val);
    parent.appendChild(row);
    return val;
  }

  private createFieldRow(parent: HTMLDivElement, field: SerializedField): void {
    if (field.fieldType === 'boolean') {
      this.createBooleanFieldRow(parent, field);
      return;
    }
    if (field.fieldType === 'string') {
      this.createStringFieldRow(parent, field);
      return;
    }
    this.createNumberFieldRow(parent, field);
  }

  private createOverrideRow(parent: HTMLDivElement, field: SerializedField): HTMLDivElement {
    const row = document.createElement('div');
    const isOverridden = this.currentTargetOptions?.isOverridden?.(field.key) ?? false;
    Object.assign(row.style, {
      display: 'flex',
      alignItems: 'center',
      padding: '2px 0',
      borderLeft: isOverridden ? '3px solid #4fc3f7' : '3px solid transparent',
      paddingLeft: '4px',
      gap: '4px',
    });

    if (isOverridden && this.currentTargetOptions?.onResetField) {
      const resetBtn = document.createElement('button');
      resetBtn.textContent = '\u00d7';
      Object.assign(resetBtn.style, {
        background: 'none',
        border: '1px solid #4fc3f7',
        color: '#4fc3f7',
        cursor: 'pointer',
        fontSize: '10px',
        padding: '0 3px',
        lineHeight: '14px',
        borderRadius: '2px',
        flexShrink: '0',
      });
      resetBtn.addEventListener('click', () => {
        this.currentTargetOptions?.onResetField?.(field.key);
      });
      row.appendChild(resetBtn);
    }

    parent.appendChild(row);
    return row;
  }

  private createNumberFieldRow(parent: HTMLDivElement, field: SerializedField): void {
    const row = this.createOverrideRow(parent, field);
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';

    const label = document.createElement('span');
    label.textContent = field.label;
    Object.assign(label.style, {
      color: '#bbb',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      flex: '1',
      minWidth: '0',
    });

    const controls = document.createElement('div');
    Object.assign(controls.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      flexShrink: '0',
    });

    const step = field.step ?? 1;
    const min = field.min ?? -Infinity;
    const max = field.max ?? Infinity;

    const arrowBtnStyle = {
      background: '#2a2a3e',
      border: '1px solid #444',
      color: '#ccc',
      cursor: 'pointer',
      fontSize: '11px',
      padding: '0 5px',
      lineHeight: '18px',
      borderRadius: '2px',
    };

    const decBtn = document.createElement('button');
    decBtn.textContent = '\u2212';
    Object.assign(decBtn.style, arrowBtnStyle);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = this.formatValue(field.value as number, step);
    Object.assign(input.style, {
      background: '#2a2a3e',
      border: '1px solid #444',
      color: '#7fdbca',
      width: '52px',
      textAlign: 'center',
      fontSize: '11px',
      padding: '1px 2px',
      borderRadius: '2px',
      outline: 'none',
      fontFamily: 'inherit',
    });

    const incBtn = document.createElement('button');
    incBtn.textContent = '+';
    Object.assign(incBtn.style, arrowBtnStyle);

    const clamp = (v: number) => Math.min(max, Math.max(min, v));

    const commitValue = () => {
      const parsed = parseFloat(input.value);
      if (isNaN(parsed)) {
        input.value = this.formatValue(field.value as number, step);
        return;
      }
      const clamped = clamp(parsed);
      this.currentOnChange?.(field.key, clamped);
      input.value = this.formatValue(clamped, step);
    };

    input.addEventListener('blur', commitValue);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitValue();
        input.blur();
      }
      e.stopPropagation();
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    input.addEventListener('keypress', (e) => e.stopPropagation());

    decBtn.addEventListener('click', () => {
      const cur = parseFloat(input.value) || (field.value as number);
      const clamped = clamp(cur - step);
      this.currentOnChange?.(field.key, clamped);
      input.value = this.formatValue(clamped, step);
    });

    incBtn.addEventListener('click', () => {
      const cur = parseFloat(input.value) || (field.value as number);
      const clamped = clamp(cur + step);
      this.currentOnChange?.(field.key, clamped);
      input.value = this.formatValue(clamped, step);
    });

    this.inputMap.set(field.key, input);

    row.appendChild(label);
    controls.appendChild(decBtn);
    controls.appendChild(input);
    controls.appendChild(incBtn);
    row.appendChild(controls);
  }

  private createBooleanFieldRow(parent: HTMLDivElement, field: SerializedField): void {
    const row = this.createOverrideRow(parent, field);
    row.style.justifyContent = 'space-between';

    const label = document.createElement('span');
    label.textContent = field.label;
    Object.assign(label.style, {
      color: '#bbb',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      flex: '1',
    });

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = field.value as boolean;
    Object.assign(input.style, {
      accentColor: '#e85d04',
      cursor: 'pointer',
      flexShrink: '0',
    });

    input.addEventListener('change', () => {
      this.currentOnChange?.(field.key, input.checked);
    });

    this.inputMap.set(field.key, input);

    row.appendChild(label);
    row.appendChild(input);
  }

  private createStringFieldRow(parent: HTMLDivElement, field: SerializedField): void {
    const row = this.createOverrideRow(parent, field);
    row.style.justifyContent = 'space-between';

    const label = document.createElement('span');
    label.textContent = field.label;
    Object.assign(label.style, {
      color: '#bbb',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      flex: '1',
      minWidth: '0',
    });

    const input = document.createElement('input');
    input.type = 'text';
    input.value = field.value as string;
    Object.assign(input.style, {
      background: '#2a2a3e',
      border: '1px solid #444',
      color: '#7fdbca',
      width: '100px',
      fontSize: '11px',
      padding: '1px 4px',
      borderRadius: '2px',
      outline: 'none',
      fontFamily: 'inherit',
      flexShrink: '0',
    });

    const commitValue = () => {
      this.currentOnChange?.(field.key, input.value);
    };

    input.addEventListener('blur', commitValue);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitValue();
        input.blur();
      }
      e.stopPropagation();
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    input.addEventListener('keypress', (e) => e.stopPropagation());

    this.inputMap.set(field.key, input);

    row.appendChild(label);
    row.appendChild(input);
  }

  private createToggleRow(
    parent: HTMLDivElement,
    labelText: string,
    initialValue: boolean,
    onChange: (value: boolean) => void
  ): HTMLInputElement {
    const row = document.createElement('label');
    Object.assign(row.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: '3px 0',
      cursor: 'pointer',
    });

    const label = document.createElement('span');
    label.textContent = labelText;
    label.style.color = '#888';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = initialValue;
    Object.assign(input.style, {
      accentColor: '#19c37d',
      cursor: 'pointer',
    });
    input.addEventListener('change', () => onChange(input.checked));

    row.appendChild(label);
    row.appendChild(input);
    parent.appendChild(row);
    return input;
  }

  private formatValue(v: number, step: number): string {
    const decimals = step < 1 ? (step < 0.1 ? 2 : 1) : 0;
    return v.toFixed(decimals);
  }

  resetDefaults(): void {
    for (const f of this.currentFields) {
      this.currentOnChange?.(f.key, f.value);
      const input = this.inputMap.get(f.key);
      if (!input) continue;
      if (f.fieldType === 'boolean') {
        (input as HTMLInputElement).checked = f.value as boolean;
      } else if (f.fieldType === 'number') {
        input.value = this.formatValue(f.value as number, f.step ?? 1);
      } else {
        input.value = f.value as string;
      }
    }
  }

  update(): void {
    if (!this.visible) return;

    const playerUpdate = this.currentTargetOptions?.playerUpdate;
    if (!playerUpdate) return;

    const info = playerUpdate();
    this.fpsText.textContent = `${info.fps}`;
    this.fpsText.style.color = info.fps < 30 ? '#ff6b6b' : info.fps < 55 ? '#ffd93d' : '#7fdbca';
    this.posText.textContent = `${info.x}, ${info.y}`;
    this.velText.textContent = `${info.vx}, ${info.vy}`;
    this.stateText.textContent = info.state || 'AIR';
  }

  destroy(): void {
    this.container.remove();
  }

  setViewCollidersEnabled(enabled: boolean): void {
    if (this.viewCollidersInput) {
      this.viewCollidersInput.checked = enabled;
    }
  }
}
