import { PrefabDefinition, GameObject, SerializedField } from './GameObject';

/* ------------------------------------------------------------------ */
/*  Instance data                                                      */
/* ------------------------------------------------------------------ */

export interface GameObjectInstanceData {
  instanceId: string;
  prefabId: string;
  name: string;
  x: number;
  y: number;
  overrides: Map<string, unknown>;
  gameObject?: GameObject;
}

/* ------------------------------------------------------------------ */
/*  Module-level state                                                 */
/* ------------------------------------------------------------------ */

const prefabRegistry = new Map<string, PrefabDefinition>();
const instances = new Map<string, GameObjectInstanceData>();
let nextInstanceId = 1;

/* ------------------------------------------------------------------ */
/*  Prefab registry                                                    */
/* ------------------------------------------------------------------ */

export const registerPrefab = (prefab: PrefabDefinition): void => {
  prefabRegistry.set(prefab.id, prefab);
};

export const getPrefab = (id: string): PrefabDefinition | undefined =>
  prefabRegistry.get(id);

export const getAllPrefabs = (): PrefabDefinition[] =>
  Array.from(prefabRegistry.values());

/* ------------------------------------------------------------------ */
/*  Instance CRUD                                                      */
/* ------------------------------------------------------------------ */

export const createInstance = (
  prefabId: string,
  name: string,
  x: number,
  y: number,
): string => {
  const instanceId = `obj-${nextInstanceId++}`;
  instances.set(instanceId, {
    instanceId,
    prefabId,
    name,
    x,
    y,
    overrides: new Map(),
  });
  return instanceId;
};

export const deleteInstance = (id: string): void => {
  instances.delete(id);
};

export const updateInstance = (
  id: string,
  updates: Partial<Pick<GameObjectInstanceData, 'name' | 'x' | 'y' | 'gameObject'>>,
): void => {
  const inst = instances.get(id);
  if (!inst) return;
  if (updates.name !== undefined) inst.name = updates.name;
  if (updates.x !== undefined) inst.x = updates.x;
  if (updates.y !== undefined) inst.y = updates.y;
  if (updates.gameObject !== undefined) inst.gameObject = updates.gameObject;
};

export const getInstances = (): GameObjectInstanceData[] =>
  Array.from(instances.values());

export const getInstanceById = (id: string): GameObjectInstanceData | undefined =>
  instances.get(id);

export const getInstancesByPrefab = (prefabId: string): GameObjectInstanceData[] =>
  Array.from(instances.values()).filter((i) => i.prefabId === prefabId);

/* ------------------------------------------------------------------ */
/*  Override tracking                                                  */
/* ------------------------------------------------------------------ */

export const setOverride = (instanceId: string, field: string, value: unknown): void => {
  const inst = instances.get(instanceId);
  if (inst) inst.overrides.set(field, value);
};

export const clearOverride = (instanceId: string, field: string): void => {
  const inst = instances.get(instanceId);
  if (inst) inst.overrides.delete(field);
};

export const isOverridden = (instanceId: string, field: string): boolean => {
  const inst = instances.get(instanceId);
  return inst ? inst.overrides.has(field) : false;
};

export const getEffectiveValue = (instanceId: string, field: string): unknown => {
  const inst = instances.get(instanceId);
  if (!inst) return undefined;
  if (inst.overrides.has(field)) return inst.overrides.get(field);
  const prefab = prefabRegistry.get(inst.prefabId);
  return prefab ? prefab.defaults[field] : undefined;
};

/* ------------------------------------------------------------------ */
/*  Player prefab registration                                         */
/* ------------------------------------------------------------------ */

const PLAYER_FIELD_DESCRIPTORS: SerializedField[] = [
  { key: 'moveSpeed', label: 'Move Speed', value: 160, fieldType: 'number', min: 50, max: 500, step: 10, category: 'Horizontal' },
  { key: 'runMultiplier', label: 'Run Multiplier', value: 1.6, fieldType: 'number', min: 1, max: 3, step: 0.1, category: 'Horizontal' },
  { key: 'acceleration', label: 'Acceleration', value: 1200, fieldType: 'number', min: 100, max: 3000, step: 50, category: 'Horizontal' },
  { key: 'deceleration', label: 'Deceleration', value: 1600, fieldType: 'number', min: 100, max: 3000, step: 50, category: 'Horizontal' },
  { key: 'airAcceleration', label: 'Air Accel', value: 800, fieldType: 'number', min: 100, max: 2000, step: 50, category: 'Horizontal' },
  { key: 'airDeceleration', label: 'Air Decel', value: 400, fieldType: 'number', min: 100, max: 2000, step: 50, category: 'Horizontal' },

  { key: 'jumpForce', label: 'Jump Force', value: 340, fieldType: 'number', min: 100, max: 800, step: 10, category: 'Jump' },
  { key: 'jumpCutMultiplier', label: 'Jump Cut Mult', value: 0.4, fieldType: 'number', min: 0.1, max: 1, step: 0.05, category: 'Jump' },
  { key: 'coyoteTime', label: 'Coyote Time (ms)', value: 80, fieldType: 'number', min: 0, max: 300, step: 10, category: 'Jump' },
  { key: 'jumpBufferTime', label: 'Jump Buffer (ms)', value: 100, fieldType: 'number', min: 0, max: 300, step: 10, category: 'Jump' },
  { key: 'maxFallSpeed', label: 'Max Fall Speed', value: 450, fieldType: 'number', min: 100, max: 1000, step: 10, category: 'Jump' },
  { key: 'fallMultiplier', label: 'Fall Multiplier', value: 1.5, fieldType: 'number', min: 1, max: 4, step: 0.1, category: 'Jump' },

  { key: 'wallSlideSpeed', label: 'Wall Slide Speed', value: 60, fieldType: 'number', min: 10, max: 200, step: 5, category: 'Wall' },
  { key: 'wallJumpForce', label: 'Wall Jump Force', value: 300, fieldType: 'number', min: 100, max: 600, step: 10, category: 'Wall' },
  { key: 'wallJumpHorizontalForce', label: 'Wall Jump H-Force', value: 200, fieldType: 'number', min: 50, max: 500, step: 10, category: 'Wall' },
  { key: 'wallJumpLockTime', label: 'Wall Jump Lock (ms)', value: 200, fieldType: 'number', min: 50, max: 500, step: 10, category: 'Wall' },

  { key: 'dashSpeed', label: 'Dash Speed', value: 400, fieldType: 'number', min: 100, max: 800, step: 10, category: 'Dash' },
  { key: 'dashDuration', label: 'Dash Duration (ms)', value: 150, fieldType: 'number', min: 50, max: 500, step: 10, category: 'Dash' },
  { key: 'dashCooldown', label: 'Dash Cooldown (ms)', value: 600, fieldType: 'number', min: 100, max: 2000, step: 50, category: 'Dash' },

  { key: 'gravityScale', label: 'Gravity Scale', value: 1.0, fieldType: 'number', min: 0.1, max: 3, step: 0.1, category: 'Physics' },

  { key: 'spawnX', label: 'Spawn X', value: 160, fieldType: 'number', min: 0, max: 3200, step: 32, category: 'Spawn' },
  { key: 'spawnY', label: 'Spawn Y', value: 0, fieldType: 'number', min: 0, max: 960, step: 32, category: 'Spawn' },
];

const PLAYER_DEFAULTS: Record<string, unknown> = {};
for (const field of PLAYER_FIELD_DESCRIPTORS) {
  PLAYER_DEFAULTS[field.key] = field.value;
}

registerPrefab({
  id: 'player',
  type: 'player',
  label: 'Player',
  icon: '🥷',
  defaults: PLAYER_DEFAULTS,
  fieldDescriptors: PLAYER_FIELD_DESCRIPTORS,
});
