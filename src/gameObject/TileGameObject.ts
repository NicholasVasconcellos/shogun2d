import Phaser from 'phaser';
import { GameObject, SerializedField } from './GameObject';
import { PlacedTileData, updateLevelTile } from '../level/levelState';

/** Concrete GameObject wrapping a PlacedTileData from levelState */
export class TileGameObject extends GameObject {
  private tileData: PlacedTileData;

  constructor(tileData: PlacedTileData) {
    super(tileData.id, 'tile', `Tile ${tileData.id}`, tileData.x, tileData.y);
    this.tileData = tileData;
  }

  get tileRef(): PlacedTileData {
    return this.tileData;
  }

  /** Sync x/y from tileData so consumers always get current position */
  syncPosition(): void {
    this.x = this.tileData.x;
    this.y = this.tileData.y;
  }

  getSerializedFields(): SerializedField[] {
    this.syncPosition();
    return [
      {
        key: 'collisionEnabled',
        label: 'Collision Enabled',
        value: this.tileData.collisionEnabled,
        fieldType: 'boolean',
        category: 'Tile',
      },
      {
        key: 'colliderWidth',
        label: 'Collider Width',
        value: this.tileData.colliderWidth,
        fieldType: 'number',
        min: 4,
        max: 64,
        step: 1,
        category: 'Tile',
      },
      {
        key: 'colliderHeight',
        label: 'Collider Height',
        value: this.tileData.colliderHeight,
        fieldType: 'number',
        min: 4,
        max: 64,
        step: 1,
        category: 'Tile',
      },
    ];
  }

  setFieldValue(key: string, value: unknown): void {
    updateLevelTile(this.id, { [key]: value });
    // Keep local tileData in sync
    if (key in this.tileData) {
      (this.tileData as unknown as Record<string, unknown>)[key] = value;
    }
    this.syncPosition();
  }

  createSceneRepresentation(_scene: Phaser.Scene): void {
    // no-op — tiles have their own sprite management in the editor
  }

  destroySceneRepresentation(): void {
    // no-op
  }
}
