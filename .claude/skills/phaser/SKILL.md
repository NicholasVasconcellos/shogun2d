---
name: phaser
description: This skill should be used when the user asks to build game features, add physics, create scenes, work with sprites, configure input, or perform any Phaser 3 game development task. Provides guidance for Phaser 3 (v3.87.0+) development with Context7 API verification.
version: 1.0.0
---

# Phaser 3 Development Guide

## Purpose

Guide Phaser 3 (v3.87.0+) game development tasks with verified API usage and project-aware conventions.

## API Verification Rules

- Use Context7 MCP (`resolve-library-id` then `query-docs`) to look up specific Phaser 3 APIs before writing code
- Never guess at method signatures — always verify against documentation
- Query narrowly: prefer "Phaser 3 arcade physics body" over "Phaser 3 docs"
- Target Phaser ^3.87.0 — do not use deprecated APIs from earlier versions
- If Context7 returns no results, state uncertainty explicitly rather than guessing

## Project Conventions

- **Physics engine:** Arcade (unless stated otherwise)
- **Language:** TypeScript with strict types
- **Build system:** Vite
- **Scene architecture:** Scenes live in `src/scenes/` — follow existing patterns (BootScene, GameScene, LevelBuilderScene, SpriteEditorScene)
- **Player logic:** `src/player/PlayerController.ts` handles player behavior; `src/player/colliderState.ts` manages collider state
- **Level system:** `src/level/` contains level building and state management

## Common Mistakes to Avoid

- Forgetting to add objects to physics groups
- Using `update()` logic in `create()` — keep frame-loop logic in `update()`
- Wrong texture key references — verify keys match what was loaded in `preload()`
- Using APIs removed or changed in 3.87 — always verify against Context7 if unsure
- Setting physics properties before the body exists — ensure `scene.physics.add.existing()` or group membership is established first
- Forgetting to call `this.physics.world.enable()` on manually created game objects
