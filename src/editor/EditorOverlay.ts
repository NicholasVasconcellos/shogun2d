import Phaser from 'phaser';
import { TilesetEditorController } from './TilesetEditorController';
import { GameEditorController } from './GameEditorController';
import { EditorLeftPanel, EditorLeftPanelMode } from './EditorLeftPanel';
import { EditorToolbar } from './EditorToolbar';
import { DevPanel } from '../debug/DevPanel';

export type EditorMode = 'tileset' | 'gameEditor';

export class EditorOverlay {
  private scene: Phaser.Scene;
  private devPanel: DevPanel;

  private tilesetController!: TilesetEditorController;
  private gameEditorController!: GameEditorController;
  private leftPanel!: EditorLeftPanel;
  private toolbar!: EditorToolbar;

  private dimOverlay?: Phaser.GameObjects.Rectangle;
  private dimVisible = true;
  private mode: EditorMode = 'tileset';
  private _isOpen = false;
  private tilesChanged = false;

  private keydownHandler?: (e: KeyboardEvent) => void;

  constructor(scene: Phaser.Scene, devPanel: DevPanel) {
    this.scene = scene;
    this.devPanel = devPanel;
  }

  /* ------------------------------------------------------------------ */
  /*  Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  get isOpen(): boolean {
    return this._isOpen;
  }

  open(): void {
    if (this._isOpen) return;
    this._isOpen = true;
    this.tilesChanged = false;

    // Pause physics and zero player velocity
    this.scene.physics.pause();
    const player = (this.scene as unknown as { player?: { sprite: Phaser.GameObjects.Sprite } }).player;
    if (player?.sprite?.body) {
      (player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    }

    // Stop camera follow
    this.scene.cameras.main.stopFollow();

    // Create dim overlay
    const cam = this.scene.cameras.main;
    this.dimOverlay = this.scene.add.rectangle(
      cam.scrollX + cam.width / 2,
      cam.scrollY + cam.height / 2,
      cam.width * 3,
      cam.height * 3,
      0x000000,
      0.4,
    );
    this.dimOverlay.setDepth(9998);
    this.dimOverlay.setScrollFactor(0);
    this.dimVisible = true;

    // Create tileset controller
    this.tilesetController = new TilesetEditorController(this.scene, {
      onToolChanged: (tool) => {
        this.toolbar.setActiveTool(tool);
      },
      onSelectionChanged: (placedAsset) => {
        if (placedAsset) {
          // Could wire tile to DevPanel here if needed
        }
      },
      onUndoStateChanged: (canUndo, canRedo) => {
        if (this.mode === 'tileset') {
          this.toolbar.setUndoRedoState(canUndo, canRedo);
        }
      },
      onTileCountChanged: () => {
        this.tilesChanged = true;
      },
      onColliderChanged: (w, h) => {
        this.leftPanel.setColliderSize(w, h);
      },
      onAssetChanged: (asset) => {
        this.leftPanel.setSelectedAsset(asset);
      },
    });

    // Create game editor controller
    this.gameEditorController = new GameEditorController(this.scene, {
      onSelectionChanged: (gameObject) => {
        if (gameObject) {
          this.devPanel.setTarget(
            gameObject.getSerializedFields(),
            (key: string, value: unknown) => gameObject.setFieldValue(key, value),
          );
        } else {
          this.devPanel.clearTarget();
        }
      },
      onUndoStateChanged: (canUndo, canRedo) => {
        if (this.mode === 'gameEditor') {
          this.toolbar.setUndoRedoState(canUndo, canRedo);
        }
      },
    });

    // Create left panel
    this.leftPanel = new EditorLeftPanel({
      onAssetSelected: (asset) => {
        this.tilesetController.selectAsset(asset);
      },
      onLayerChanged: (layerId) => {
        this.tilesetController.activeLayerId = layerId;
      },
      onPrefabSelected: (prefabId) => {
        // Place prefab at center of viewport
        const cx = cam.scrollX + cam.width / 2;
        const cy = cam.scrollY + cam.height / 2;
        this.gameEditorController.placePrefab(prefabId, cx, cy);
      },
      onInstanceSelected: (instanceId) => {
        this.gameEditorController.selectInstance(instanceId);
      },
      onColliderChanged: (w, h) => {
        this.tilesetController.colliderWidth = w;
        this.tilesetController.colliderHeight = h;
      },
      onAddLayer: () => {
        // Layer add handled by left panel internally
      },
      onRemoveLayer: () => {
        // Layer remove handled by left panel internally
      },
      onToggleLayerVisibility: (layerId) => {
        this.tilesetController.toggleLayerVisibility(layerId);
      },
    }, this.scene.textures as unknown as import('./EditorLeftPanel').TextureProvider);

    // Create toolbar
    this.toolbar = new EditorToolbar({
      onToolSelected: (tool) => {
        if (this.mode === 'tileset') {
          this.tilesetController.setTool(tool as 'paint' | 'eraser' | 'move');
        } else {
          this.gameEditorController.setTool(tool as 'select' | 'move');
        }
      },
      onUndo: () => this.activeController.undo(),
      onRedo: () => this.activeController.redo(),
      onExit: () => this.close(),
    });

    // Activate initial mode
    this.setMode(this.mode);

    // Show UI
    this.leftPanel.show();
    this.toolbar.show();

    // Register keyboard input
    this.registerInput();
  }

  close(): void {
    if (!this._isOpen) return;
    this._isOpen = false;

    // Unregister input
    this.unregisterInput();

    // Deactivate + destroy controllers
    this.activeController.deactivate();
    this.tilesetController.destroy();
    this.gameEditorController.destroy();

    // Hide + destroy UI
    this.leftPanel.destroy();
    this.toolbar.destroy();

    // Destroy dim overlay
    this.dimOverlay?.destroy();
    this.dimOverlay = undefined;

    // Clear DevPanel target
    this.devPanel.clearTarget();

    // Rebuild tiles if changed
    if (this.tilesChanged) {
      const gameScene = this.scene as unknown as { rebuildPlacedTiles?: () => void };
      if (typeof gameScene.rebuildPlacedTiles === 'function') {
        gameScene.rebuildPlacedTiles();
      }
    }

    // Resume physics
    this.scene.physics.resume();

    // Resume camera follow on player
    const player = (this.scene as unknown as { player?: { sprite: Phaser.GameObjects.Sprite } }).player;
    if (player?.sprite) {
      this.scene.cameras.main.startFollow(player.sprite, true, 0.08, 0.08);
    }
  }

  toggle(): void {
    if (this._isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  setMode(newMode: EditorMode): void {
    // Deactivate current controller if open
    if (this._isOpen) {
      this.activeController.deactivate();
    }

    this.mode = newMode;

    // Update UI
    this.leftPanel.setMode(newMode as EditorLeftPanelMode);
    this.toolbar.setMode(newMode);

    // Activate new controller
    if (this._isOpen) {
      this.activeController.activate();

      // Update undo/redo state for new controller
      this.toolbar.setUndoRedoState(
        this.activeController.canUndo,
        this.activeController.canRedo,
      );

      // Set default active tool
      if (newMode === 'tileset') {
        this.toolbar.setActiveTool(this.tilesetController.activeTool);
      } else {
        this.toolbar.setActiveTool(this.gameEditorController.activeTool);
      }
    }
  }

  update(dt: number): void {
    if (!this._isOpen) return;
    this.activeController.update(0, dt);
    this.devPanel.update();
  }

  /* ------------------------------------------------------------------ */
  /*  Private helpers                                                    */
  /* ------------------------------------------------------------------ */

  private get activeController(): TilesetEditorController | GameEditorController {
    return this.mode === 'tileset' ? this.tilesetController : this.gameEditorController;
  }

  private registerInput(): void {
    this.keydownHandler = (e: KeyboardEvent) => {
      // Tab: toggle dim overlay
      if (e.key === 'Tab') {
        e.preventDefault();
        this.toggleDim();
        return;
      }

      // Mode switching: 1 = tileset, 2 = game editor
      if (e.key === '1' && !e.ctrlKey && !e.metaKey) {
        this.setMode('tileset');
        return;
      }
      if (e.key === '2' && !e.ctrlKey && !e.metaKey) {
        this.setMode('gameEditor');
        return;
      }

      // Undo/Redo
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.activeController.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ((e.key === 'z' && e.shiftKey) || e.key === 'Z')) {
        e.preventDefault();
        this.activeController.redo();
        return;
      }
    };
    document.addEventListener('keydown', this.keydownHandler);
  }

  private unregisterInput(): void {
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = undefined;
    }
  }

  private toggleDim(): void {
    if (!this.dimOverlay) return;
    this.dimVisible = !this.dimVisible;
    this.dimOverlay.setAlpha(this.dimVisible ? 0.4 : 0);
  }
}
