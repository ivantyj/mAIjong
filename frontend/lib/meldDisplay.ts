/** Keep the engine's sorted sequence intact. The middle tile shows what was claimed. */
export function displayTiles<T extends number | null>(meld: {
  type?: string;
  tiles: T[];
  called?: number | null;
}): T[] {
  const { type, tiles, called } = meld;
  if (type !== "CHI" || called == null || tiles.length !== 3) return tiles;
  const index = tiles.findIndex(tile => tile === called);
  if (index === 0) return [tiles[1], tiles[0], tiles[2]];
  if (index === 2) return [tiles[0], tiles[2], tiles[1]];
  return tiles;
}
