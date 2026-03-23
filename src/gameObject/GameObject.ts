import Phaser from 'phaser';

/** Serialized field descriptor — extended from PlayerController's original with fieldType discriminator */
export interface SerializedField {
  key: string;
  label: string;
  value: number | boolean | string;
  fieldType: 'number' | 'boolean' | 'string';
  min?: number;
  max?: number;
  step?: number;
  category: string;
}

/** Prefab template definition */
export interface PrefabDefinition {
  id: string;
  type: string;
  label: string;
  icon: string;
  defaults: Record<string, unknown>;
  fieldDescriptors: SerializedField[];
}

/** Abstract base class for all game objects */
export abstract class GameObject {
  id: string;
  prefabId: string;
  name: string;
  x: number;
  y: number;
  overrides: Map<string, unknown>;

  constructor(id: string, prefabId: string, name: string, x: number, y: number) {
    this.id = id;
    this.prefabId = prefabId;
    this.name = name;
    this.x = x;
    this.y = y;
    this.overrides = new Map();
  }

  abstract getSerializedFields(): SerializedField[];
  abstract setFieldValue(key: string, value: unknown): void;
  abstract createSceneRepresentation(scene: Phaser.Scene): void;
  abstract destroySceneRepresentation(): void;
}
