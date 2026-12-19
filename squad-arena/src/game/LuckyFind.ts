import rules from '../data/battleRules.json' with { type: 'json' };
import type { Squad } from './SquadSystem';

// mega_chances.csv supplies 10 rows and 19 columns, but no client code for
// selecting them. Use gem rank and recruit equivalents (a fusion counts as 3).
export function luckyOdds(seconds: number, rank: number, strength: number): number {
  const { curve, full, odds } = rules;
  if (rank <= 1 || strength < 1 || strength > odds[0].length) return 0;
  let percent = curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [at, next] = curve[i];
    const start = curve[i - 1][0];
    if (seconds < at) {
      percent += (next - percent) * Math.max(0, Math.floor(seconds) - start) / (at - start);
      break;
    }
    percent = next;
  }
  // The supplied row 7 contains 78000, above the full-odds denominator.
  const base = Math.min(full, odds[Math.min(rank, odds.length) - 1][strength - 1]);
  return Math.min(1, base / full * percent / 100);
}

export class LuckyFind {
  private readonly tickets = new Map<Squad, boolean>();
  private readonly nextRoll = new Map<Squad, number>();
  wins = 0;

  reset(): void {
    this.tickets.clear();
    this.nextRoll.clear();
    this.wins = 0;
  }

  // One decision per purchase. Leaving, switching chests or changing the
  // three cards cannot buy another chance. A real fusion key takes priority.
  check(sq: Squad, squads: Squad[], seconds: number, rng: () => number): boolean {
    if (sq.fusionKeys || seconds < (this.nextRoll.get(sq) ?? 0)) return false;
    const cached = this.tickets.get(sq);
    if (cached !== undefined) return cached;
    if (seconds < rules.curve[1][0] + 1) return false;
    let rank = 1;
    for (const other of squads) if (other.alive && other.gems > sq.gems) rank++;
    const strength = sq.units.reduce((n, unit) => n + (unit.fused ? 3 : 1), 0);
    const odds = luckyOdds(seconds, rank, strength);
    const won = odds > 0 && rng() < odds;
    this.tickets.set(sq, won);
    return won;
  }

  spend(sq: Squad, seconds: number, won: boolean): void {
    this.tickets.delete(sq);
    if (!won) return;
    if (sq.isPlayer) this.wins++;
    this.nextRoll.set(sq, seconds + 40);
  }
}
