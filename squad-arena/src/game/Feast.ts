export const FOODS = ['pancakes', 'candy', 'pumpkin'] as const;
export type Food = typeof FOODS[number];
export const isFood = (kind: string): kind is Food => FOODS.some(item => item === kind);
export const foodIcon = (item: Food) => '/local-converted/ui/' + (item === 'pancakes' ? 'mod_feast' : item) + '.png';
