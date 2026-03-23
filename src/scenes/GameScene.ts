import Phaser from 'phaser';
import { PlayerController } from '../player/PlayerController';
import { DevPanel } from '../debug/DevPanel';
import { getBuilderAssetById } from '../level/builderAssets';
import { LevelBuilder } from '../level/LevelBuilder';
import { getLayers, getLevelTiles } from '../level/levelState';
import { EditorOverlay } from '../editor/EditorOverlay';
import { PlayerGameObject } from '../gameObject/PlayerGameObject';
import { createInstance, updateInstance } from '../gameObject/gameObjectState';

export class GameScene extends Phaser.Scene {
  private player!: PlayerController;
  private devPanel!: DevPanel;
  private level!: LevelBuilder;
  private editorOverlay!: EditorOverlay;
  private devMode = true;
  private showColliders = false;
  private tileSprites: Phaser.GameObjects.Image[] = [];

  constructor() {
    super({ key: 'Game' });
  }

  create(): void {
    // Build level
    this.level = new LevelBuilder(this);
    this.level.build();
    this.buildPlacedTiles();

    // Spawn player
    const spawnX = 160;
    const spawnY = 160;
    this.player = new PlayerController(this, spawnX, spawnY);
    // Collisions
    this.physics.add.collider(this.player.sprite, this.level.platforms);
    this.physics.add.collider(this.player.sprite, this.level.walls);

    // Camera
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.WORLD_WIDTH, this.level.WORLD_HEIGHT);
    cam.startFollow(this.player.sprite, true, 0.08, 0.08);
    cam.setDeadzone(80, 60);
    cam.setZoom(1);

    // Register player as a PlayerGameObject in the state store
    const playerGameObject = new PlayerGameObject('player-1', 'Player', this.player);
    const playerInstanceId = createInstance('player', 'Player', spawnX, spawnY);
    updateInstance(playerInstanceId, { gameObject: playerGameObject });

    // Dev panel
    if (this.devMode) {
      this.devPanel = new DevPanel(() => {
        this.editorOverlay.toggle();
      }, () => {
        this.scene.start('SpriteEditor');
      }, {
        viewColliders: this.showColliders,
        onViewCollidersChange: (enabled) => this.setColliderVisibility(enabled),
      });

      // Wire player fields to DevPanel
      this.devPanel.setTarget(
        this.player.getSerializedFields(),
        (key, value) => this.player.setConfigValue(key, value as number),
        {
          playerUpdate: () => {
            const body = this.player.sprite.body as Phaser.Physics.Arcade.Body;
            const fps = Math.round(this.player.scene.game.loop.actualFps);
            const grounded = body.blocked.down || body.touching.down;
            const wall = body.blocked.left || body.blocked.right;
            const states: string[] = [];
            if (grounded) states.push('GND');
            if (wall) states.push('WALL');
            if (body.velocity.y < 0) states.push('JUMP');
            if (body.velocity.y > 10 && !grounded) states.push('FALL');
            return {
              fps,
              x: Math.round(this.player.sprite.x),
              y: Math.round(this.player.sprite.y),
              vx: Math.round(body.velocity.x),
              vy: Math.round(body.velocity.y),
              state: states.join(' | '),
            };
          },
        }
      );

      // Create editor overlay
      this.editorOverlay = new EditorOverlay(this, this.devPanel);

      this.physics.world.drawDebug = false;
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        this.devPanel.destroy();
      });

      this.input.keyboard?.addKey('F2').on('down', () => {
        this.setColliderVisibility(!this.showColliders);
      });
    }

    // Respawn if fallen
    this.input.keyboard?.addKey('R').on('down', () => {
      this.player.sprite.setPosition(this.player.config.spawnX, this.player.config.spawnY);
      (this.player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    });

    this.input.keyboard?.addKey('F3').on('down', () => {
      this.editorOverlay.toggle();
    });

    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', () => {
      this.editorOverlay.toggle();
    });

    this.input.keyboard?.addKey('F4').on('down', () => {
      this.scene.start('SpriteEditor');
    });

  }

  update(_time: number, delta: number): void {
    if (this.editorOverlay?.isOpen) {
      this.editorOverlay.update(delta);
      return;
    }

    this.player.update(delta);

    // Respawn on fall
    if (this.player.sprite.y > this.level.WORLD_HEIGHT + 100) {
      this.player.sprite.setPosition(this.player.config.spawnX, this.player.config.spawnY);
      (this.player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    }

    if (this.devMode) {
      this.devPanel.update();
    }
  }

  rebuildPlacedTiles(): void {
    // Destroy old tile sprites and platform physics bodies
    this.tileSprites.forEach((s) => s.destroy());
    this.tileSprites = [];
    this.level.platforms.clear(true, true);

    this.buildPlacedTiles();
  }

  private buildPlacedTiles(): void {
    const layers = getLayers();
    const layerMap = new Map(layers.map((l) => [l.id, l]));

    getLevelTiles().forEach((tile) => {
      const asset = getBuilderAssetById(tile.assetId);
      const layer = layerMap.get(tile.layerId);
      const layerDepth = layer ? layer.order * 10 + 10 : 10;

      const sprite = this.add.image(tile.x, tile.y, asset.texture, asset.frame)
        .setScale(asset.scale)
        .setDepth(layerDepth);
      this.tileSprites.push(sprite);

      // Effective collision = layer collision AND tile collision
      const hasCollision = (layer?.collisionEnabled ?? true) && tile.collisionEnabled;
      if (hasCollision) {
        const physicsSprite = this.level.platforms.create(tile.x, tile.y, undefined) as Phaser.Physics.Arcade.Sprite;
        physicsSprite.setVisible(false);
        const body = physicsSprite.body as Phaser.Physics.Arcade.StaticBody;
        body.setSize(tile.colliderWidth, tile.colliderHeight);
        body.setOffset(-tile.colliderWidth / 2, -tile.colliderHeight / 2);
      }

    });
  }

  private setColliderVisibility(enabled: boolean): void {
    this.showColliders = enabled;
    this.physics.world.drawDebug = enabled;
    if (!enabled) {
      this.physics.world.debugGraphic.clear();
    }
    this.devPanel?.setViewCollidersEnabled(enabled);
  }
}
