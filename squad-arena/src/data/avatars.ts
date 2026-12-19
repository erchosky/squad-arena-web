const heroes = {
  barbarian: 'Bárbaro', archerqueen: 'Reina arquera', barbarianking: 'Rey bárbaro',
  chicken: 'Gallina', colt: 'Colt', dynamike: 'Dynamike', goblin: 'Duende',
  greg: 'Greg', hogrider: 'Montapuercos', medic: 'Médico', primo: 'El Primo', witch: 'Bruja',
};

export const portraits = [
  ...['classic', 'baby'].flatMap(stage => Object.entries(heroes).map(([id, name]) => ({
    id: stage + '_' + id, name: stage === 'baby' ? name + ' bebé' : name,
  }))),
  { id: 'angry_tree', name: 'Árbol furioso' }, { id: 'kaiju', name: 'Kaiju' },
];

export function avatarId(value: unknown): string {
  return portraits.find(p => p.id === value)?.id ?? portraits[0].id;
}

export function portraitUrl(id: string): string {
  return '/local-assets/profile_pictures/' + id + '.png';
}
