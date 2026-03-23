import Phaser from 'phaser';
import { BUILDER_ASSETS, BuilderAssetDefinition, getBuilderAssetById } from '../level/builderAssets';
import { LevelBuilder } from '../level/LevelBuilder';
import {
  createLayer,
  createLevelTile,
  deleteLayer,
  deleteLevelTile,
  getLayerById,
  getLayers,
  getLevelTiles,
  PlacedTileData,
  restoreLayer,
  restoreLevelTile,
  updateLayer,
  updateLevelTile,
} from '../level/levelState';

interface PlacedAsset {
  tileId: string;
  asset: BuilderAssetDefinition;
  sprite: Phaser.GameObjects.Image;
  collider: Phaser.GameObjects.Rectangle;
}

interface UndoAction {
  undo: () => void;
  redo: () => void;
}

export class LevelBuilderScene extends Phaser.Scene {
  private readonly gridSize = 32;

  private level!: LevelBuilder;
  private selectedAsset: BuilderAssetDefinition = BUILDER_ASSETS[0];
  private colliderWidth = BUILDER_ASSETS[0].defaultColliderWidth;
  private colliderHeight = BUILDER_ASSETS[0].defaultColliderHeight;

  // DOM references
  private uiRoot!: HTMLDivElement;
  private assetItems: HTMLDivElement[] = [];
  private selectedLabel!: HTMLSpanElement;
  private colliderLabel!: HTMLSpanElement;
  private widthValueEl!: HTMLSpanElement;
  private heightValueEl!: HTMLSpanElement;

  // Canvas objects
  private placementPreview?: Phaser.GameObjects.Image;
  private placementPreviewCollider?: Phaser.GameObjects.Rectangle;
  private selectedPlacedAsset?: PlacedAsset;
  private cameraKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  private placedAssets: PlacedAsset[] = [];
  private lastDragPlaceKey?: string;
  private activeTool: 'paint' | 'eraser' | 'move' = 'paint';
  private isPainting = false;
  private paintBatchTileIds: string[] = [];
  private paintBatchReplacedSnapshots: PlacedTileData[] = [];
  private eraseBatchSnapshots: PlacedTileData[] = [];
  private toolBtns!: Record<string, HTMLButtonElement>;

  // Layers
  private activeLayerId = 'layer-1';
  private layerListContainer!: HTMLDivElement;

  // Undo / redo
  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private dragStartPos?: { x: number; y: number };
  private keydownHandler?: (e: KeyboardEvent) => void;

  private playerX?: number;
  private playerY?: number;
  private playerFlipX?: boolean;
  private playerAnim?: string;

  constructor() {
    super({ key: 'LevelBuilder' });
  }

  init(data: {
    playerX?: number;
    playerY?: number;
    playerFlipX?: boolean;
    playerAnim?: string;
  }): void {
    this.playerX = data.playerX;
    this.playerY = data.playerY;
    this.playerFlipX = data.playerFlipX;
    this.playerAnim = data.playerAnim;
  }

  create(): void {
    this.level = new LevelBuilder(this);
    this.level.build();

    this.cameras.main.setBounds(0, 0, this.level.WORLD_WIDTH, this.level.WORLD_HEIGHT);
    this.cameras.main.setZoom(1);

    if (this.playerX !== undefined && this.playerY !== undefined) {
      const playerSprite = this.add.sprite(this.playerX, this.playerY, 'samurai-idle')
        .setScale(2)
        .setDepth(100)
        .setAlpha(0.7);

      if (this.playerFlipX !== undefined) {
        playerSprite.setFlipX(this.playerFlipX);
      }

      if (this.playerAnim) {
        playerSprite.play(this.playerAnim);
      } else {
        playerSprite.play('player-idle');
      }
    }

    this.input.topOnly = true;

    this.buildUI();
    this.createPlacementPreview();
    this.loadPlacedTiles();
    this.registerInput();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.uiRoot.remove();
      this.assetItems = [];
      this.game.canvas.style.cursor = 'default';
      if (this.keydownHandler) {
        document.removeEventListener('keydown', this.keydownHandler);
      }
    });
  }

  update(_time: number, delta: number): void {
    if (!this.cameraKeys) return;

    const cam = this.cameras.main;
    const speed = (delta / 1000) * 520;

    if (this.cameraKeys.left.isDown) {
      cam.scrollX = Math.max(0, cam.scrollX - speed);
    }
    if (this.cameraKeys.right.isDown) {
      cam.scrollX = Math.min(this.level.WORLD_WIDTH - cam.width, cam.scrollX + speed);
    }
    if (this.cameraKeys.up.isDown) {
      cam.scrollY = Math.max(0, cam.scrollY - speed);
    }
    if (this.cameraKeys.down.isDown) {
      cam.scrollY = Math.min(this.level.WORLD_HEIGHT - cam.height, cam.scrollY + speed);
    }

    // Update placement preview position
    if (this.placementPreview && this.placementPreviewCollider) {
      const pointer = this.input.activePointer;
      const point = this.getSnappedPoint(pointer);
      this.placementPreview.setPosition(point.x, point.y);
      this.placementPreviewCollider.setPosition(point.x, point.y);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  HTML UI                                                            */
  /* ------------------------------------------------------------------ */

  private buildUI(): void {
    this.uiRoot = this.el('div', 'fixed inset-0 z-[1000] pointer-events-none font-sans');

    const sidebar = this.el('div', [
      'pointer-events-auto absolute left-0 top-0 bottom-0 w-[260px]',
      'bg-panel-bg/[0.96] border-r border-brd flex flex-col',
      'backdrop-blur-sm',
    ].join(' '));

    // Header
    const header = this.el('div', 'px-4 pt-4 pb-3 border-b border-brd/60');
    const titleRow = this.el('div', 'flex items-center justify-between');
    const title = this.el('span', 'font-mono font-semibold text-sm tracking-widest text-accent');
    title.textContent = 'LEVEL BUILDER';
    const badge = this.el('span', 'font-mono text-[10px] text-txt-muted bg-panel-surface px-2 py-0.5 rounded');
    badge.textContent = `${BUILDER_ASSETS.length} tiles`;
    titleRow.append(title, badge);
    header.appendChild(titleRow);
    sidebar.appendChild(header);

    // Info section
    const infoSection = this.el('div', 'px-4 py-3 border-b border-brd/60 space-y-1.5');

    const selectedRow = this.el('div', 'flex items-center gap-2');
    const selectedPrefix = this.el('span', 'text-[11px] font-sans text-txt-label');
    selectedPrefix.textContent = 'Selected';
    this.selectedLabel = this.el('span', 'text-[11px] font-mono text-txt-primary') as HTMLSpanElement;
    this.selectedLabel.textContent = this.selectedAsset.label;
    selectedRow.append(selectedPrefix, this.selectedLabel);

    const colliderRow = this.el('div', 'flex items-center gap-2');
    const colliderPrefix = this.el('span', 'text-[11px] font-sans text-txt-label');
    colliderPrefix.textContent = 'Collider';
    this.colliderLabel = this.el('span', 'text-[11px] font-mono text-txt-primary') as HTMLSpanElement;
    this.colliderLabel.textContent = `${this.colliderWidth} x ${this.colliderHeight}`;
    colliderRow.append(colliderPrefix, this.colliderLabel);

    infoSection.append(selectedRow, colliderRow);
    sidebar.appendChild(infoSection);

    // Collider controls
    const controlsSection = this.el('div', 'px-4 py-3 border-b border-brd/60 space-y-2');

    const widthRow = this.el('div', 'flex items-center gap-2');
    const widthLabel = this.el('span', 'text-[11px] font-sans text-txt-label w-12 shrink-0');
    widthLabel.textContent = 'Width';
    const wMinus = this.createCtrlBtn('\u2212', () => this.adjustColliderWidth(-this.gridSize));
    this.widthValueEl = this.el('span', 'text-xs font-mono text-txt-primary w-10 text-center') as HTMLSpanElement;
    this.widthValueEl.textContent = String(this.colliderWidth);
    const wPlus = this.createCtrlBtn('+', () => this.adjustColliderWidth(this.gridSize));
    widthRow.append(widthLabel, wMinus, this.widthValueEl, wPlus);

    const heightRow = this.el('div', 'flex items-center gap-2');
    const heightLabel = this.el('span', 'text-[11px] font-sans text-txt-label w-12 shrink-0');
    heightLabel.textContent = 'Height';
    const hMinus = this.createCtrlBtn('\u2212', () => this.adjustColliderHeight(-this.gridSize));
    this.heightValueEl = this.el('span', 'text-xs font-mono text-txt-primary w-10 text-center') as HTMLSpanElement;
    this.heightValueEl.textContent = String(this.colliderHeight);
    const hPlus = this.createCtrlBtn('+', () => this.adjustColliderHeight(this.gridSize));
    heightRow.append(heightLabel, hMinus, this.heightValueEl, hPlus);

    controlsSection.append(widthRow, heightRow);
    sidebar.appendChild(controlsSection);

    // Asset grid (scrollable)
    const listContainer = this.el('div', 'flex-1 overflow-y-auto se-scroll py-2 px-3');
    this.buildAssetGrid(listContainer);
    sidebar.appendChild(listContainer);

    // Layers section
    const layersSection = this.el('div', 'px-4 py-3 border-t border-brd/60');
    const layersHeader = this.el('div', 'flex items-center justify-between mb-2');
    const layersTitle = this.el('span', 'text-[10px] font-mono text-txt-muted tracking-wider');
    layersTitle.textContent = 'LAYERS';
    const addLayerBtn = this.createCtrlBtn('+', () => this.addLayer());
    layersHeader.append(layersTitle, addLayerBtn);
    layersSection.appendChild(layersHeader);

    this.layerListContainer = this.el('div', 'space-y-1 max-h-[140px] overflow-y-auto se-scroll') as HTMLDivElement;
    layersSection.appendChild(this.layerListContainer);
    sidebar.appendChild(layersSection);
    this.rebuildLayerList();

    // Undo / Redo row
    const undoRedoSection = this.el('div', 'px-4 py-2 border-t border-brd/60 flex gap-2');

    this.undoBtn = this.el('button', [
      'flex-1 h-8 rounded font-sans text-xs font-medium',
      'bg-panel-button border border-brd text-txt-muted',
      'hover:bg-brd-bright hover:border-brd-bright transition-colors',
      'disabled:opacity-30 disabled:pointer-events-none',
    ].join(' ')) as HTMLButtonElement;
    this.undoBtn.textContent = 'UNDO';
    this.undoBtn.disabled = true;
    this.undoBtn.addEventListener('click', () => this.undo());

    this.redoBtn = this.el('button', [
      'flex-1 h-8 rounded font-sans text-xs font-medium',
      'bg-panel-button border border-brd text-txt-muted',
      'hover:bg-brd-bright hover:border-brd-bright transition-colors',
      'disabled:opacity-30 disabled:pointer-events-none',
    ].join(' ')) as HTMLButtonElement;
    this.redoBtn.textContent = 'REDO';
    this.redoBtn.disabled = true;
    this.redoBtn.addEventListener('click', () => this.redo());

    undoRedoSection.append(this.undoBtn, this.redoBtn);
    sidebar.appendChild(undoRedoSection);

    // Action buttons
    const actionsSection = this.el('div', 'px-4 py-2 border-t border-brd/60 flex gap-2');

    const exitBtn = this.el('button', [
      'flex-1 h-8 rounded font-sans text-xs font-medium',
      'bg-success-dark border border-success/40 text-success',
      'hover:bg-success/20 hover:border-success/60 transition-colors',
    ].join(' ')) as HTMLButtonElement;
    exitBtn.textContent = 'PLAY';
    exitBtn.addEventListener('click', () => this.exitToGame());

    actionsSection.append(exitBtn);
    sidebar.appendChild(actionsSection);

    // Help text
    const helpSection = this.el('div', 'px-4 py-2 border-t border-brd/40');
    const helpText = this.el('p', 'text-[10px] text-txt-muted leading-relaxed');
    helpText.textContent = 'WASD pan. DEL delete. B paint, E eraser, M move. Ctrl+Z undo, Ctrl+Shift+Z redo. ESC play.';
    helpSection.appendChild(helpText);
    sidebar.appendChild(helpSection);

    this.uiRoot.appendChild(sidebar);

    // Bottom toolbar — centered horizontally, offset to account for sidebar
    const toolbar = this.el('div', [
      'pointer-events-auto absolute top-4',
      'flex items-center gap-1 px-2 py-1.5 rounded-lg',
      'bg-panel-bg/[0.96] border border-brd backdrop-blur-sm',
    ].join(' '));
    toolbar.style.left = 'calc(260px + (100% - 260px) / 2)';
    toolbar.style.transform = 'translateX(-50%)';

    // SVG icons for each tool
    const paintSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.37 2.63 14 7l-1.59-1.59a2 2 0 0 0-2.82 0L8 7l9 9 1.59-1.59a2 2 0 0 0 0-2.82L17 10l4.37-4.37a2.12 2.12 0 1 0-3-3Z"/><path d="M9 8c-2 3-4 3.5-7 4l8 10c2-1 6-5 6-7"/><path d="M14.5 17.5 4.5 15"/></svg>';
    const eraserSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>';
    const moveSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>';

    const tools: { name: 'paint' | 'eraser' | 'move'; icon: string; title: string }[] = [
      { name: 'paint', icon: paintSvg, title: 'Paint (B)' },
      { name: 'eraser', icon: eraserSvg, title: 'Eraser (E)' },
      { name: 'move', icon: moveSvg, title: 'Move (M)' },
    ];

    this.toolBtns = {};
    for (const tool of tools) {
      const btn = this.el('button', [
        'w-9 h-9 flex items-center justify-center rounded transition-colors',
        tool.name === this.activeTool
          ? 'bg-accent/20 border border-accent text-accent'
          : 'bg-panel-button border border-brd text-txt-muted hover:bg-brd-bright hover:border-brd-bright',
      ].join(' ')) as HTMLButtonElement;
      btn.innerHTML = tool.icon;
      btn.title = tool.title;
      btn.addEventListener('click', () => this.setTool(tool.name));
      toolbar.appendChild(btn);
      this.toolBtns[tool.name] = btn;
    }

    this.uiRoot.appendChild(toolbar);
    document.body.appendChild(this.uiRoot);
  }

  private el<K extends keyof HTMLElementTagNameMap = 'div'>(
    tag: K, className: string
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

  private buildAssetGrid(container: HTMLElement): void {
    // Group assets by texture
    const groups = new Map<string, { label: string; assets: BuilderAssetDefinition[] }>();

    for (const asset of BUILDER_ASSETS) {
      const groupKey = asset.texture;
      if (!groups.has(groupKey)) {
        // Derive group label from asset label (strip trailing number)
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
          asset.id === this.selectedAsset.id
            ? 'border-2 border-accent'
            : 'border border-brd hover:border-accent/60',
        ].join(' '));
        item.dataset.assetId = asset.id;
        item.title = asset.label;

        const thumb = this.createTileThumb(asset, 32);
        item.appendChild(thumb);

        item.addEventListener('click', () => this.selectAsset(asset));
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

    const frame = this.textures.getFrame(asset.texture, asset.frame ?? 0);
    const ctx = canvas.getContext('2d')!;
    const src = frame.source.image as HTMLImageElement;

    const scale = Math.min(size / frame.cutWidth, size / frame.cutHeight);
    const dw = frame.cutWidth * scale;
    const dh = frame.cutHeight * scale;

    ctx.drawImage(
      src,
      frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight,
      (size - dw) / 2, (size - dh) / 2, dw, dh
    );

    return canvas;
  }

  private updateAssetListHighlight(): void {
    this.assetItems.forEach((item) => {
      const isActive = item.dataset.assetId === this.selectedAsset.id;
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
  /*  Placement preview                                                  */
  /* ------------------------------------------------------------------ */

  private createPlacementPreview(): void {
    this.placementPreview = this.add.image(0, 0, this.selectedAsset.texture, this.selectedAsset.frame)
      .setScale(this.selectedAsset.scale)
      .setAlpha(0.45)
      .setDepth(900);

    this.placementPreviewCollider = this.add.rectangle(0, 0, this.colliderWidth, this.colliderHeight)
      .setStrokeStyle(2, 0x68d391, 0.7)
      .setFillStyle(0x68d391, 0.1)
      .setDepth(901);
  }

  private refreshPlacementPreview(): void {
    if (!this.placementPreview || !this.placementPreviewCollider) return;

    this.placementPreview.setTexture(this.selectedAsset.texture, this.selectedAsset.frame);
    this.placementPreview.setScale(this.selectedAsset.scale);
    this.placementPreviewCollider.setDisplaySize(this.colliderWidth, this.colliderHeight);
  }

  /* ------------------------------------------------------------------ */
  /*  Input                                                              */
  /* ------------------------------------------------------------------ */

  private registerInput(): void {
    this.cameraKeys = this.input.keyboard?.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
    }) as Record<string, Phaser.Input.Keyboard.Key>;

    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', () => {
      this.exitToGame();
    });

    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.DELETE).on('down', () => {
      this.deleteSelectedTile();
    });

    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.B).on('down', () => {
      this.setTool('paint');
    });
    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.E).on('down', () => {
      this.setTool('eraser');
    });
    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.M).on('down', () => {
      this.setTool('move');
    });

    // Undo / Redo shortcuts (Ctrl+Z / Ctrl+Shift+Z, Cmd+Z / Cmd+Shift+Z)
    this.keydownHandler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          this.redo();
        } else {
          this.undo();
        }
      }
    };
    document.addEventListener('keydown', this.keydownHandler);

    // Trackpad / mouse wheel to scroll the camera (both axes)
    this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _over: Phaser.GameObjects.GameObject[], dx: number, dy: number) => {
      const cam = this.cameras.main;
      cam.scrollX = Phaser.Math.Clamp(cam.scrollX + dx, 0, this.level.WORLD_WIDTH - cam.width);
      cam.scrollY = Phaser.Math.Clamp(cam.scrollY + dy, 0, this.level.WORLD_HEIGHT - cam.height);
    });

    // Click on canvas to place or erase a tile
    this.input.on(
      'pointerdown',
      (pointer: Phaser.Input.Pointer, currentlyOver: Phaser.GameObjects.GameObject[]) => {
        if (this.activeTool === 'move') return;
        // Ignore clicks that landed on the HTML UI overlay
        const domTarget = pointer.event?.target as HTMLElement | undefined;
        if (domTarget && this.uiRoot.contains(domTarget)) return;
        // In eraser mode, ignore interactive objects so we erase tiles under cursor
        if (this.activeTool !== 'eraser' && currentlyOver.length > 0) return;
        this.isPainting = true;
        const point = this.getSnappedPoint(pointer);
        this.lastDragPlaceKey = `${point.x},${point.y}`;
        if (this.activeTool === 'eraser') {
          this.eraseBatchSnapshots = [];
          this.eraseAtPosition(point.x, point.y);
        } else {
          this.paintBatchTileIds = [];
          this.paintBatchReplacedSnapshots = [];
          this.placeAsset(this.selectedAsset, point.x, point.y);
        }
      }
    );

    // Drag while holding mouse to continuously place or erase tiles
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.activeTool === 'move') return;
      if (!pointer.isDown || !this.isPainting) return;
      const point = this.getSnappedPoint(pointer);
      const key = `${point.x},${point.y}`;
      if (key === this.lastDragPlaceKey) return;
      this.lastDragPlaceKey = key;
      if (this.activeTool === 'eraser') {
        this.eraseAtPosition(point.x, point.y);
      } else {
        this.placeAsset(this.selectedAsset, point.x, point.y);
      }
    });

    this.input.on('pointerup', () => {
      // Flush eraser batch as a single undo action
      if (this.isPainting && this.activeTool === 'eraser' && this.eraseBatchSnapshots.length > 0) {
        const snapshots = [...this.eraseBatchSnapshots];
        this.pushAction({
          undo: () => {
            for (const snap of snapshots) {
              restoreLevelTile(snap);
              this.placeAsset(getBuilderAssetById(snap.assetId), snap.x, snap.y, snap, false);
            }
          },
          redo: () => {
            for (const snap of snapshots) {
              const found = this.placedAssets.find((a) => a.tileId === snap.id);
              if (found) this.deletePlacedAsset(found, false);
            }
          },
        });
        this.eraseBatchSnapshots = [];
      }
      // Flush paint batch as a single undo action
      if (this.isPainting && this.paintBatchTileIds.length > 0) {
        const batchIds = [...this.paintBatchTileIds];
        const replacedSnaps = [...this.paintBatchReplacedSnapshots];
        const snapshots = batchIds.map((id) => {
          const pa = this.placedAssets.find((a) => a.tileId === id)!;
          return this.snapshotPlacedAsset(pa);
        });
        this.pushAction({
          undo: () => {
            for (const snap of snapshots) {
              const found = this.placedAssets.find((a) => a.tileId === snap.id);
              if (found) this.deletePlacedAsset(found, false);
            }
            for (const replaced of replacedSnaps) {
              restoreLevelTile(replaced);
              this.placeAsset(getBuilderAssetById(replaced.assetId), replaced.x, replaced.y, replaced, false);
            }
          },
          redo: () => {
            for (const replaced of replacedSnaps) {
              const orig = this.placedAssets.find((a) => a.tileId === replaced.id);
              if (orig) this.deletePlacedAsset(orig, false);
            }
            for (const snap of snapshots) {
              restoreLevelTile(snap);
              this.placeAsset(getBuilderAssetById(snap.assetId), snap.x, snap.y, snap, false);
            }
          },
        });
      }
      this.paintBatchTileIds = [];
      this.paintBatchReplacedSnapshots = [];
      this.lastDragPlaceKey = undefined;
      this.isPainting = false;
    });

    // Drag placed tiles to reposition — track start position
    this.input.on('dragstart', (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
      const placedAsset = gameObject.getData('placedAsset') as PlacedAsset | undefined;
      if (placedAsset) {
        this.dragStartPos = { x: placedAsset.sprite.x, y: placedAsset.sprite.y };
      }
    });

    this.input.on('drag', (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
      const placedAsset = gameObject.getData('placedAsset') as PlacedAsset | undefined;
      if (!placedAsset) return;

      const point = this.getSnappedPoint(_pointer);
      placedAsset.sprite.setPosition(point.x, point.y);
      placedAsset.collider.setPosition(point.x, point.y);
      this.updateStaticBody(
        placedAsset.sprite,
        placedAsset.collider.displayWidth,
        placedAsset.collider.displayHeight
      );
      updateLevelTile(placedAsset.tileId, { x: point.x, y: point.y });
    });

    this.input.on('dragend', (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
      const placedAsset = gameObject.getData('placedAsset') as PlacedAsset | undefined;
      if (!placedAsset || !this.dragStartPos) return;

      const from = this.dragStartPos;
      const to = { x: placedAsset.sprite.x, y: placedAsset.sprite.y };
      this.dragStartPos = undefined;

      if (from.x === to.x && from.y === to.y) return;

      const tileId = placedAsset.tileId;
      this.pushAction({
        undo: () => {
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (!found) return;
          found.sprite.setPosition(from.x, from.y);
          found.collider.setPosition(from.x, from.y);
          this.updateStaticBody(found.sprite, found.collider.displayWidth, found.collider.displayHeight);
          updateLevelTile(tileId, { x: from.x, y: from.y });
        },
        redo: () => {
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (!found) return;
          found.sprite.setPosition(to.x, to.y);
          found.collider.setPosition(to.x, to.y);
          this.updateStaticBody(found.sprite, found.collider.displayWidth, found.collider.displayHeight);
          updateLevelTile(tileId, { x: to.x, y: to.y });
        },
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Tile management                                                    */
  /* ------------------------------------------------------------------ */

  private snapshotPlacedAsset(pa: PlacedAsset): PlacedTileData {
    const tile = getLevelTiles().find((t) => t.id === pa.tileId);
    return {
      id: pa.tileId,
      assetId: pa.asset.id,
      x: pa.sprite.x,
      y: pa.sprite.y,
      colliderWidth: pa.collider.displayWidth,
      colliderHeight: pa.collider.displayHeight,
      layerId: tile?.layerId ?? this.activeLayerId,
      collisionEnabled: tile?.collisionEnabled ?? true,
    };
  }

  private findTileAtPosition(x: number, y: number, layerId?: string): PlacedAsset | undefined {
    const filterLayer = layerId ?? this.activeLayerId;
    return this.placedAssets.find((pa) => {
      if (pa.sprite.x !== x || pa.sprite.y !== y) return false;
      const tile = getLevelTiles().find((t) => t.id === pa.tileId);
      return tile?.layerId === filterLayer;
    });
  }

  private loadPlacedTiles(): void {
    getLevelTiles().forEach((tile) => {
      this.placeAsset(getBuilderAssetById(tile.assetId), tile.x, tile.y, tile, false);
    });
  }

  private placeAsset(
    asset: BuilderAssetDefinition,
    x: number,
    y: number,
    existingTile?: PlacedTileData,
    recordAction = true
  ): void {
    // Replace existing tile at this position (skip when loading existing tiles)
    let replacedSnapshot: PlacedTileData | null = null;
    if (!existingTile) {
      const occupant = this.findTileAtPosition(x, y);
      if (occupant) {
        replacedSnapshot = this.snapshotPlacedAsset(occupant);
        this.deletePlacedAsset(occupant, false);
      }
    }

    const tileData = existingTile ?? createLevelTile({
      assetId: asset.id,
      x,
      y,
      colliderWidth: this.colliderWidth,
      colliderHeight: this.colliderHeight,
      layerId: this.activeLayerId,
      collisionEnabled: true,
    });

    const layerDepth = this.getLayerBaseDepth(tileData.layerId);
    const sprite = this.add.image(x, y, asset.texture, asset.frame)
      .setScale(asset.scale)
      .setDepth(layerDepth)
      .setInteractive({ useHandCursor: true });

    this.physics.add.existing(sprite, true);

    const collider = this.add.rectangle(x, y, tileData.colliderWidth, tileData.colliderHeight)
      .setStrokeStyle(2, 0x63b3ed, 0.9)
      .setFillStyle(0x63b3ed, 0.14)
      .setDepth(layerDepth + 1);

    const placedAsset: PlacedAsset = {
      tileId: tileData.id,
      asset,
      sprite,
      collider,
    };

    sprite.setData('placedAsset', placedAsset);
    this.input.setDraggable(sprite, this.activeTool === 'move');

    sprite.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.activeTool === 'eraser') {
        // Start erase batch and erase this tile
        this.isPainting = true;
        this.eraseBatchSnapshots = [];
        const point = this.getSnappedPoint(pointer);
        this.lastDragPlaceKey = `${point.x},${point.y}`;
        this.eraseAtPosition(point.x, point.y);
        return;
      }
      if (this.activeTool === 'move') {
        this.selectedPlacedAsset = placedAsset;
        this.syncColliderControlsFromPlacedAsset(placedAsset);
        this.refreshPlacedHighlights();
        return;
      }
      // Paint tool — select tile to sync collider info
      this.selectedPlacedAsset = placedAsset;
      this.syncColliderControlsFromPlacedAsset(placedAsset);
      this.refreshPlacedHighlights();
    });

    // Respect layer visibility
    const tileLayer = getLayerById(tileData.layerId);
    if (tileLayer && !tileLayer.visible) {
      sprite.setVisible(false);
      collider.setVisible(false);
    }

    this.updateStaticBody(sprite, collider.displayWidth, collider.displayHeight);
    this.placedAssets.push(placedAsset);
    this.selectedPlacedAsset = placedAsset;
    this.refreshPlacedHighlights();

    if (recordAction && !this.isPainting) {
      // Single-click place: push immediately
      const tileId = tileData.id;
      const replaced = replacedSnapshot;
      this.pushAction({
        undo: () => {
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.deletePlacedAsset(found, false);
          if (replaced) {
            restoreLevelTile(replaced);
            this.placeAsset(getBuilderAssetById(replaced.assetId), replaced.x, replaced.y, replaced, false);
          }
        },
        redo: () => {
          if (replaced) {
            const orig = this.placedAssets.find((a) => a.tileId === replaced.id);
            if (orig) this.deletePlacedAsset(orig, false);
          }
          restoreLevelTile(tileData);
          this.placeAsset(asset, tileData.x, tileData.y, tileData, false);
        },
      });
    } else if (recordAction && this.isPainting) {
      // Painting: collect tile IDs, batch action pushed on pointerup
      this.paintBatchTileIds.push(tileData.id);
      if (replacedSnapshot) {
        this.paintBatchReplacedSnapshots.push(replacedSnapshot);
      }
    }
  }

  private updateStaticBody(
    sprite: Phaser.GameObjects.Image,
    colliderWidth: number,
    colliderHeight: number
  ): void {
    const body = sprite.body as Phaser.Physics.Arcade.StaticBody;
    body.setSize(colliderWidth, colliderHeight);
    body.position.x = sprite.x - colliderWidth / 2;
    body.position.y = sprite.y - colliderHeight / 2;
  }

  /* ------------------------------------------------------------------ */
  /*  Selection & controls                                               */
  /* ------------------------------------------------------------------ */

  private selectAsset(asset: BuilderAssetDefinition): void {
    this.selectedAsset = asset;
    this.colliderWidth = asset.defaultColliderWidth;
    this.colliderHeight = asset.defaultColliderHeight;
    this.selectedPlacedAsset = undefined;
    this.updateAssetListHighlight();
    this.refreshPlacedHighlights();
    this.refreshHud();
    this.refreshPlacementPreview();
  }

  private setTool(tool: 'paint' | 'eraser' | 'move'): void {
    this.activeTool = tool;
    const showPreview = tool === 'paint';
    this.placementPreview?.setVisible(showPreview);
    this.placementPreviewCollider?.setVisible(showPreview);

    // Set cursor on the game canvas
    const canvas = this.game.canvas;
    if (tool === 'eraser') {
      canvas.style.cursor = 'crosshair';
    } else if (tool === 'move') {
      canvas.style.cursor = 'grab';
    } else {
      canvas.style.cursor = 'default';
    }

    // Only allow dragging tiles in move mode
    for (const pa of this.placedAssets) {
      if (tool === 'move') {
        this.input.setDraggable(pa.sprite, true);
      } else {
        this.input.setDraggable(pa.sprite, false);
      }
    }

    this.refreshToolButtons();
  }

  private refreshToolButtons(): void {
    if (!this.toolBtns) return;
    for (const [toolName, btn] of Object.entries(this.toolBtns)) {
      const isActive = toolName === this.activeTool;
      btn.className = [
        'w-9 h-9 flex items-center justify-center rounded transition-colors',
        isActive
          ? 'bg-accent/20 border border-accent text-accent'
          : 'bg-panel-button border border-brd text-txt-muted hover:bg-brd-bright hover:border-brd-bright',
      ].join(' ');
    }
  }

  private eraseAtPosition(x: number, y: number): void {
    const occupant = this.findTileAtPosition(x, y);
    if (!occupant) return;
    const snapshot = this.snapshotPlacedAsset(occupant);
    this.eraseBatchSnapshots.push(snapshot);
    this.deletePlacedAsset(occupant, false);
  }

  /* ------------------------------------------------------------------ */
  /*  Layer management                                                   */
  /* ------------------------------------------------------------------ */

  private rebuildLayerList(): void {
    this.layerListContainer.innerHTML = '';
    const layers = getLayers().sort((a, b) => b.order - a.order); // top layer first

    for (const layer of layers) {
      const row = this.el('div', [
        'flex items-center gap-1.5 px-2 py-1 rounded cursor-pointer transition-colors text-[11px]',
        layer.id === this.activeLayerId
          ? 'bg-accent/15 border border-accent/50'
          : 'border border-transparent hover:bg-panel-surface',
      ].join(' '));

      // Click row to set active layer
      row.addEventListener('click', () => {
        this.activeLayerId = layer.id;
        this.rebuildLayerList();
      });

      // Visibility toggle
      const eyeBtn = this.el('button', 'w-5 h-5 flex items-center justify-center text-[10px] rounded hover:bg-brd-bright transition-colors shrink-0') as HTMLButtonElement;
      eyeBtn.textContent = layer.visible ? '👁' : '—';
      eyeBtn.title = layer.visible ? 'Hide layer' : 'Show layer';
      eyeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleLayerVisibility(layer.id);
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
        const old = layer.collisionEnabled;
        updateLayer(layer.id, { collisionEnabled: !old });
        this.rebuildLayerList();
      });

      // Delete layer button (only if more than 1 layer)
      if (layers.length > 1) {
        const delBtn = this.el('button', 'w-5 h-5 flex items-center justify-center text-[10px] text-txt-muted hover:text-accent rounded hover:bg-danger/40 transition-colors shrink-0') as HTMLButtonElement;
        delBtn.textContent = '✕';
        delBtn.title = 'Delete layer';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.removeLayer(layer.id);
        });
        row.append(eyeBtn, nameEl, collBtn, delBtn);
      } else {
        row.append(eyeBtn, nameEl, collBtn);
      }

      this.layerListContainer.appendChild(row);
    }
  }

  private addLayer(): void {
    const layers = getLayers();
    const newLayer = createLayer(`Layer ${layers.length + 1}`);
    this.activeLayerId = newLayer.id;
    this.rebuildLayerList();

    const layerSnap = { ...newLayer };
    this.pushAction({
      undo: () => {
        deleteLayer(layerSnap.id);
        if (this.activeLayerId === layerSnap.id) {
          this.activeLayerId = getLayers()[0]?.id ?? 'layer-1';
        }
        // Remove visual tiles on this layer
        const toRemove = this.placedAssets.filter((pa) => {
          const tile = getLevelTiles().find((t) => t.id === pa.tileId);
          return !tile; // tile was deleted by deleteLayer
        });
        for (const pa of toRemove) {
          pa.sprite.destroy();
          pa.collider.destroy();
        }
        this.placedAssets = this.placedAssets.filter((pa) => !toRemove.includes(pa));
        this.rebuildLayerList();
      },
      redo: () => {
        restoreLayer(layerSnap);
        this.activeLayerId = layerSnap.id;
        this.rebuildLayerList();
      },
    });
  }

  private removeLayer(layerId: string): void {
    const layerSnap = getLayers().find((l) => l.id === layerId);
    if (!layerSnap) return;

    // Snapshot tiles on this layer before deletion
    const tileSnaps = getLevelTiles().filter((t) => t.layerId === layerId);
    const visualsToRemove = this.placedAssets.filter((pa) =>
      tileSnaps.some((ts) => ts.id === pa.tileId)
    );

    // Remove visuals
    for (const pa of visualsToRemove) {
      pa.sprite.destroy();
      pa.collider.destroy();
    }
    this.placedAssets = this.placedAssets.filter((pa) => !visualsToRemove.includes(pa));

    deleteLayer(layerId);

    if (this.activeLayerId === layerId) {
      this.activeLayerId = getLayers()[0]?.id ?? 'layer-1';
    }
    this.rebuildLayerList();

    this.pushAction({
      undo: () => {
        restoreLayer(layerSnap);
        for (const ts of tileSnaps) {
          restoreLevelTile(ts);
          this.placeAsset(getBuilderAssetById(ts.assetId), ts.x, ts.y, ts, false);
        }
        this.activeLayerId = layerSnap.id;
        this.rebuildLayerList();
      },
      redo: () => {
        const tilesToRemove = this.placedAssets.filter((pa) =>
          tileSnaps.some((ts) => ts.id === pa.tileId)
        );
        for (const pa of tilesToRemove) {
          pa.sprite.destroy();
          pa.collider.destroy();
        }
        this.placedAssets = this.placedAssets.filter((pa) => !tilesToRemove.includes(pa));
        deleteLayer(layerId);
        if (this.activeLayerId === layerId) {
          this.activeLayerId = getLayers()[0]?.id ?? 'layer-1';
        }
        this.rebuildLayerList();
      },
    });
  }

  private toggleLayerVisibility(layerId: string): void {
    const layer = getLayerById(layerId);
    if (!layer) return;
    const newVisible = !layer.visible;
    updateLayer(layerId, { visible: newVisible });

    // Toggle visibility of all placed assets on this layer
    for (const pa of this.placedAssets) {
      const tile = getLevelTiles().find((t) => t.id === pa.tileId);
      if (tile?.layerId === layerId) {
        pa.sprite.setVisible(newVisible);
        pa.collider.setVisible(newVisible);
      }
    }
    this.rebuildLayerList();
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
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') this.rebuildLayerList();
    });

    nameEl.textContent = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();
  }

  private getLayerBaseDepth(layerId: string): number {
    const layer = getLayerById(layerId);
    return layer ? layer.order * 10 + 10 : 10;
  }

  private syncColliderControlsFromPlacedAsset(placedAsset: PlacedAsset): void {
    this.selectedAsset = placedAsset.asset;
    this.colliderWidth = placedAsset.collider.displayWidth;
    this.colliderHeight = placedAsset.collider.displayHeight;
    this.updateAssetListHighlight();
    this.refreshHud();
    this.refreshPlacementPreview();
  }

  private adjustColliderWidth(amount: number): void {
    const oldWidth = this.colliderWidth;
    this.colliderWidth = Math.max(this.gridSize, this.colliderWidth + amount);
    const newWidth = this.colliderWidth;
    if (this.selectedPlacedAsset) {
      const tileId = this.selectedPlacedAsset.tileId;
      this.applyColliderSize(this.selectedPlacedAsset, newWidth, this.selectedPlacedAsset.collider.displayHeight);
      this.pushAction({
        undo: () => {
          this.colliderWidth = oldWidth;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, oldWidth, found.collider.displayHeight);
          this.refreshHud();
          this.refreshPlacementPreview();
        },
        redo: () => {
          this.colliderWidth = newWidth;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, newWidth, found.collider.displayHeight);
          this.refreshHud();
          this.refreshPlacementPreview();
        },
      });
    }
    this.refreshHud();
    this.refreshPlacementPreview();
  }

  private adjustColliderHeight(amount: number): void {
    const oldHeight = this.colliderHeight;
    this.colliderHeight = Math.max(this.gridSize, this.colliderHeight + amount);
    const newHeight = this.colliderHeight;
    if (this.selectedPlacedAsset) {
      const tileId = this.selectedPlacedAsset.tileId;
      this.applyColliderSize(this.selectedPlacedAsset, this.selectedPlacedAsset.collider.displayWidth, newHeight);
      this.pushAction({
        undo: () => {
          this.colliderHeight = oldHeight;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, found.collider.displayWidth, oldHeight);
          this.refreshHud();
          this.refreshPlacementPreview();
        },
        redo: () => {
          this.colliderHeight = newHeight;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, found.collider.displayWidth, newHeight);
          this.refreshHud();
          this.refreshPlacementPreview();
        },
      });
    }
    this.refreshHud();
    this.refreshPlacementPreview();
  }

  private applyColliderSize(placedAsset: PlacedAsset, w: number, h: number): void {
    placedAsset.collider.setSize(w, h);
    placedAsset.collider.setDisplaySize(w, h);
    this.updateStaticBody(placedAsset.sprite, w, h);
    updateLevelTile(placedAsset.tileId, { colliderWidth: w, colliderHeight: h });
  }

  private refreshHud(): void {
    this.selectedLabel.textContent = this.selectedAsset.label;
    this.colliderLabel.textContent = `${this.colliderWidth} x ${this.colliderHeight}`;
    this.widthValueEl.textContent = String(this.colliderWidth);
    this.heightValueEl.textContent = String(this.colliderHeight);
  }

  private refreshPlacedHighlights(): void {
    this.placedAssets.forEach((placedAsset) => {
      const isSelected = this.selectedPlacedAsset?.tileId === placedAsset.tileId;
      placedAsset.collider.setStrokeStyle(2, isSelected ? 0xf6ad55 : 0x63b3ed, 0.95);
      placedAsset.collider.setFillStyle(isSelected ? 0xf6ad55 : 0x63b3ed, isSelected ? 0.18 : 0.14);
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Undo / Redo                                                        */
  /* ------------------------------------------------------------------ */

  private pushAction(action: UndoAction): void {
    this.undoStack.push(action);
    this.redoStack.length = 0;
    this.refreshUndoRedoButtons();
  }

  private undo(): void {
    const action = this.undoStack.pop();
    if (!action) return;
    action.undo();
    this.redoStack.push(action);
    this.refreshUndoRedoButtons();
  }

  private redo(): void {
    const action = this.redoStack.pop();
    if (!action) return;
    action.redo();
    this.undoStack.push(action);
    this.refreshUndoRedoButtons();
  }

  private refreshUndoRedoButtons(): void {
    this.undoBtn.disabled = this.undoStack.length === 0;
    this.redoBtn.disabled = this.redoStack.length === 0;
  }

  /* ------------------------------------------------------------------ */
  /*  Delete & exit                                                      */
  /* ------------------------------------------------------------------ */

  private deleteSelectedTile(): void {
    if (this.selectedPlacedAsset) {
      this.deletePlacedAsset(this.selectedPlacedAsset);
    }
  }

  private deletePlacedAsset(placedAsset: PlacedAsset, recordAction = true): void {
    const snapshot = this.snapshotPlacedAsset(placedAsset);

    deleteLevelTile(placedAsset.tileId);
    placedAsset.sprite.destroy();
    placedAsset.collider.destroy();
    this.placedAssets = this.placedAssets.filter((item) => item.tileId !== placedAsset.tileId);

    if (this.selectedPlacedAsset?.tileId === placedAsset.tileId) {
      this.selectedPlacedAsset = undefined;
    }

    this.refreshPlacedHighlights();

    if (recordAction) {
      this.pushAction({
        undo: () => {
          restoreLevelTile(snapshot);
          this.placeAsset(getBuilderAssetById(snapshot.assetId), snapshot.x, snapshot.y, snapshot, false);
        },
        redo: () => {
          const found = this.placedAssets.find((a) => a.tileId === snapshot.id);
          if (found) this.deletePlacedAsset(found, false);
        },
      });
    }
  }

  private exitToGame(): void {
    this.scene.stop('LevelBuilder');
    this.scene.wake('Game');
  }

  private getSnappedPoint(pointer: Phaser.Input.Pointer): { x: number; y: number } {
    return {
      x: Phaser.Math.Snap.To(pointer.worldX, this.gridSize),
      y: Phaser.Math.Snap.To(pointer.worldY, this.gridSize),
    };
  }
}
