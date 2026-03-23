import Phaser from 'phaser';
import { BuilderAssetDefinition, getBuilderAssetById, BUILDER_ASSETS } from '../level/builderAssets';
import {
  createLevelTile,
  deleteLevelTile,
  getLayerById,
  getLayers,
  getLevelTiles,
  PlacedTileData,
  restoreLevelTile,
  updateLayer,
  updateLevelTile,
} from '../level/levelState';

export interface PlacedAsset {
  tileId: string;
  asset: BuilderAssetDefinition;
  sprite: Phaser.GameObjects.Image;
  collider: Phaser.GameObjects.Rectangle;
}

export interface UndoAction {
  undo: () => void;
  redo: () => void;
}

export interface TilesetEditorCallbacks {
  onToolChanged?: (tool: 'paint' | 'eraser' | 'move') => void;
  onSelectionChanged?: (placedAsset: PlacedAsset | undefined) => void;
  onUndoStateChanged?: (canUndo: boolean, canRedo: boolean) => void;
  onTileCountChanged?: (count: number) => void;
  onColliderChanged?: (width: number, height: number) => void;
  onAssetChanged?: (asset: BuilderAssetDefinition) => void;
}

export class TilesetEditorController {
  readonly gridSize = 32;

  private scene: Phaser.Scene;
  private callbacks: TilesetEditorCallbacks;

  selectedAsset: BuilderAssetDefinition = BUILDER_ASSETS[0];
  colliderWidth = BUILDER_ASSETS[0].defaultColliderWidth;
  colliderHeight = BUILDER_ASSETS[0].defaultColliderHeight;

  private placementPreview?: Phaser.GameObjects.Image;
  private placementPreviewCollider?: Phaser.GameObjects.Rectangle;
  private eraserPreview?: Phaser.GameObjects.Rectangle;
  private selectedPlacedAsset?: PlacedAsset;
  private cameraKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  placedAssets: PlacedAsset[] = [];
  private lastDragPlaceKey?: string;
  activeTool: 'paint' | 'eraser' | 'move' = 'paint';
  private isPainting = false;
  private paintBatchTileIds: string[] = [];
  private paintBatchReplacedSnapshots: PlacedTileData[] = [];
  private eraseBatchSnapshots: PlacedTileData[] = [];

  activeLayerId = 'layer-1';

  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private dragStartPos?: { x: number; y: number };
  private keydownHandler?: (e: KeyboardEvent) => void;

  constructor(scene: Phaser.Scene, callbacks: TilesetEditorCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
  }

  /* ------------------------------------------------------------------ */
  /*  Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  activate(): void {
    this.createPlacementPreview();
    this.createEraserPreview();
    this.loadPlacedTiles();
    this.registerInput();
  }

  deactivate(): void {
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = undefined;
    }
    this.scene.game.canvas.style.cursor = 'default';
  }

  update(_time: number, delta: number): void {
    if (!this.cameraKeys) return;

    const cam = this.scene.cameras.main;
    const speed = (delta / 1000) * 520;

    if (this.cameraKeys.left.isDown) {
      cam.scrollX = Math.max(0, cam.scrollX - speed);
    }
    if (this.cameraKeys.right.isDown) {
      const worldWidth = cam.getBounds().width || 4096;
      cam.scrollX = Math.min(worldWidth - cam.width, cam.scrollX + speed);
    }
    if (this.cameraKeys.up.isDown) {
      cam.scrollY = Math.max(0, cam.scrollY - speed);
    }
    if (this.cameraKeys.down.isDown) {
      const worldHeight = cam.getBounds().height || 2048;
      cam.scrollY = Math.min(worldHeight - cam.height, cam.scrollY + speed);
    }

    // Update placement preview position
    const pointer = this.scene.input.activePointer;
    const point = this.getSnappedPoint(pointer);
    if (this.placementPreview && this.placementPreviewCollider) {
      this.placementPreview.setPosition(point.x, point.y);
      this.placementPreviewCollider.setPosition(point.x, point.y);
    }

    // Update eraser preview position
    if (this.eraserPreview && this.activeTool === 'eraser') {
      this.eraserPreview.setPosition(point.x, point.y);
    }
  }

  destroy(): void {
    this.deactivate();
    this.placementPreview?.destroy();
    this.placementPreviewCollider?.destroy();
    this.eraserPreview?.destroy();
    for (const pa of this.placedAssets) {
      pa.sprite.destroy();
      pa.collider.destroy();
    }
    this.placedAssets = [];
    this.undoStack = [];
    this.redoStack = [];
  }

  /* ------------------------------------------------------------------ */
  /*  Placement preview                                                  */
  /* ------------------------------------------------------------------ */

  private createPlacementPreview(): void {
    this.placementPreview = this.scene.add
      .image(0, 0, this.selectedAsset.texture, this.selectedAsset.frame)
      .setScale(this.selectedAsset.scale)
      .setAlpha(0.45)
      .setDepth(900);

    this.placementPreviewCollider = this.scene.add
      .rectangle(0, 0, this.colliderWidth, this.colliderHeight)
      .setStrokeStyle(2, 0x68d391, 0.7)
      .setFillStyle(0x68d391, 0.1)
      .setDepth(901);
  }

  private createEraserPreview(): void {
    this.eraserPreview = this.scene.add
      .rectangle(0, 0, this.gridSize, this.gridSize)
      .setStrokeStyle(2, 0xff4444, 0.9)
      .setFillStyle(0xff4444, 0.1)
      .setDepth(901)
      .setVisible(this.activeTool === 'eraser');
  }

  refreshPlacementPreview(): void {
    if (!this.placementPreview || !this.placementPreviewCollider) return;
    this.placementPreview.setTexture(this.selectedAsset.texture, this.selectedAsset.frame);
    this.placementPreview.setScale(this.selectedAsset.scale);
    this.placementPreviewCollider.setDisplaySize(this.colliderWidth, this.colliderHeight);
  }

  /* ------------------------------------------------------------------ */
  /*  Input                                                              */
  /* ------------------------------------------------------------------ */

  private registerInput(): void {
    this.cameraKeys = this.scene.input.keyboard?.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
    }) as Record<string, Phaser.Input.Keyboard.Key>;

    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.DELETE)
      .on('down', () => this.deleteSelectedTile());

    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.B)
      .on('down', () => this.setTool('paint'));
    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.E)
      .on('down', () => this.setTool('eraser'));
    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.M)
      .on('down', () => this.setTool('move'));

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

    // Trackpad / mouse wheel to scroll the camera
    this.scene.input.on(
      'wheel',
      (
        _pointer: Phaser.Input.Pointer,
        _over: Phaser.GameObjects.GameObject[],
        dx: number,
        dy: number,
      ) => {
        const cam = this.scene.cameras.main;
        const bounds = cam.getBounds();
        cam.scrollX = Phaser.Math.Clamp(cam.scrollX + dx, 0, (bounds.width || 4096) - cam.width);
        cam.scrollY = Phaser.Math.Clamp(cam.scrollY + dy, 0, (bounds.height || 2048) - cam.height);
      },
    );

    // Click on canvas to place or erase a tile
    this.scene.input.on(
      'pointerdown',
      (pointer: Phaser.Input.Pointer, currentlyOver: Phaser.GameObjects.GameObject[]) => {
        if (this.activeTool === 'move') return;
        // Ignore clicks that landed on the HTML UI overlay
        const domTarget = pointer.event?.target as HTMLElement | undefined;
        if (domTarget && domTarget !== this.scene.game.canvas) return;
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
      },
    );

    // Drag while holding mouse to continuously place or erase tiles
    this.scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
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

    this.scene.input.on('pointerup', () => {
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
              this.placeAsset(
                getBuilderAssetById(replaced.assetId),
                replaced.x,
                replaced.y,
                replaced,
                false,
              );
            }
          },
          redo: () => {
            for (const replaced of replacedSnaps) {
              const orig = this.placedAssets.find((a) => a.tileId === replaced.id);
              if (orig) this.deletePlacedAsset(orig, false);
            }
            for (const snap of snapshots) {
              restoreLevelTile(snap);
              this.placeAsset(
                getBuilderAssetById(snap.assetId),
                snap.x,
                snap.y,
                snap,
                false,
              );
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
    this.scene.input.on(
      'dragstart',
      (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
        const placedAsset = gameObject.getData('placedAsset') as PlacedAsset | undefined;
        if (placedAsset) {
          this.dragStartPos = { x: placedAsset.sprite.x, y: placedAsset.sprite.y };
        }
      },
    );

    this.scene.input.on(
      'drag',
      (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
        const placedAsset = gameObject.getData('placedAsset') as PlacedAsset | undefined;
        if (!placedAsset) return;

        const point = this.getSnappedPoint(_pointer);
        placedAsset.sprite.setPosition(point.x, point.y);
        placedAsset.collider.setPosition(point.x, point.y);
        this.updateStaticBody(
          placedAsset.sprite,
          placedAsset.collider.displayWidth,
          placedAsset.collider.displayHeight,
        );
        updateLevelTile(placedAsset.tileId, { x: point.x, y: point.y });
      },
    );

    this.scene.input.on(
      'dragend',
      (_pointer: Phaser.Input.Pointer, gameObject: Phaser.GameObjects.GameObject) => {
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
      },
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Tile management                                                    */
  /* ------------------------------------------------------------------ */

  snapshotPlacedAsset(pa: PlacedAsset): PlacedTileData {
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

  findTileAtPosition(x: number, y: number, layerId?: string): PlacedAsset | undefined {
    const filterLayer = layerId ?? this.activeLayerId;
    return this.placedAssets.find((pa) => {
      if (pa.sprite.x !== x || pa.sprite.y !== y) return false;
      const tile = getLevelTiles().find((t) => t.id === pa.tileId);
      return tile?.layerId === filterLayer;
    });
  }

  loadPlacedTiles(): void {
    getLevelTiles().forEach((tile) => {
      this.placeAsset(getBuilderAssetById(tile.assetId), tile.x, tile.y, tile, false);
    });
  }

  placeAsset(
    asset: BuilderAssetDefinition,
    x: number,
    y: number,
    existingTile?: PlacedTileData,
    recordAction = true,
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

    const tileData =
      existingTile ??
      createLevelTile({
        assetId: asset.id,
        x,
        y,
        colliderWidth: this.colliderWidth,
        colliderHeight: this.colliderHeight,
        layerId: this.activeLayerId,
        collisionEnabled: true,
      });

    const layerDepth = this.getLayerBaseDepth(tileData.layerId);
    const sprite = this.scene.add
      .image(x, y, asset.texture, asset.frame)
      .setScale(asset.scale)
      .setDepth(layerDepth)
      .setInteractive({ useHandCursor: true });

    this.scene.physics.add.existing(sprite, true);

    const collider = this.scene.add
      .rectangle(x, y, tileData.colliderWidth, tileData.colliderHeight)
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
    this.scene.input.setDraggable(sprite, this.activeTool === 'move');

    sprite.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.activeTool === 'eraser') {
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
      this.paintBatchTileIds.push(tileData.id);
      if (replacedSnapshot) {
        this.paintBatchReplacedSnapshots.push(replacedSnapshot);
      }
    }

    this.callbacks.onTileCountChanged?.(this.placedAssets.length);
  }

  updateStaticBody(
    sprite: Phaser.GameObjects.Image,
    colliderWidth: number,
    colliderHeight: number,
  ): void {
    const body = sprite.body as Phaser.Physics.Arcade.StaticBody;
    body.setSize(colliderWidth, colliderHeight);
    body.position.x = sprite.x - colliderWidth / 2;
    body.position.y = sprite.y - colliderHeight / 2;
  }

  /* ------------------------------------------------------------------ */
  /*  Selection & controls                                               */
  /* ------------------------------------------------------------------ */

  selectAsset(asset: BuilderAssetDefinition): void {
    this.selectedAsset = asset;
    this.colliderWidth = asset.defaultColliderWidth;
    this.colliderHeight = asset.defaultColliderHeight;
    this.selectedPlacedAsset = undefined;
    this.setTool('paint');
    this.refreshPlacedHighlights();
    this.refreshPlacementPreview();
    this.callbacks.onAssetChanged?.(asset);
    this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
    this.callbacks.onSelectionChanged?.(undefined);
  }

  setTool(tool: 'paint' | 'eraser' | 'move'): void {
    this.activeTool = tool;
    const showPreview = tool === 'paint';
    this.placementPreview?.setVisible(showPreview);
    this.placementPreviewCollider?.setVisible(showPreview);
    this.eraserPreview?.setVisible(tool === 'eraser');

    // Set cursor on the game canvas
    const canvas = this.scene.game.canvas;
    if (tool === 'eraser') {
      canvas.style.cursor = 'crosshair';
    } else if (tool === 'move') {
      canvas.style.cursor = 'grab';
    } else {
      canvas.style.cursor = 'default';
    }

    // Only allow dragging tiles in move mode
    for (const pa of this.placedAssets) {
      this.scene.input.setDraggable(pa.sprite, tool === 'move');
    }

    this.callbacks.onToolChanged?.(tool);
  }

  eraseAtPosition(x: number, y: number): void {
    const occupant = this.findTileAtPosition(x, y);
    if (!occupant) return;
    const snapshot = this.snapshotPlacedAsset(occupant);
    this.eraseBatchSnapshots.push(snapshot);
    this.deletePlacedAsset(occupant, false);
  }

  refreshPlacedHighlights(): void {
    this.placedAssets.forEach((placedAsset) => {
      const isSelected = this.selectedPlacedAsset?.tileId === placedAsset.tileId;
      placedAsset.collider.setStrokeStyle(2, isSelected ? 0xf6ad55 : 0x63b3ed, 0.95);
      placedAsset.collider.setFillStyle(isSelected ? 0xf6ad55 : 0x63b3ed, isSelected ? 0.18 : 0.14);
    });
  }

  private syncColliderControlsFromPlacedAsset(placedAsset: PlacedAsset): void {
    this.selectedAsset = placedAsset.asset;
    this.colliderWidth = placedAsset.collider.displayWidth;
    this.colliderHeight = placedAsset.collider.displayHeight;
    this.refreshPlacementPreview();
    this.callbacks.onAssetChanged?.(placedAsset.asset);
    this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
    this.callbacks.onSelectionChanged?.(placedAsset);
  }

  adjustColliderWidth(amount: number): void {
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
          this.refreshPlacementPreview();
          this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
        },
        redo: () => {
          this.colliderWidth = newWidth;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, newWidth, found.collider.displayHeight);
          this.refreshPlacementPreview();
          this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
        },
      });
    }
    this.refreshPlacementPreview();
    this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
  }

  adjustColliderHeight(amount: number): void {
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
          this.refreshPlacementPreview();
          this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
        },
        redo: () => {
          this.colliderHeight = newHeight;
          const found = this.placedAssets.find((a) => a.tileId === tileId);
          if (found) this.applyColliderSize(found, found.collider.displayWidth, newHeight);
          this.refreshPlacementPreview();
          this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
        },
      });
    }
    this.refreshPlacementPreview();
    this.callbacks.onColliderChanged?.(this.colliderWidth, this.colliderHeight);
  }

  applyColliderSize(placedAsset: PlacedAsset, w: number, h: number): void {
    placedAsset.collider.setSize(w, h);
    placedAsset.collider.setDisplaySize(w, h);
    this.updateStaticBody(placedAsset.sprite, w, h);
    updateLevelTile(placedAsset.tileId, { colliderWidth: w, colliderHeight: h });
  }

  /* ------------------------------------------------------------------ */
  /*  Layer helpers                                                      */
  /* ------------------------------------------------------------------ */

  getLayerBaseDepth(layerId: string): number {
    const layer = getLayerById(layerId);
    return layer ? layer.order * 10 + 10 : 10;
  }

  toggleLayerVisibility(layerId: string): void {
    const layer = getLayerById(layerId);
    if (!layer) return;
    const newVisible = !layer.visible;
    updateLayer(layerId, { visible: newVisible });

    for (const pa of this.placedAssets) {
      const tile = getLevelTiles().find((t) => t.id === pa.tileId);
      if (tile?.layerId === layerId) {
        pa.sprite.setVisible(newVisible);
        pa.collider.setVisible(newVisible);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Undo / Redo                                                        */
  /* ------------------------------------------------------------------ */

  pushAction(action: UndoAction): void {
    this.undoStack.push(action);
    this.redoStack.length = 0;
    this.callbacks.onUndoStateChanged?.(this.undoStack.length > 0, false);
  }

  undo(): void {
    const action = this.undoStack.pop();
    if (!action) return;
    action.undo();
    this.redoStack.push(action);
    this.callbacks.onUndoStateChanged?.(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  redo(): void {
    const action = this.redoStack.pop();
    if (!action) return;
    action.redo();
    this.undoStack.push(action);
    this.callbacks.onUndoStateChanged?.(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /* ------------------------------------------------------------------ */
  /*  Delete                                                             */
  /* ------------------------------------------------------------------ */

  deleteSelectedTile(): void {
    if (this.selectedPlacedAsset) {
      this.deletePlacedAsset(this.selectedPlacedAsset);
    }
  }

  deletePlacedAsset(placedAsset: PlacedAsset, recordAction = true): void {
    const snapshot = this.snapshotPlacedAsset(placedAsset);

    deleteLevelTile(placedAsset.tileId);
    placedAsset.sprite.destroy();
    placedAsset.collider.destroy();
    this.placedAssets = this.placedAssets.filter((item) => item.tileId !== placedAsset.tileId);

    if (this.selectedPlacedAsset?.tileId === placedAsset.tileId) {
      this.selectedPlacedAsset = undefined;
    }

    this.refreshPlacedHighlights();
    this.callbacks.onTileCountChanged?.(this.placedAssets.length);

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

  /* ------------------------------------------------------------------ */
  /*  Utility                                                            */
  /* ------------------------------------------------------------------ */

  getSnappedPoint(pointer: Phaser.Input.Pointer): { x: number; y: number } {
    return {
      x: Phaser.Math.Snap.To(pointer.worldX, this.gridSize),
      y: Phaser.Math.Snap.To(pointer.worldY, this.gridSize),
    };
  }
}
