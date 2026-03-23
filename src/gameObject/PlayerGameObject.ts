import Phaser from 'phaser';
import { GameObject, SerializedField } from './GameObject';
import { PlayerController } from '../player/PlayerController';

/**
 * Concrete GameObject wrapping a PlayerController.
 * Delegates field access to the PlayerController instance and
 * treats spawnX/spawnY as the authoritative x/y position.
 */
export class PlayerGameObject extends GameObject {
  private _playerController: PlayerController;

  constructor(id: string, name: string, playerController: PlayerController) {
    super(id, 'player', name, playerController.config.spawnX, playerController.config.spawnY);
    this._playerController = playerController;
  }

  get playerController(): PlayerController {
    return this._playerController;
  }

  getSerializedFields(): SerializedField[] {
    return this._playerController.getSerializedFields();
  }

  setFieldValue(key: string, value: unknown): void {
    this._playerController.setConfigValue(key, value as number);
    // Keep x/y in sync with spawn position
    if (key === 'spawnX') this.x = value as number;
    if (key === 'spawnY') this.y = value as number;
  }

  createSceneRepresentation(_scene: Phaser.Scene): void {
    // No-op — player sprite is managed by GameScene
  }

  destroySceneRepresentation(): void {
    // No-op — player lifecycle is managed by GameScene
  }
}
