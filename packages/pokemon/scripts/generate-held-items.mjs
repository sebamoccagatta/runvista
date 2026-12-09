/* global URL, console, fetch, process, setTimeout */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/**
 * Lista curada de objetos equipables. Las claves son los slugs de PokeAPI.
 * Solo entran objetos que un Pokémon puede llevar equipado; el resto se descarta.
 */
const CURATED = {
  'Efecto en combate': [
    'leftovers',
    'black-sludge',
    'shell-bell',
    'life-orb',
    'expert-belt',
    'focus-sash',
    'choice-band',
    'choice-scarf',
    'choice-specs',
    'muscle-band',
    'wise-glasses',
    'scope-lens',
    'razor-claw',
    'kings-rock',
    'quick-claw',
    'wide-lens',
    'zoom-lens',
    'bright-powder',
    'lax-incense',
    'metronome',
    'big-root',
    'light-clay',
    'destiny-knot',
    'eject-button',
    'red-card',
    'safety-goggles',
    'assault-vest',
    'rocky-helmet',
    'sticky-barb',
    'toxic-orb',
    'flame-orb',
    'iron-ball',
    'lagging-tail',
    'mental-herb',
    'power-herb',
    'white-herb',
    'weakness-policy',
    'air-balloon',
    'shed-shell',
    'covert-cloak',
    'clear-amulet',
    'loaded-dice',
    'adamant-orb',
    'lustrous-orb',
    'griseous-orb',
    'soul-dew',
    'deep-sea-tooth',
    'deep-sea-scale',
    'thick-club',
    'light-ball',
  ],
  'Potenciador de tipo': [
    'charcoal',
    'mystic-water',
    'miracle-seed',
    'magnet',
    'never-melt-ice',
    'black-belt',
    'poison-barb',
    'soft-sand',
    'sharp-beak',
    'twisted-spoon',
    'silver-powder',
    'hard-stone',
    'spell-tag',
    'dragon-fang',
    'black-glasses',
    'silk-scarf',
    'metal-coat',
  ],
  Bayas: [
    'oran-berry',
    'sitrus-berry',
    'lum-berry',
    'leppa-berry',
    'cheri-berry',
    'chesto-berry',
    'pecha-berry',
    'rawst-berry',
    'aspear-berry',
    'persim-berry',
    'figy-berry',
    'wiki-berry',
    'mago-berry',
    'aguav-berry',
    'iapapa-berry',
    'liechi-berry',
    'ganlon-berry',
    'salac-berry',
    'petaya-berry',
    'apicot-berry',
    'starf-berry',
    'lansat-berry',
    'enigma-berry',
    'micle-berry',
    'custap-berry',
    'jaboca-berry',
    'rowap-berry',
  ],
  'Bayas de resistencia': [
    'occa-berry',
    'passho-berry',
    'wacan-berry',
    'rindo-berry',
    'yache-berry',
    'chople-berry',
    'kebia-berry',
    'shuca-berry',
    'coba-berry',
    'payapa-berry',
    'tanga-berry',
    'charti-berry',
    'kasib-berry',
    'haban-berry',
    'colbur-berry',
    'babiri-berry',
    'chilan-berry',
    'roseli-berry',
  ],
  'Piedras evolutivas': [
    'fire-stone',
    'water-stone',
    'thunder-stone',
    'leaf-stone',
    'moon-stone',
    'sun-stone',
    'shiny-stone',
    'dusk-stone',
    'dawn-stone',
    'ice-stone',
  ],
  Megapiedras: [
    'venusaurite',
    'charizardite-x',
    'charizardite-y',
    'blastoisinite',
    'alakazite',
    'gengarite',
    'gyaradosite',
    'aerodactylite',
    'mewtwonite-x',
    'mewtwonite-y',
    'scizorite',
    'tyranitarite',
    'blazikenite',
    'gardevoirite',
    'aggronite',
    'garchompite',
    'lucarionite',
    'latiasite',
    'latiosite',
  ],
  'Cristales Z': [
    'normalium-z--held',
    'firium-z--held',
    'waterium-z--held',
    'electrium-z--held',
    'grassium-z--held',
    'icium-z--held',
    'fightinium-z--held',
    'poisonium-z--held',
    'groundium-z--held',
    'flyinium-z--held',
    'psychium-z--held',
    'buginium-z--held',
    'rockium-z--held',
    'ghostium-z--held',
    'dragonium-z--held',
    'darkinium-z--held',
    'steelium-z--held',
    'fairium-z--held',
  ],
};

const output = fileURLToPath(new URL('../src/held-items-data.ts', import.meta.url));

const SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items';

const USER_AGENT = 'Runvista-Catalog-Generator/1.0';

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });

  if (!response.ok) {
    throw new Error(`PokeAPI returned HTTP ${response.status} for ${url}`);
  }

  return response.json();
}

async function spriteExists(key) {
  const response = await fetch(`${SPRITE_BASE}/${key}.png`, { method: 'HEAD' });

  return response.ok;
}

async function main() {
  console.log('Downloading held item names from PokeAPI...');

  const entries = [];
  const problems = [];

  for (const [category, keys] of Object.entries(CURATED)) {
    for (const key of keys) {
      try {
        const item = await fetchJson(`https://pokeapi.co/api/v2/item/${key}`);
        const spanish = item.names?.find((entry) => entry.language.name === 'es')?.name;

        if (!spanish) {
          problems.push(`${key}: sin nombre en español`);
          continue;
        }

        if (!(await spriteExists(key))) {
          problems.push(`${key}: sin sprite en ${SPRITE_BASE}`);
          continue;
        }

        entries.push({ key, name: spanish, category });
      } catch (error) {
        problems.push(`${key}: ${error.message}`);
      }

      // Pausa corta para no saturar PokeAPI.
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  if (problems.length > 0) {
    throw new Error(`Refusing to overwrite held item data:\n${problems.join('\n')}`);
  }

  const lines = entries.map(
    (entry) =>
      `  { key: ${JSON.stringify(entry.key)}, name: ${JSON.stringify(entry.name)}, category: ${JSON.stringify(entry.category)} },`,
  );

  const source = [
    '// Generated from PokéAPI.',
    '// Do not edit manually.',
    '// Run: node packages/pokemon/scripts/generate-held-items.mjs',
    '',
    'export const HELD_ITEMS_DATA = [',
    ...lines,
    '] as const;',
    '',
  ].join('\n');

  await writeFile(output, source, 'utf8');
  console.log(`Wrote ${entries.length} held items to ${output}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
