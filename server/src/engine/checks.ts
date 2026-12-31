import type { SkillKey, Stats } from '@wax-museum/shared';

export function rollTwoDice(random: () => number) {
  return Math.floor(random() * 6) + Math.floor(random() * 6) + 2;
}

export function roundPoints(stats: Stats, hp: number, san: number, danger: number) {
  const avg = (stats.physique + stats.mind + stats.empathy) / 3;
  const base = avg >= 4 ? 4 : avg <= 2 ? 2 : 3;
  return Math.max(2, base - Number(hp <= 1) - Number(san <= 1) - Number(danger >= 6));
}

export function skillCheck(stats: Stats, skill: SkillKey, difficulty: number, bonus: number, danger: number, random: () => number) {
  const roll = Math.floor(random() * 100);
  const score = stats[skill] * 15 + bonus - danger * 5 + roll;
  const tier = score >= difficulty ? 'success' : score >= difficulty - 15 ? 'cost' : 'fail';
  return { tier, skill, difficulty, roll, score } as const;
}
