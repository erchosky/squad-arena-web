import catalog from './outfits.json' with { type: 'json' };

export const outfitsFor = (hero: string) => catalog.filter(item => item.hero === hero);
export const outfitPortrait = (alias: string) => `/local-converted/ui/outfits/${alias}.webp`;

// Only known model aliases belonging to this hero may reach the asset loader.
export function readOutfits(raw: unknown): Record<string, string> {
  const valid: Record<string, string> = {};
  if (raw && typeof raw === 'object') {
    for (const { hero, alias } of catalog) {
      if ((raw as Record<string, unknown>)[hero] === alias) valid[hero] = alias;
    }
  }
  return valid;
}
