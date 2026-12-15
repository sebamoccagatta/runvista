import { getGameBadges } from '@runvista/pokemon/badges';
import type { PokemonCardData } from '@runvista/ui';

import { getPokemonSpriteUrls } from '../../runs/pokemon/pokemon-sprites';

// Datos de demostración: ninguno corresponde a una partida real de un usuario.
const sprite = (speciesId: number) => getPokemonSpriteUrls(speciesId)[0];

export const bulbasaur: PokemonCardData = {
  id: 1,
  species: 'Bulbasaur',
  nickname: 'Verdín',
  level: 24,
  types: ['grass', 'poison'],
  imageUrl: sprite(1),
};

export const charizard: PokemonCardData = {
  id: 6,
  species: 'Charizard',
  nickname: 'Ignis',
  level: 42,
  types: ['fire', 'flying'],
  imageUrl: sprite(6),
};

export const pikachu: PokemonCardData = {
  id: 25,
  species: 'Pikachu',
  nickname: 'Chispa',
  level: 18,
  types: ['electric'],
  imageUrl: sprite(25),
};

export const pidgey: PokemonCardData = {
  id: 16,
  species: 'Pidgey',
  nickname: 'Pipo',
  level: 9,
  types: ['normal', 'flying'],
  imageUrl: sprite(16),
};

export const heroTeam: readonly PokemonCardData[] = [bulbasaur, charizard, pikachu];

// Los tres estados reales que distingue la interfaz: activo, debilitado y fallecido.
export const stateTeam: readonly PokemonCardData[] = [
  bulbasaur,
  charizard,
  { ...pikachu, condition: 'fainted' },
  { ...pidgey, condition: 'deceased' },
];

export const leveledUpCharizard: PokemonCardData = { ...charizard, level: charizard.level + 1 };

export const demoBadges = getGameBadges('red').slice(0, 8);
export const demoEarnedBadges = 3;

export const spriteUrl = sprite;
