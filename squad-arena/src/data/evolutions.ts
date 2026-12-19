import catalog from './evolutions.json' with { type: 'json' };

const variants: Record<string, readonly number[]> = catalog;

// Classic is the base rig. Some heroes stop at Super or Ultra.
export function evolutionModel(hero: string, level: number, fused = false): string | undefined {
  const id = fused && hero === 'barbarian' ? 'elitebarbarian' : hero;
  const levels = variants[id];
  if (!levels) return;
  for (let tier = Math.min(5, level); tier >= 1 && tier !== 2; tier--) {
    if (levels.includes(tier)) return `evo_${id}_${tier}`;
  }
}
