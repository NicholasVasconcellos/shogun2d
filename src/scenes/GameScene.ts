import Phaser from 'phaser';
import { PlayerController } from '../player/PlayerController';
import { DevPanel } from '../debug/DevPanel';
import { getBuilderAssetById } from '../level/builderAssets';
import { LevelBuilder } from '../level/LevelBuilder';
import { getLayers, getLevelTiles } from '../level/levelState';

export class GameScene extends Phaser.Scene {
  private player!: PlayerController;
  private devPanel!: DevPanel;
  private level!: LevelBuilder;
  private devMode = true;
  private showColliderOverlays = false;
  private colliderOverlays: Phaser.GameObjects.Rectangle[] = [];
  private playerColliderOverlay?: Phaser.GameObjects.Shape;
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
    if (this.devMode) {
      this.playerColliderOverlay = this.createPlayerOverlay();
      this.updateColliderOverlayPositions();
    }

    // Collisions
    this.physics.add.collider(this.player.sprite, this.level.platforms);
    this.physics.add.collider(this.player.sprite, this.level.walls);

    // Camera
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.WORLD_WIDTH, this.level.WORLD_HEIGHT);
    cam.startFollow(this.player.sprite, true, 0.08, 0.08);
    cam.setDeadzone(80, 60);
    cam.setZoom(1);

    // Dev panel
    if (this.devMode) {
      this.devPanel = new DevPanel(this.player, () => {
        this.openLevelBuilder();
      }, () => {
        this.scene.start('SpriteEditor');
      }, {
        viewColliders: this.showColliderOverlays,
        onViewCollidersChange: (enabled) => this.setColliderOverlayVisibility(enabled),
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        this.destroyColliderOverlays();
        this.devPanel.destroy();
      });

      this.input.keyboard?.addKey('F2').on('down', () => {
        this.setColliderOverlayVisibility(!this.showColliderOverlays);
      });
    }

    // Respawn if fallen
    this.input.keyboard?.addKey('R').on('down', () => {
      this.player.sprite.setPosition(this.player.config.spawnX, this.player.config.spawnY);
      (this.player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    });

    this.input.keyboard?.addKey('F3').on('down', () => {
      this.openLevelBuilder();
    });

    this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', () => {
      this.openLevelBuilder();
    });

    this.input.keyboard?.addKey('F4').on('down', () => {
      this.scene.start('SpriteEditor');
    });

    // On wake: rebuild tiles (level may have changed in editor), resume physics
    this.events.on(Phaser.Scenes.Events.WAKE, () => {
      this.rebuildPlacedTiles();
      this.physics.resume();
    });
  }

  update(_time: number, delta: number): void {
    this.player.update(delta);

    // Respawn on fall
    if (this.player.sprite.y > this.level.WORLD_HEIGHT + 100) {
      this.player.sprite.setPosition(this.player.config.spawnX, this.player.config.spawnY);
      (this.player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    }

    if (this.devMode) {
      this.updateColliderOverlayPositions();
      this.devPanel.update();
    }
  }

  private openLevelBuilder(): void {
    this.physics.pause();
    (this.player.sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    this.scene.sleep();
    this.scene.launch('LevelBuilder', {
      playerX: this.player.sprite.x,
      playerY: this.player.sprite.y,
      playerFlipX: this.player.sprite.flipX,
      playerAnim: this.player.sprite.anims.currentAnim?.key,
    });
  }

  private rebuildPlacedTiles(): void {
    // Destroy old tile sprites and platform physics bodies
    this.tileSprites.forEach((s) => s.destroy());
    this.tileSprites = [];
    this.level.platforms.clear(true, true);

    // Destroy old collider overlays (rebuilt below)
    this.destroyColliderOverlays();
    if (this.devMode && this.playerColliderOverlay === undefined) {
      this.playerColliderOverlay = this.createPlayerOverlay();
    }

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

      if (this.devMode) {
        const overlay = this.createColliderOverlay(tile.x, tile.y, tile.colliderWidth, tile.colliderHeight, sprite.depth + 1);
        this.colliderOverlays.push(overlay);
      }
    });
  }

  private createColliderOverlay(
    x: number,
    y: number,
    width: number,
    height: number,
    depth: number
  ): Phaser.GameObjects.Rectangle {
    return this.add.rectangle(x, y, width, height, 0x19c37d, 0.18)
      .setStrokeStyle(2, 0x19c37d, 1)
      .setDepth(depth)
      .setVisible(this.showColliderOverlays);
  }

  private createPlayerOverlay(): Phaser.GameObjects.Shape {
    const body = this.getPlayerBody();
    const depth = this.player.sprite.depth + 1;
    if (body.isCircle) {
      return this.add.circle(body.center.x, body.center.y, body.halfWidth, 0x19c37d, 0.18)
        .setStrokeStyle(2, 0x19c37d, 1)
        .setDepth(depth)
        .setVisible(this.showColliderOverlays);
    }
    return this.createColliderOverlay(body.center.x, body.center.y, body.width, body.height, depth);
  }

  private updateColliderOverlayPositions(): void {
    const playerBody = this.getPlayerBody();
    if (!this.playerColliderOverlay) {
      return;
    }

    this.playerColliderOverlay.setPosition(playerBody.center.x, playerBody.center.y);
    if (playerBody.isCircle) {
      (this.playerColliderOverlay as Phaser.GameObjects.Arc).setRadius(playerBody.halfWidth);
    } else {
      (this.playerColliderOverlay as Phaser.GameObjects.Rectangle).setSize(playerBody.width, playerBody.height);
      (this.playerColliderOverlay as Phaser.GameObjects.Rectangle).setDisplaySize(playerBody.width, playerBody.height);
    }
  }

  private getPlayerBody(): Phaser.Physics.Arcade.Body {
    return this.player.sprite.body as Phaser.Physics.Arcade.Body;
  }

  private setColliderOverlayVisibility(enabled: boolean): void {
    this.showColliderOverlays = enabled;
    this.colliderOverlays.forEach((overlay) => overlay.setVisible(enabled));
    this.playerColliderOverlay?.setVisible(enabled);
    this.devPanel?.setViewCollidersEnabled(enabled);
  }

  private destroyColliderOverlays(): void {
    this.colliderOverlays.forEach((overlay) => overlay.destroy());
    this.colliderOverlays = [];
    this.playerColliderOverlay?.destroy();
    this.playerColliderOverlay = undefined;
  }
}
