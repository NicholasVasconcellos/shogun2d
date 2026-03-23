import { BuilderAssetDefinition, BUILDER_ASSETS } from '../level/builderAssets';
import {
  createLayer,
  deleteLayer,
  getLayerById,
  getLayers,
  LayerData,
  restoreLayer,
  updateLayer,
} from '../level/levelState';
import {
  getAllPrefabs,
  getInstances,
  GameObjectInstanceData,
} from '../gameObject/gameObjectState';

/* ------------------------------------------------------------------ */
/*  Callback interfaces                                                */
/* ------------------------------------------------------------------ */

export interface EditorLeftPanelCallbacks {
  onAssetSelected?: (asset: BuilderAssetDefinition) => void;
  onLayerChanged?: (layerId: string) => void;
  onPrefabSelected?: (prefabId: string) => void;
  onInstanceSelected?: (instanceId: string) => void;
  onColliderChanged?: (width: number, height: number) => void;
  onAddLayer?: () => void;
  onRemoveLayer?: (layerId: string) => void;
  onToggleLayerVisibility?: (layerId: string) => void;
}

export type EditorLeftPanelMode = 'tileset' | 'gameEditor';

/* ------------------------------------------------------------------ */
/*  Texture thumbnail helper                                           */
/* ------------------------------------------------------------------ */

export interface TextureProvider {
  getFrame(key: string, frame: number): {
    cutX: number; cutY: number; cutWidth: number; cutHeight: number;
    source: { image: HTMLImageElement };
  };
}

/* ------------------------------------------------------------------ */
/*  EditorLeftPanel                                                     */
/* ------------------------------------------------------------------ */

export class EditorLeftPanel {
  private root: HTMLDivElement;
  private contentContainer: HTMLDivElement;
  private callbacks: EditorLeftPanelCallbacks;
  private textures: TextureProvider | null;
  private mode: EditorLeftPanelMode = 'tileset';

  /* Tileset state */
  private selectedAssetId: string = BUILDER_ASSETS[0].id;
  private assetItems: HTMLElement[] = [];
  private colliderWidth = 32;
  private colliderHeight = 32;
  private widthValueEl?: HTMLSpanElement;
  private heightValueEl?: HTMLSpanElement;
  private activeLayerId = 'layer-1';
  private layerListContainer?: HTMLDivElement;
  private gridSize = 32;

  /* Game editor state */
  private searchQuery = '';
  private hierarchyContainer?: HTMLDivElement;

  constructor(
    callbacks: EditorLeftPanelCallbacks,
    textures: TextureProvider | null = null,
  ) {
    this.callbacks = callbacks;
    this.textures = textures;

    this.root = this.el('div', [
      'pointer-events-auto fixed left-0 top-0 bottom-0 w-[260px] z-[1001]',
      'bg-panel-bg/[0.96] border-r border-brd flex flex-col',
      'backdrop-blur-sm',
    ].join(' '));

    // Mode toggle header
    const modeBar = this.el('div', 'flex items-center border-b border-brd/60');
    const tileBtn = this.el('button', 'flex-1 h-9 text-[11px] font-mono tracking-wider transition-colors') as HTMLButtonElement;
    tileBtn.textContent = 'TILESET';
    const geBtn = this.el('button', 'flex-1 h-9 text-[11px] font-mono tracking-wider transition-colors') as HTMLButtonElement;
    geBtn.textContent = 'OBJECTS';

    tileBtn.addEventListener('click', () => this.setMode('tileset'));
    geBtn.addEventListener('click', () => this.setMode('gameEditor'));

    this.applyModeToggleStyle(tileBtn, this.mode === 'tileset');
    this.applyModeToggleStyle(geBtn, this.mode === 'gameEditor');

    modeBar.append(tileBtn, geBtn);
    this.root.appendChild(modeBar);

    this.contentContainer = this.el('div', 'flex-1 flex flex-col overflow-hidden') as HTMLDivElement;
    this.root.appendChild(this.contentContainer);

    this.rebuildContent();
  }

  /* ------------------------------------------------------------------ */
  /*  Public API                                                         */
  /* ------------------------------------------------------------------ */

  getElement(): HTMLDivElement {
    return this.root;
  }

  show(): void {
    this.root.style.display = '';
    document.body.appendChild(this.root);
  }

  hide(): void {
    this.root.style.display = 'none';
    if (this.root.parentElement) this.root.parentElement.removeChild(this.root);
  }

  destroy(): void {
    if (this.root.parentElement) this.root.parentElement.removeChild(this.root);
  }

  setMode(mode: EditorLeftPanelMode): void {
    if (this.mode === mode) return;
    this.mode = mode;

    // Update toggle button styles
    const buttons = this.root.querySelector('div')?.children;
    if (buttons) {
      this.applyModeToggleStyle(buttons[0] as HTMLElement, mode === 'tileset');
      this.applyModeToggleStyle(buttons[1] as HTMLElement, mode === 'gameEditor');
    }

    this.rebuildContent();
  }

  getMode(): EditorLeftPanelMode {
    return this.mode;
  }

  setActiveLayerId(id: string): void {
    this.activeLayerId = id;
    if (this.mode === 'tileset') this.rebuildLayerList();
  }

  getActiveLayerId(): string {
    return this.activeLayerId;
  }

  setSelectedAsset(asset: BuilderAssetDefinition): void {
    this.selectedAssetId = asset.id;
    this.colliderWidth = asset.defaultColliderWidth;
    this.colliderHeight = asset.defaultColliderHeight;
    this.updateAssetHighlight();
    if (this.widthValueEl) this.widthValueEl.textContent = String(this.colliderWidth);
    if (this.heightValueEl) this.heightValueEl.textContent = String(this.colliderHeight);
  }

  setColliderSize(w: number, h: number): void {
    this.colliderWidth = w;
    this.colliderHeight = h;
    if (this.widthValueEl) this.widthValueEl.textContent = String(w);
    if (this.heightValueEl) this.heightValueEl.textContent = String(h);
  }

  refreshHierarchy(): void {
    if (this.mode === 'gameEditor') this.buildHierarchyList();
  }

  refreshLayers(): void {
    if (this.mode === 'tileset') this.rebuildLayerList();
  }

  /* ------------------------------------------------------------------ */
  /*  DOM helper                                                         */
  /* ------------------------------------------------------------------ */

  private el<K extends keyof HTMLElementTagNameMap = 'div'>(
    tag: K, className: string,
  ): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  }

  private createCtrlBtn(label: string, onClick: () => void): HTMLButtonElement {
    const btn = this.el('button', [
      'w-6 h-6 flex items-center justify-center rounded',
      'bg-panel-button border border-brd text-txt-primary text-xs',
      'hover:bg-brd-bright hover:border-brd-bright transition-colors select-none',
    ].join(' ')) as HTMLButtonElement;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  /* ------------------------------------------------------------------ */
  /*  Mode toggle styling                                                */
  /* ------------------------------------------------------------------ */

  private applyModeToggleStyle(el: HTMLElement, active: boolean): void {
    const base = 'flex-1 h-9 text-[11px] font-mono tracking-wider transition-colors';
    el.className = active
      ? `${base} bg-accent/15 text-accent border-b-2 border-accent`
      : `${base} text-txt-muted hover:text-txt-primary`;
  }

  /* ------------------------------------------------------------------ */
  /*  Content building                                                   */
  /* ------------------------------------------------------------------ */

  private rebuildContent(): void {
    this.contentContainer.innerHTML = '';
    this.assetItems = [];

    if (this.mode === 'tileset') {
      this.buildTilesetContent();
    } else {
      this.buildGameEditorContent();
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Tileset mode                                                       */
  /* ------------------------------------------------------------------ */

  private buildTilesetContent(): void {
    // Info section
    const infoSection = this.el('div', 'px-4 py-3 border-b border-brd/60 space-y-1.5');

    const selectedRow = this.el('div', 'flex items-center gap-2');
    const selectedPrefix = this.el('span', 'text-[11px] font-sans text-txt-label');
    selectedPrefix.textContent = 'Selected';
    const selectedLabel = this.el('span', 'text-[11px] font-mono text-txt-primary') as HTMLSpanElement;
    const curAsset = BUILDER_ASSETS.find((a) => a.id === this.selectedAssetId);
    selectedLabel.textContent = curAsset?.label ?? '—';
    selectedRow.append(selectedPrefix, selectedLabel);

    const colliderRow = this.el('div', 'flex items-center gap-2');
    const colliderPrefix = this.el('span', 'text-[11px] font-sans text-txt-label');
    colliderPrefix.textContent = 'Collider';
    const colliderLabel = this.el('span', 'text-[11px] font-mono text-txt-primary') as HTMLSpanElement;
    colliderLabel.textContent = `${this.colliderWidth} x ${this.colliderHeight}`;
    colliderRow.append(colliderPrefix, colliderLabel);

    infoSection.append(selectedRow, colliderRow);
    this.contentContainer.appendChild(infoSection);

    // Collider controls
    const controlsSection = this.el('div', 'px-4 py-3 border-b border-brd/60 space-y-2');

    const widthRow = this.el('div', 'flex items-center gap-2');
    const widthLabel = this.el('span', 'text-[11px] font-sans text-txt-label w-12 shrink-0');
    widthLabel.textContent = 'Width';
    const wMinus = this.createCtrlBtn('\u2212', () => this.adjustCollider('width', -this.gridSize));
    this.widthValueEl = this.el('span', 'text-xs font-mono text-txt-primary w-10 text-center') as HTMLSpanElement;
    this.widthValueEl.textContent = String(this.colliderWidth);
    const wPlus = this.createCtrlBtn('+', () => this.adjustCollider('width', this.gridSize));
    widthRow.append(widthLabel, wMinus, this.widthValueEl, wPlus);

    const heightRow = this.el('div', 'flex items-center gap-2');
    const heightLabel = this.el('span', 'text-[11px] font-sans text-txt-label w-12 shrink-0');
    heightLabel.textContent = 'Height';
    const hMinus = this.createCtrlBtn('\u2212', () => this.adjustCollider('height', -this.gridSize));
    this.heightValueEl = this.el('span', 'text-xs font-mono text-txt-primary w-10 text-center') as HTMLSpanElement;
    this.heightValueEl.textContent = String(this.colliderHeight);
    const hPlus = this.createCtrlBtn('+', () => this.adjustCollider('height', this.gridSize));
    heightRow.append(heightLabel, hMinus, this.heightValueEl, hPlus);

    controlsSection.append(widthRow, heightRow);
    this.contentContainer.appendChild(controlsSection);

    // Asset grid (scrollable)
    const listContainer = this.el('div', 'flex-1 overflow-y-auto se-scroll py-2 px-3');
    this.buildAssetGrid(listContainer);
    this.contentContainer.appendChild(listContainer);

    // Layers section
    const layersSection = this.el('div', 'px-4 py-3 border-t border-brd/60');
    const layersHeader = this.el('div', 'flex items-center justify-between mb-2');
    const layersTitle = this.el('span', 'text-[10px] font-mono text-txt-muted tracking-wider');
    layersTitle.textContent = 'LAYERS';
    const addLayerBtn = this.createCtrlBtn('+', () => {
      this.callbacks.onAddLayer?.();
    });
    layersHeader.append(layersTitle, addLayerBtn);
    layersSection.appendChild(layersHeader);

    this.layerListContainer = this.el('div', 'space-y-1 max-h-[140px] overflow-y-auto se-scroll') as HTMLDivElement;
    layersSection.appendChild(this.layerListContainer);
    this.contentContainer.appendChild(layersSection);
    this.rebuildLayerList();
  }

  private adjustCollider(dim: 'width' | 'height', delta: number): void {
    if (dim === 'width') {
      this.colliderWidth = Math.max(this.gridSize, Math.min(128, this.colliderWidth + delta));
      if (this.widthValueEl) this.widthValueEl.textContent = String(this.colliderWidth);
    } else {
      this.colliderHeight = Math.max(this.gridSize, Math.min(128, this.colliderHeight + delta));
      if (this.heightValueEl) this.heightValueEl.textContent = String(this.colliderHeight);
    }
    this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
  }

  /* ------------------------------------------------------------------ */
  /*  Asset grid                                                         */
  /* ------------------------------------------------------------------ */

  private buildAssetGrid(container: HTMLElement): void {
    const groups = new Map<string, { label: string; assets: BuilderAssetDefinition[] }>();

    for (const asset of BUILDER_ASSETS) {
      const groupKey = asset.texture;
      if (!groups.has(groupKey)) {
        const groupLabel = asset.label.replace(/\s*\d+$/, '').toUpperCase() || asset.label.toUpperCase();
        groups.set(groupKey, { label: groupLabel, assets: [] });
      }
      groups.get(groupKey)!.assets.push(asset);
    }

    for (const [, group] of groups) {
      const section = this.el('div', 'mb-3');

      const header = this.el('span', 'text-[10px] font-mono text-txt-muted tracking-wider');
      header.textContent = group.label;
      section.appendChild(header);

      const grid = this.el('div', 'flex flex-wrap gap-1 mt-1');

      for (const asset of group.assets) {
        const item = this.el('div', [
          'w-9 h-9 flex items-center justify-center rounded cursor-pointer',
          'transition-all duration-150 select-none overflow-hidden',
          asset.id === this.selectedAssetId
            ? 'border-2 border-accent'
            : 'border border-brd hover:border-accent/60',
        ].join(' '));
        item.dataset.assetId = asset.id;
        item.title = asset.label;

        if (this.textures) {
          const thumb = this.createTileThumb(asset, 32);
          item.appendChild(thumb);
        } else {
          // Fallback text label if no texture provider
          const lbl = this.el('span', 'text-[9px] text-txt-muted');
          lbl.textContent = asset.label.slice(0, 4);
          item.appendChild(lbl);
        }

        item.addEventListener('click', () => {
          this.selectedAssetId = asset.id;
          this.colliderWidth = asset.defaultColliderWidth;
          this.colliderHeight = asset.defaultColliderHeight;
          if (this.widthValueEl) this.widthValueEl.textContent = String(this.colliderWidth);
          if (this.heightValueEl) this.heightValueEl.textContent = String(this.colliderHeight);
          this.updateAssetHighlight();
          this.callbacks.onAssetSelected?.(asset);
        });
        grid.appendChild(item);
        this.assetItems.push(item);
      }

      section.appendChild(grid);
      container.appendChild(section);
    }
  }

  private createTileThumb(asset: BuilderAssetDefinition, size: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.style.imageRendering = 'pixelated';

    if (!this.textures) return canvas;

    const frame = this.textures.getFrame(asset.texture, asset.frame ?? 0);
    const ctx = canvas.getContext('2d')!;
    const src = frame.source.image;

    const scale = Math.min(size / frame.cutWidth, size / frame.cutHeight);
    const dw = frame.cutWidth * scale;
    const dh = frame.cutHeight * scale;

    ctx.drawImage(
      src,
      frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight,
      (size - dw) / 2, (size - dh) / 2, dw, dh,
    );

    return canvas;
  }

  private updateAssetHighlight(): void {
    this.assetItems.forEach((item) => {
      const isActive = item.dataset.assetId === this.selectedAssetId;
      item.className = [
        'w-9 h-9 flex items-center justify-center rounded cursor-pointer',
        'transition-all duration-150 select-none overflow-hidden',
        isActive
          ? 'border-2 border-accent'
          : 'border border-brd hover:border-accent/60',
      ].join(' ');
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Layer list                                                         */
  /* ------------------------------------------------------------------ */

  private rebuildLayerList(): void {
    if (!this.layerListContainer) return;
    this.layerListContainer.innerHTML = '';
    const layers = getLayers().sort((a, b) => b.order - a.order);

    for (const layer of layers) {
      const row = this.el('div', [
        'flex items-center gap-1.5 px-2 py-1 rounded cursor-pointer transition-colors text-[11px]',
        layer.id === this.activeLayerId
          ? 'bg-accent/15 border border-accent/50'
          : 'border border-transparent hover:bg-panel-surface',
      ].join(' '));

      row.addEventListener('click', () => {
        this.activeLayerId = layer.id;
        this.rebuildLayerList();
        this.callbacks.onLayerChanged?.(layer.id);
      });

      // Visibility toggle
      const eyeBtn = this.el('button', 'w-5 h-5 flex items-center justify-center text-[10px] rounded hover:bg-brd-bright transition-colors shrink-0') as HTMLButtonElement;
      eyeBtn.textContent = layer.visible ? '👁' : '—';
      eyeBtn.title = layer.visible ? 'Hide layer' : 'Show layer';
      eyeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onToggleLayerVisibility?.(layer.id);
        this.rebuildLayerList();
      });

      // Name label
      const nameEl = this.el('span', 'flex-1 font-mono text-txt-primary truncate');
      nameEl.textContent = layer.name;
      nameEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.renameLayer(layer.id, nameEl);
      });

      // Collision toggle
      const collBtn = this.el('button', [
        'w-5 h-5 flex items-center justify-center text-[10px] rounded transition-colors shrink-0',
        layer.collisionEnabled ? 'text-success' : 'text-txt-muted',
      ].join(' ')) as HTMLButtonElement;
      collBtn.textContent = 'C';
      collBtn.title = layer.collisionEnabled ? 'Collision ON' : 'Collision OFF';
      collBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        updateLayer(layer.id, { collisionEnabled: !layer.collisionEnabled });
        this.rebuildLayerList();
      });

      // Delete button (only if more than 1 layer)
      if (layers.length > 1) {
        const delBtn = this.el('button', 'w-5 h-5 flex items-center justify-center text-[10px] text-txt-muted hover:text-accent rounded hover:bg-danger/40 transition-colors shrink-0') as HTMLButtonElement;
        delBtn.textContent = '✕';
        delBtn.title = 'Delete layer';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onRemoveLayer?.(layer.id);
        });
        row.append(eyeBtn, nameEl, collBtn, delBtn);
      } else {
        row.append(eyeBtn, nameEl, collBtn);
      }

      this.layerListContainer.appendChild(row);
    }
  }

  private renameLayer(layerId: string, nameEl: HTMLElement): void {
    const layer = getLayerById(layerId);
    if (!layer) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = layer.name;
    input.className = 'bg-panel-surface border border-brd text-txt-primary text-[11px] font-mono px-1 py-0 rounded w-full outline-none focus:border-accent';

    const commit = () => {
      const newName = input.value.trim() || layer.name;
      updateLayer(layerId, { name: newName });
      this.rebuildLayerList();
    };

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') this.rebuildLayerList();
    });

    nameEl.textContent = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();
  }

  /* ------------------------------------------------------------------ */
  /*  Game Editor mode                                                   */
  /* ------------------------------------------------------------------ */

  private buildGameEditorContent(): void {
    // Search bar
    const searchSection = this.el('div', 'px-4 py-3 border-b border-brd/60');
    const searchInput = this.el('input', [
      'w-full h-8 px-3 rounded text-[12px] font-mono',
      'bg-panel-surface border border-brd text-txt-primary',
      'outline-none focus:border-accent placeholder:text-txt-muted',
    ].join(' ')) as HTMLInputElement;
    searchInput.type = 'text';
    searchInput.placeholder = 'Search objects...';
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value.toLowerCase();
      this.buildHierarchyList();
    });
    searchInput.addEventListener('keydown', (e) => e.stopPropagation());
    searchSection.appendChild(searchInput);
    this.contentContainer.appendChild(searchSection);

    // Prefab palette
    const prefabSection = this.el('div', 'px-4 py-3 border-b border-brd/60');
    const prefabTitle = this.el('span', 'text-[10px] font-mono text-txt-muted tracking-wider');
    prefabTitle.textContent = 'PREFABS';
    prefabSection.appendChild(prefabTitle);

    const prefabList = this.el('div', 'flex flex-wrap gap-1.5 mt-2');
    const prefabs = getAllPrefabs();
    for (const prefab of prefabs) {
      const btn = this.el('button', [
        'flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-mono',
        'bg-panel-surface border border-brd text-txt-primary',
        'hover:bg-brd-bright hover:border-accent/60 transition-colors cursor-pointer',
      ].join(' ')) as HTMLButtonElement;
      const icon = this.el('span', 'text-sm');
      icon.textContent = prefab.icon;
      const label = this.el('span', '');
      label.textContent = prefab.label;
      btn.append(icon, label);
      btn.addEventListener('click', () => this.callbacks.onPrefabSelected?.(prefab.id));
      prefabList.appendChild(btn);
    }
    prefabSection.appendChild(prefabList);
    this.contentContainer.appendChild(prefabSection);

    // Hierarchy list
    const hierarchySection = this.el('div', 'flex-1 flex flex-col overflow-hidden px-4 py-3');
    const hierarchyTitle = this.el('span', 'text-[10px] font-mono text-txt-muted tracking-wider');
    hierarchyTitle.textContent = 'HIERARCHY';
    hierarchySection.appendChild(hierarchyTitle);

    this.hierarchyContainer = this.el('div', 'flex-1 overflow-y-auto se-scroll mt-2 space-y-0.5') as HTMLDivElement;
    hierarchySection.appendChild(this.hierarchyContainer);
    this.contentContainer.appendChild(hierarchySection);

    this.buildHierarchyList();
  }

  private buildHierarchyList(): void {
    if (!this.hierarchyContainer) return;
    this.hierarchyContainer.innerHTML = '';

    const instances = getInstances();
    const filtered = instances.filter((inst) => {
      if (!this.searchQuery) return true;
      return inst.name.toLowerCase().includes(this.searchQuery) ||
        inst.prefabId.toLowerCase().includes(this.searchQuery);
    });

    if (filtered.length === 0) {
      const empty = this.el('div', 'text-[11px] text-txt-muted py-2');
      empty.textContent = this.searchQuery ? 'No matches' : 'No objects placed';
      this.hierarchyContainer.appendChild(empty);
      return;
    }

    for (const inst of filtered) {
      const row = this.el('div', [
        'flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors',
        'border border-transparent hover:bg-panel-surface',
      ].join(' '));

      // Type tag
      const tag = this.el('span', [
        'text-[9px] font-mono px-1.5 py-0.5 rounded',
        'bg-accent/10 text-accent border border-accent/30',
      ].join(' '));
      tag.textContent = inst.prefabId.toUpperCase();

      const name = this.el('span', 'flex-1 text-[11px] font-mono text-txt-primary truncate');
      name.textContent = inst.name;

      row.append(tag, name);
      row.addEventListener('click', () => this.callbacks.onInstanceSelected?.(inst.instanceId));
      this.hierarchyContainer.appendChild(row);
    }
  }
}
