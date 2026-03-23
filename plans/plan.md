# Phase 1: Core Architecture — Full Game Object Editor

## Context

The current LevelBuilder is a 1260-line standalone Phaser Scene that duplicates the game world, manages all tile editing logic, and builds all UI inline. It needs to become a full-purpose game object editor with:
- An overlay architecture (no more scene switching)
- A prefab/GameObject system with Unity-style override tracking
- Two editor modes: Tileset (paint tiles) and Game Editor (place/edit any object)
- Context-sensitive DevPanel with text inputs instead of sliders
- Player as a fully editable, draggable game object

## Specifications (confirmed via Q&A)

| Spec | Decision |
|------|----------|
| Prefab edits | Class changes propagate to all instances. Instance overrides are tracked. |
| Override UI | Color accent left border + reset button on overridden fields |
| Game Editor left panel | Prefab palette (top) + hierarchy with search (bottom) |
| Hierarchy structure | Flat list with type tags, user-created folders, search bar (case insensitive, name or type) |
| Tile properties | Minimal: collider toggle only |
| Multi-select | Temporary group ops (move/delete/duplicate) + optional "Save as Prefab" |
| Sprite Editor | Keep as separate tab, no changes |
| Architecture | LevelBuilder becomes overlay on GameScene (not separate scene) |
| Overlay look | Toggleable dim mode (default dimmed, hotkey to toggle full fidelity) |
| Camera | Shared naturally via overlay — no sync needed |
| Tileset mode tools | Paint (B), Eraser (E), Move (M) — same as current |
| Game Editor tools | Select + Move only. Place by drag from palette OR click-then-click |
| DevPanel | Context-sensitive (selected object's fields). Text inputs + arrow buttons, not sliders. |
| Player in editor | Fully editable: draggable, in hierarchy, serialized fields in DevPanel when selected |
| Selection operations | Move, Delete, Duplicate (Ctrl+D) |

---

## Step 1: Create Base GameObject System

**New files:**
- `src/gameObject/GameObject.ts` — base class + interfaces

```
SerializedField (extended from PlayerController's existing interface):
  + fieldType: 'number' | 'boolean' | 'string'
  + make min/max/step optional (only for number)
  + value: number | boolean | string

PrefabDefinition:
  - id, type, label, icon
  - defaults: Record<string, unknown>
  - fieldDescriptors: SerializedField[]

GameObject (abstract class):
  - id, prefabId, name, x, y
  - overrides: Map<string, unknown>
  - abstract getSerializedFields(): SerializedField[]
  - abstract setFieldValue(key, value): void
  - abstract createSceneRepresentation(scene): void
  - abstract destroySceneRepresentation(): void
```

**Modify:** `src/player/PlayerController.ts` — import SerializedField from new location (re-export for compat), add `fieldType: 'number'` to all fields.

---

## Step 2: Create Game Object State Store

**New file:** `src/gameObject/gameObjectState.ts`

- Prefab registry (Map-based)
- Instance CRUD: `createInstance`, `deleteInstance`, `updateInstance`, `getInstances`, `getInstanceById`
- Override tracking: `setOverride`, `clearOverride`, `isOverridden`, `getEffectiveValue`
- Register a "player" prefab at init with defaults from PlayerController's DEFAULT_CONFIG
- Follows same pattern as `levelState.ts` (module-level state, exported functions)

---

## Step 3: Create PlayerGameObject and TileGameObject

**New files:**
- `src/gameObject/PlayerGameObject.ts` — wraps PlayerController
  - Delegates `getSerializedFields()` → `PlayerController.getSerializedFields()`
  - Delegates `setFieldValue()` → `PlayerController.setConfigValue()`
  - Spawn position = GameObject x, y
  - `createSceneRepresentation()` creates/updates the PlayerController sprite

- `src/gameObject/TileGameObject.ts` — wraps PlacedTileData
  - Exposes `collisionEnabled` (boolean), `colliderWidth`, `colliderHeight` (number)
  - Reads/writes through `levelState.ts` CRUD functions (bridge pattern — tiles stay in levelState)

---

## Step 4: Refactor DevPanel to Context-Sensitive + Text Inputs

**Modify:** `src/debug/DevPanel.ts`

1. Replace constructor's `PlayerController` param with generic API:
   - `setTarget(fields: SerializedField[], onChange: (key, value) => void, options?: { isOverridden?: (key) => boolean, onResetField?: (key) => void })`
   - `clearTarget()` — shows "Nothing selected" message
2. Replace slider inputs with: `[label] [−] [text input] [+]`
   - Text input: editable, validates on blur/Enter, clamps to min/max
   - Arrow buttons: increment/decrement by `step`
   - Boolean fields: checkbox
3. Add override indicator: 3px accent left border when `isOverridden(key)` returns true
4. Add reset button per overridden field (calls `onResetField(key)`)
5. Runtime info section (FPS/Position/Velocity/State) becomes a collapsible section shown only when PlayerGameObject is selected
6. Keep Level Builder and Sprite Editor buttons in header
7. Keep backtick/F1 toggle

---

## Step 5: Extract Tile Editing Logic

**New file:** `src/editor/TilesetEditorController.ts`

Extract from `LevelBuilderScene.ts`:
- `PlacedAsset` interface, `UndoAction` interface
- All tile placement/erasure/move logic
- Grid snap logic (`getSnappedPoint`)
- Undo/redo stack and operations
- Pointer input handlers (pointerdown, pointermove, pointerup, drag events)
- Placement preview management
- `loadPlacedTiles()`, `placeAsset()`, `eraseAtPosition()`, `deletePlacedAsset()`

The controller takes a `Phaser.Scene` reference and emits callbacks for UI updates (selection changed, tile count changed, etc.).

---

## Step 6: Extract UI into EditorLeftPanel and EditorToolbar

**New files:**
- `src/editor/EditorLeftPanel.ts` — left sidebar DOM
  - Mode toggle: two icon buttons at top (tile grid icon + globe icon)
  - **Tileset mode:** asset grid, collider controls, layer management (migrated from LevelBuilderScene `buildUI()`)
  - **Game Editor mode:** search bar, prefab palette, hierarchy list with type tags and folder support
  - Uses same `el()` helper pattern and Tailwind classes

- `src/editor/EditorToolbar.ts` — top toolbar DOM
  - Tileset mode: Paint (B), Eraser (E), Move (M)
  - Game Editor mode: Select (S), Move (M)

---

## Step 7: Create GameEditorController

**New file:** `src/editor/GameEditorController.ts`

- Click-to-select: hit-test game object instances at world position
- Drag to move selected object (grid-snapped), with undo/redo
- Delete selected (Del key), with undo/redo
- Duplicate selected (Ctrl+D), offset by one grid cell
- Place from prefab: drag from palette to scene, or click palette then click scene
- Selection highlight: colored outline rectangle around selected object
- Wires selected object to DevPanel via callback

---

## Step 8: Create EditorOverlay (Main Orchestrator)

**New file:** `src/editor/EditorOverlay.ts`

This is a plain TypeScript class (NOT a Phaser Scene). Instantiated by GameScene.

- `open()`: pause physics, zero player velocity, create dim overlay (Phaser rectangle at high depth, semi-transparent black), show DOM UI, register input, stop camera follow
- `close()`: resume physics, destroy dim overlay, remove DOM, unregister input, rebuild tiles if changed, resume camera follow
- `toggle()`: open/close
- `setMode('tileset' | 'gameEditor')`: switch active controller and panel content
- Dim toggle: hotkey toggles dim overlay alpha (0.4 ↔ 0)
- Camera panning: WASD + mouse wheel on `scene.cameras.main`
- Routes undo/redo (Ctrl+Z / Ctrl+Shift+Z) to active controller
- Wires selection → DevPanel: when object selected, calls `devPanel.setTarget()` with that object's fields
- Forwards `update()` call from GameScene when active

Composes: `TilesetEditorController`, `GameEditorController`, `EditorLeftPanel`, `EditorToolbar`, `DevPanel`

---

## Step 9: Rewire GameScene + Remove LevelBuilderScene

**Modify:** `src/scenes/GameScene.ts`
- Create `EditorOverlay` in `create()` after building level and player
- Register player as `PlayerGameObject` in gameObjectState
- Replace `openLevelBuilder()` with `this.editorOverlay.toggle()`
- Remove `scene.sleep()` / `scene.launch('LevelBuilder')` pattern
- Remove `WAKE` event handler (no longer sleeping/waking)
- In `update()`: call `editorOverlay.update()` when overlay is active, skip player update
- DevPanel owned by EditorOverlay (remove from GameScene direct management)

**Modify:** `src/main.ts` — remove `LevelBuilderScene` from scene array

**Delete:** `src/scenes/LevelBuilderScene.ts`

---

## Step 10: Bug Fixes

1. **Sprite selector unresponsive after eraser→paint**: In `TilesetEditorController.selectAsset()`, call `setTool('paint')` when in eraser mode — auto-switch on tile select.

2. **Auto-switch to paint on tile select**: Same fix — `selectAsset()` always sets tool to 'paint'.

3. **Eraser highlights current grid cell**: Add `eraserPreview` rectangle (red-tinted border) in TilesetEditorController, visible only in eraser mode, follows cursor snapped to grid. Updated in `update()` loop.

---

## File Structure After Phase 1

```
src/
  main.ts                              (modified)
  gameObject/
    GameObject.ts                      (NEW)
    PlayerGameObject.ts                (NEW)
    TileGameObject.ts                  (NEW)
    gameObjectState.ts                 (NEW)
  editor/
    EditorOverlay.ts                   (NEW)
    EditorLeftPanel.ts                 (NEW)
    EditorToolbar.ts                   (NEW)
    TilesetEditorController.ts         (NEW)
    GameEditorController.ts            (NEW)
  debug/
    DevPanel.ts                        (modified)
  level/
    LevelBuilder.ts                    (unchanged)
    builderAssets.ts                   (unchanged)
    levelState.ts                      (unchanged — tiles stay here via bridge pattern)
  player/
    PlayerController.ts                (minor: import path for SerializedField)
    colliderState.ts                   (unchanged)
  scenes/
    BootScene.ts                       (unchanged)
    GameScene.ts                       (modified)
    SpriteEditorScene.ts               (unchanged)
    [LevelBuilderScene.ts]             (DELETED)
```

---

## Key Architectural Decisions

1. **Overlay, not Scene** — EditorOverlay is a plain class on GameScene, not a Phaser Scene. Eliminates duplicated world rendering, gives natural camera sharing, and allows direct interaction with real game objects.

2. **Bridge pattern for tiles** — Tiles stay in `levelState.ts`. TileGameObject is a thin wrapper. Avoids costly migration of potentially hundreds of tiles into the full GameObject system.

3. **Separate undo stacks per mode** — Tileset and Game Editor controllers each have their own stacks. Prevents confusing cross-mode undo behavior.

4. **Incremental migration** — Steps 5-6 extract logic while LevelBuilderScene still works. Step 8-9 cuts over to the overlay. This allows testing at each stage.

---

## Verification Plan

1. **After Steps 1-3:** Unit-verify that `PlayerGameObject.getSerializedFields()` returns the same 23 fields, and `TileGameObject` correctly reads/writes through levelState.
2. **After Step 4:** Open game, verify DevPanel renders text inputs instead of sliders, values are editable, increment/decrement buttons work.
3. **After Steps 5-6:** Verify tile editor works identically to before (same paint/erase/move behavior, undo/redo, layer management) but through the extracted controller classes.
4. **After Steps 8-9:** Full end-to-end test:
   - Press ESC → overlay appears on top of game world (dimmed)
   - Toggle dim with hotkey
   - Tileset mode: paint/erase/move tiles works as before
   - Switch to Game Editor mode: palette shows prefab types, hierarchy shows placed objects
   - Click player in scene → DevPanel shows player's 23 serialized fields
   - Drag player → position updates, spawn point changes
   - Click a tile → DevPanel shows collider toggle
   - Press ESC → overlay closes, physics resumes, player moves normally
   - Camera position preserved between editor open/close
5. **After Step 10:** Verify bug fixes — select tile auto-switches to paint, eraser shows grid cell highlight.
