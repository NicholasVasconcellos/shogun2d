export interface PlacedTileData {
  id: string;
  assetId: string;
  x: number;
  y: number;
  colliderWidth: number;
  colliderHeight: number;
  layerId: string;
  collisionEnabled: boolean;
}

export interface LayerData {
  id: string;
  name: string;
  order: number;
  visible: boolean;
  collisionEnabled: boolean;
}

interface LevelState {
  tiles: PlacedTileData[];
  layers: LayerData[];
}

const DEFAULT_LAYER: LayerData = {
  id: 'layer-1',
  name: 'Default',
  order: 0,
  visible: true,
  collisionEnabled: true,
};

const levelState: LevelState = {
  tiles: [],
  layers: [{ ...DEFAULT_LAYER }],
};

let nextTileId = 1;
let nextLayerId = 2;

const cloneTile = (tile: PlacedTileData): PlacedTileData => ({ ...tile });

export const getLevelTiles = (): PlacedTileData[] => levelState.tiles.map(cloneTile);

export const createLevelTile = (
  tile: Omit<PlacedTileData, 'id'>
): PlacedTileData => {
  const createdTile: PlacedTileData = {
    id: `tile-${nextTileId++}`,
    ...tile,
  };

  levelState.tiles = [...levelState.tiles, createdTile];
  return cloneTile(createdTile);
};

export const updateLevelTile = (
  id: string,
  updates: Partial<Omit<PlacedTileData, 'id'>>
): void => {
  levelState.tiles = levelState.tiles.map((tile) => (
    tile.id === id ? { ...tile, ...updates } : tile
  ));
};

export const deleteLevelTile = (id: string): void => {
  levelState.tiles = levelState.tiles.filter((tile) => tile.id !== id);
};

export const restoreLevelTile = (tile: PlacedTileData): void => {
  levelState.tiles = [...levelState.tiles, { ...tile }];
};

/* ------------------------------------------------------------------ */
/*  Layer CRUD                                                         */
/* ------------------------------------------------------------------ */

export const getLayers = (): LayerData[] =>
  levelState.layers.map((l) => ({ ...l }));

export const createLayer = (name: string): LayerData => {
  const maxOrder = levelState.layers.reduce((m, l) => Math.max(m, l.order), -1);
  const layer: LayerData = {
    id: `layer-${nextLayerId++}`,
    name,
    order: maxOrder + 1,
    visible: true,
    collisionEnabled: true,
  };
  levelState.layers = [...levelState.layers, layer];
  return { ...layer };
};

export const deleteLayer = (id: string): void => {
  levelState.layers = levelState.layers.filter((l) => l.id !== id);
  levelState.tiles = levelState.tiles.filter((t) => t.layerId !== id);
};

export const updateLayer = (
  id: string,
  updates: Partial<Omit<LayerData, 'id'>>
): void => {
  levelState.layers = levelState.layers.map((l) =>
    l.id === id ? { ...l, ...updates } : l
  );
};

export const restoreLayer = (layer: LayerData): void => {
  levelState.layers = [...levelState.layers, { ...layer }];
};

export const getLayerById = (id: string): LayerData | undefined =>
  levelState.layers.find((l) => l.id === id);
