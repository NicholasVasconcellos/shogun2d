import Phaser from 'phaser';
import { GameObject } from '../gameObject/GameObject';
import {
  createInstance,
  deleteInstance,
  getInstanceById,
  getInstances,
  getPrefab,
  updateInstance,
  GameObjectInstanceData,
} from '../gameObject/gameObjectState';

export interface UndoAction {
  undo: () => void;
  redo: () => void;
}

export interface GameEditorCallbacks {
  onSelectionChanged?: (gameObject: GameObject | null) => void;
  onUndoStateChanged?: (canUndo: boolean, canRedo: boolean) => void;
}

export class GameEditorController {
  readonly gridSize = 32;

  private scene: Phaser.Scene;
  private callbacks: GameEditorCallbacks;

  private selectedInstanceId: string | null = null;
  private selectionHighlight?: Phaser.GameObjects.Rectangle;

  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];

  private isDragging = false;
  private dragStartPos?: { x: number; y: number };
  private dragOffset?: { x: number; y: number };

  private cameraKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  private keydownHandler?: (e: KeyboardEvent) => void;
  private pointerDownHandler?: (pointer: Phaser.Input.Pointer) => void;
  private pointerMoveHandler?: (pointer: Phaser.Input.Pointer) => void;
  private pointerUpHandler?: () => void;

  activeTool: 'select' | 'move' = 'select';

  constructor(scene: Phaser.Scene, callbacks: GameEditorCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
  }

  /* ------------------------------------------------------------------ */
  /*  Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  activate(): void {
    this.createSelectionHighlight();
    this.registerInput();
  }

  deactivate(): void {
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = undefined;
    }
    this.scene.game.canvas.style.cursor = 'default';
    this.clearSelection();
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

    // Update selection highlight position
    this.updateSelectionHighlight();
  }

  destroy(): void {
    this.deactivate();
    this.selectionHighlight?.destroy();
    this.selectionHighlight = undefined;
    this.undoStack = [];
    this.redoStack = [];
  }

  /* ------------------------------------------------------------------ */
  /*  Selection highlight                                                */
  /* ------------------------------------------------------------------ */

  private createSelectionHighlight(): void {
    this.selectionHighlight = this.scene.add
      .rectangle(0, 0, this.gridSize, this.gridSize)
      .setStrokeStyle(2, 0xf6ad55, 0.95)
      .setFillStyle(0xf6ad55, 0.15)
      .setDepth(9999)
      .setVisible(false);
  }

  private updateSelectionHighlight(): void {
    if (!this.selectionHighlight || !this.selectedInstanceId) return;
    const inst = getInstanceById(this.selectedInstanceId);
    if (!inst) {
      this.selectionHighlight.setVisible(false);
      return;
    }
    this.selectionHighlight.setPosition(inst.x, inst.y);
    this.selectionHighlight.setVisible(true);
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
      .on('down', () => this.deleteSelected());

    // Tool shortcuts
    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.V)
      .on('down', () => this.setTool('select'));
    this.scene.input.keyboard
      ?.addKey(Phaser.Input.Keyboard.KeyCodes.M)
      .on('down', () => this.setTool('move'));

    // Undo/Redo + Duplicate
    this.keydownHandler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          this.redo();
        } else {
          this.undo();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicateSelected();
      }
    };
    document.addEventListener('keydown', this.keydownHandler);

    // Pointer handlers for select and drag-to-move
    this.pointerDownHandler = (pointer: Phaser.Input.Pointer) => {
      const domTarget = pointer.event?.target as HTMLElement | undefined;
      if (domTarget && domTarget !== this.scene.game.canvas) return;

      const worldX = pointer.worldX;
      const worldY = pointer.worldY;

      // Hit test all instances
      const hit = this.hitTest(worldX, worldY);

      if (hit) {
        this.selectInstance(hit.instanceId);

        // Start drag in move tool
        if (this.activeTool === 'move') {
          this.isDragging = true;
          this.dragStartPos = { x: hit.x, y: hit.y };
          this.dragOffset = { x: worldX - hit.x, y: worldY - hit.y };
        }
      } else {
        this.clearSelection();
      }
    };
    this.scene.input.on('pointerdown', this.pointerDownHandler);

    this.pointerMoveHandler = (pointer: Phaser.Input.Pointer) => {
      if (!this.isDragging || !this.selectedInstanceId || !this.dragOffset) return;
      if (!pointer.isDown) return;

      const snapped = this.getSnappedPoint(pointer.worldX - this.dragOffset.x, pointer.worldY - this.dragOffset.y);
      updateInstance(this.selectedInstanceId, { x: snapped.x, y: snapped.y });

      // Update scene representation position if game object exists
      const inst = getInstanceById(this.selectedInstanceId);
      if (inst?.gameObject) {
        inst.gameObject.x = snapped.x;
        inst.gameObject.y = snapped.y;
      }
    };
    this.scene.input.on('pointermove', this.pointerMoveHandler);

    this.pointerUpHandler = () => {
      if (this.isDragging && this.selectedInstanceId && this.dragStartPos) {
        const inst = getInstanceById(this.selectedInstanceId);
        if (inst) {
          const from = { ...this.dragStartPos };
          const to = { x: inst.x, y: inst.y };

          if (from.x !== to.x || from.y !== to.y) {
            const instanceId = this.selectedInstanceId;
            this.pushAction({
              undo: () => {
                updateInstance(instanceId, { x: from.x, y: from.y });
                const i = getInstanceById(instanceId);
                if (i?.gameObject) {
                  i.gameObject.x = from.x;
                  i.gameObject.y = from.y;
                }
              },
              redo: () => {
                updateInstance(instanceId, { x: to.x, y: to.y });
                const i = getInstanceById(instanceId);
                if (i?.gameObject) {
                  i.gameObject.x = to.x;
                  i.gameObject.y = to.y;
                }
              },
            });
          }
        }
      }
      this.isDragging = false;
      this.dragStartPos = undefined;
      this.dragOffset = undefined;
    };
    this.scene.input.on('pointerup', this.pointerUpHandler);
  }

  /* ------------------------------------------------------------------ */
  /*  Hit testing                                                        */
  /* ------------------------------------------------------------------ */

  private hitTest(worldX: number, worldY: number): GameObjectInstanceData | null {
    const instances = getInstances();
    const halfGrid = this.gridSize / 2;

    let nearest: GameObjectInstanceData | null = null;
    let nearestDist = Infinity;

    for (const inst of instances) {
      const dx = Math.abs(worldX - inst.x);
      const dy = Math.abs(worldY - inst.y);
      if (dx <= halfGrid && dy <= halfGrid) {
        const dist = dx * dx + dy * dy;
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = inst;
        }
      }
    }

    return nearest;
  }

  /* ------------------------------------------------------------------ */
  /*  Selection                                                          */
  /* ------------------------------------------------------------------ */

  selectInstance(instanceId: string): void {
    this.selectedInstanceId = instanceId;
    const inst = getInstanceById(instanceId);
    this.callbacks.onSelectionChanged?.(inst?.gameObject ?? null);
    this.updateSelectionHighlight();
  }

  clearSelection(): void {
    this.selectedInstanceId = null;
    this.selectionHighlight?.setVisible(false);
    this.callbacks.onSelectionChanged?.(null);
  }

  getSelectedInstanceId(): string | null {
    return this.selectedInstanceId;
  }

  /* ------------------------------------------------------------------ */
  /*  Tools                                                              */
  /* ------------------------------------------------------------------ */

  setTool(tool: 'select' | 'move'): void {
    this.activeTool = tool;
    const canvas = this.scene.game.canvas;
    if (tool === 'move') {
      canvas.style.cursor = 'grab';
    } else {
      canvas.style.cursor = 'default';
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Delete                                                             */
  /* ------------------------------------------------------------------ */

  deleteSelected(): void {
    if (!this.selectedInstanceId) return;
    const inst = getInstanceById(this.selectedInstanceId);
    if (!inst) return;

    const snapshot = { ...inst, overrides: new Map(inst.overrides) };
    const instanceId = this.selectedInstanceId;

    // Destroy scene representation if exists
    inst.gameObject?.destroySceneRepresentation();

    deleteInstance(instanceId);
    this.clearSelection();

    this.pushAction({
      undo: () => {
        // Re-create instance by restoring data
        const newId = createInstance(snapshot.prefabId, snapshot.name, snapshot.x, snapshot.y);
        const newInst = getInstanceById(newId);
        if (newInst) {
          for (const [key, val] of snapshot.overrides) {
            newInst.overrides.set(key, val);
          }
        }
        this.selectInstance(newId);
      },
      redo: () => {
        const currentInst = getInstanceById(instanceId);
        currentInst?.gameObject?.destroySceneRepresentation();
        deleteInstance(instanceId);
        this.clearSelection();
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Duplicate                                                          */
  /* ------------------------------------------------------------------ */

  duplicateSelected(): void {
    if (!this.selectedInstanceId) return;
    const inst = getInstanceById(this.selectedInstanceId);
    if (!inst) return;

    const newId = createInstance(
      inst.prefabId,
      `${inst.name} Copy`,
      inst.x + this.gridSize,
      inst.y,
    );

    // Copy overrides
    const newInst = getInstanceById(newId);
    if (newInst) {
      for (const [key, val] of inst.overrides) {
        newInst.overrides.set(key, val);
      }
    }

    this.selectInstance(newId);

    this.pushAction({
      undo: () => {
        const dupInst = getInstanceById(newId);
        dupInst?.gameObject?.destroySceneRepresentation();
        deleteInstance(newId);
        this.selectInstance(inst.instanceId);
      },
      redo: () => {
        const reId = createInstance(
          inst.prefabId,
          `${inst.name} Copy`,
          inst.x + this.gridSize,
          inst.y,
        );
        const reInst = getInstanceById(reId);
        if (reInst) {
          for (const [key, val] of inst.overrides) {
            reInst.overrides.set(key, val);
          }
        }
        this.selectInstance(reId);
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Place from prefab                                                  */
  /* ------------------------------------------------------------------ */

  placePrefab(prefabId: string, x: number, y: number): string | null {
    const prefab = getPrefab(prefabId);
    if (!prefab) return null;

    const snapped = this.getSnappedPoint(x, y);
    const instanceId = createInstance(prefabId, prefab.label, snapped.x, snapped.y);

    this.selectInstance(instanceId);

    this.pushAction({
      undo: () => {
        const inst = getInstanceById(instanceId);
        inst?.gameObject?.destroySceneRepresentation();
        deleteInstance(instanceId);
        this.clearSelection();
      },
      redo: () => {
        const reId = createInstance(prefabId, prefab.label, snapped.x, snapped.y);
        this.selectInstance(reId);
      },
    });

    return instanceId;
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
  /*  Utility                                                            */
  /* ------------------------------------------------------------------ */

  private getSnappedPoint(x: number, y: number): { x: number; y: number } {
    return {
      x: Phaser.Math.Snap.To(x, this.gridSize),
      y: Phaser.Math.Snap.To(y, this.gridSize),
    };
  }
}
