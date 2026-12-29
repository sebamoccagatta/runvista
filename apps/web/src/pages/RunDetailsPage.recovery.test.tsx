/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '../App';
import { createDefaultOverlayLayout } from '../runs/overlays/overlay.api';
import { closeSession, confirmSessionUser } from '../runs/recovery/pending-creates';

vi.mock('../components/AuthControls', () => ({ AuthControls: () => null }));

const id = '550e8400-e29b-41d4-a716-446655440000';
const at = '2026-12-20T15:00:00.000Z';
const base = `/app/runs/${id}`;

/**
 * Transporte simulado con estado: aplica la escritura (o no) y después entrega, pierde o demora la
 * respuesta. Reproduce lo que ve el navegador; no prueba nada sobre PostgreSQL.
 */
interface Server {
  pokemon: Record<string, unknown>[];
  badge: boolean;
  version: number;
  title: string;
  gameId: string;
  overlayName: string;
  obsToken: string | null;
  /** Rutas de lectura que fallan por la red. */
  unreachable: RegExp | null;
  /** Qué pasa con la próxima escritura. */
  write: { saved: boolean; answer: 'lost' | 'ok' | 'rejected' };
  /** Si está, la respuesta de la escritura espera a que se resuelva. */
  gate: Promise<void> | null;
  writes: string[];
}

let server: Server;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function makePokemon(pokemonId: string) {
  return {
    id: pokemonId,
    runId: id,
    speciesId: 25,
    pokemonId: null,
    nickname: 'Chispa',
    level: 5,
    isShiny: false,
    status: 'TEAM',
    teamSlot: 1,
    createdAt: at,
    updatedAt: at,
  };
}

const badge = () => ({
  key: 'kanto-boulder',
  region: 'kanto',
  name: 'Medalla Roca',
  leader: 'Brock',
  colors: { primary: '#9e8f7a', secondary: '#5d4b3a' },
  imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
  levelCap: 14,
  obtained: server.badge,
  obtainedAt: server.badge ? at : null,
});

const currentRun = () => ({
  id,
  title: server.title,
  description: null,
  status: 'ACTIVE',
  role: 'OWNER',
  createdAt: at,
  updatedAt: at,
});

const configuration = () => ({
  configuration: {
    runId: id,
    gameId: server.gameId,
    challengeType: 'NORMAL',
    levelCapIncrease: 0,
    createdAt: at,
    updatedAt: at,
  },
});

const overlay = () => ({
  id: 'diseño',
  runId: id,
  name: server.overlayName,
  layout: createDefaultOverlayLayout(),
  createdAt: at,
  updatedAt: at,
});

const publication = () => ({ publication: { version: server.version, publishedAt: at } });

function read(path: string): Response {
  if (path.endsWith('/pokemon')) return json({ pokemon: server.pokemon });
  if (path.endsWith('/publication')) return json(publication());
  if (path.endsWith('/badges')) {
    return json({ configured: true, gameId: 'red', levelCapIncrease: 0, badges: [badge()] });
  }
  if (path.endsWith('/configuration')) return json(configuration());
  if (path.endsWith('/overlays')) return json({ overlays: [overlay()] });
  if (path.endsWith('/obs-access')) {
    return json({ token: server.obsToken, hasLegacyAccess: false });
  }

  return json(currentRun());
}

/** Aplica la escritura y devuelve la respuesta que tendría si no se perdiera. */
function apply(path: string, body: Record<string, unknown>): Response {
  if (path.endsWith('/move')) {
    server.pokemon = server.pokemon.map((item) => ({ ...item, teamSlot: null, ...body }));

    return json({ pokemon: server.pokemon[0] });
  }

  if (path.endsWith('/publish')) {
    server.version += 1;

    return json(publication());
  }

  if (path.includes('/badges/')) {
    server.badge = body.obtained === true;

    return json({ obtainedAt: server.badge ? at : null });
  }

  if (path.endsWith('/pokemon')) {
    const created = { ...makePokemon(String(body.id)), ...body, teamSlot: null };

    server.pokemon = [...server.pokemon, created];

    return json({ pokemon: created }, 201);
  }

  if (path.endsWith('/configuration')) {
    server.gameId = String(body.gameId);

    return json(configuration());
  }

  if (path.endsWith('/obs-access')) {
    server.obsToken = 'b'.repeat(64);

    return json({ token: server.obsToken }, 201);
  }

  if (path.includes('/overlays/')) {
    server.overlayName = String(body.name);

    return json({ overlay: overlay() });
  }

  server.title = String(body.title);

  return json(currentRun());
}

async function transport(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const path = String(input);
  const method = init.method ?? 'GET';

  if (method === 'GET') {
    if (server.unreachable?.test(path)) {
      throw new TypeError('Failed to fetch');
    }

    return read(path);
  }

  const { saved, answer } = server.write;
  const { gate } = server;

  server.writes.push(`${method} ${path}`);
  await gate;

  const response = saved ? apply(path, JSON.parse(String(init.body ?? '{}'))) : json({});

  if (answer === 'lost') {
    throw new TypeError('Failed to fetch');
  }

  return answer === 'rejected' ? json({ error: 'DATABASE_BUSY' }, 503) : response;
}

/** Retiene la respuesta de la próxima escritura hasta llamar a la función devuelta. */
function holdWrite(): () => Promise<void> {
  let release = () => {};

  server.gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  return () =>
    act(async () => {
      release();
      server.gate = null;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 1;
  addEventListener() {}
  close() {}
}

function Probe() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  return (
    <>
      <output data-testid="url">{pathname + search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Atrás del navegador
      </button>
    </>
  );
}

const open = (...paths: string[]) =>
  render(
    <MemoryRouter initialEntries={paths.map((path) => `${base}${path}`)}>
      <App />
      <Probe />
    </MemoryRouter>,
  );

const url = () => screen.getByTestId('url').textContent;
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const find = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const mover = () => screen.findByRole<HTMLSelectElement>('combobox', { name: 'Mover Chispa' });

async function visit(section: string) {
  // La navegación lateral va primero; la inferior repite los destinos.
  fireEvent.click(screen.getAllByRole('link', { name: section })[0]!);
  await screen.findByRole('heading', {
    level: 1,
    name: section === 'Resumen' ? server.title : section,
  });
}

async function moveToBox() {
  fireEvent.change(await mover(), { target: { value: 'BOX' } });
}

beforeEach(() => {
  closeSession();
  confirmSessionUser('11111111-1111-4111-8111-111111111111');
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn(transport));

  server = {
    pokemon: [makePokemon('uno')],
    badge: false,
    version: 3,
    title: 'Pokémon Y',
    gameId: 'red',
    overlayName: 'Gameplay',
    obsToken: null,
    unreachable: null,
    write: { saved: true, answer: 'lost' },
    gate: null,
    writes: [],
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('respuesta perdida, sin salir de la sección', () => {
  it('shows a move that was saved, without claiming that it failed nor sending it again', async () => {
    open('/pokemon');
    await moveToBox();

    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
    expect(screen.queryByText(/No pudimos completar la operación/)).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Mover Chispa' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Caja 1' })).toBeDefined();
    expect(server.writes).toHaveLength(1);
  });

  it('shows a move that was not saved as it is, and lets the person repeat it', async () => {
    server.write.saved = false;
    open('/pokemon');
    await moveToBox();

    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
    expect((await mover()).disabled).toBe(false);
    expect(server.writes).toHaveLength(1);

    server.write = { saved: true, answer: 'ok' };
    await moveToBox();
    await screen.findByRole('tab', { name: 'Caja 1' });
    expect(server.writes).toHaveLength(2);
  });

  it('keeps DATABASE_BUSY as a rejection', async () => {
    server.write = { saved: false, answer: 'rejected' };
    open('/pokemon');
    await moveToBox();

    expect(await screen.findByText(/no se guardó nada/)).toBeDefined();
    expect((await mover()).disabled).toBe(false);
  });
});

describe('salir de la sección con un resultado desconocido', () => {
  it('does not allow another move until the list is read again', async () => {
    open('/pokemon');
    await mover();
    server.unreachable = /\/pokemon$/;
    server.write.saved = false;
    await moveToBox();
    await find('Volver a consultar');

    await visit('Progreso');
    await visit('Pokémon');

    expect(
      await screen.findByText('No pudimos completar la operación. Intentá nuevamente.'),
    ).toBeDefined();
    expect(screen.queryByRole('combobox', { name: 'Mover Chispa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registrar Pokémon' })).toBeNull();

    server.unreachable = null;
    fireEvent.click(button('Reintentar'));
    expect((await mover()).disabled).toBe(true);
    expect(button('Registrar Pokémon').disabled).toBe(true);

    fireEvent.click(button('Volver a consultar'));
    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
    expect((await mover()).disabled).toBe(false);
    expect(server.writes).toHaveLength(1);
  });

  it('does not allow another publication until the last one is known', async () => {
    open('/pokemon');
    await screen.findByText(/Última publicación/);
    server.unreachable = /\/publication$/;
    fireEvent.click(button('Publicar ahora'));
    await find('Volver a consultar');

    await visit('Progreso');
    await visit('Pokémon');
    await screen.findByText(/No pudimos consultar la última publicación/);

    expect((await find('Publicar ahora')).disabled).toBe(true);
    fireEvent.click(button('Publicar ahora'));
    expect(server.writes).toHaveLength(1);

    server.unreachable = null;
    fireEvent.click(await find('Volver a consultar'));

    expect(await screen.findByText(/Ya actualizamos la fecha/)).toBeDefined();
    expect(button('Publicar ahora').disabled).toBe(false);
    expect(server.writes).toHaveLength(1);
  });
});

describe('salir de la sección con una escritura en curso', () => {
  it('keeps the move blocked until it ends, and then shows what was saved', async () => {
    const release = holdWrite();

    open('/pokemon');
    await moveToBox();
    await visit('Progreso');
    await visit('Pokémon');

    expect((await mover()).disabled).toBe(true);
    expect(button('Registrar Pokémon').disabled).toBe(true);
    expect(screen.getByText(/todavía se está guardando/)).toBeDefined();

    await release();

    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Caja 1' })).toBeDefined();
    expect(server.writes).toHaveLength(1);
  });

  it('updates the list without any warning when the write was confirmed', async () => {
    server.write.answer = 'ok';
    const release = holdWrite();

    open('/pokemon');
    await moveToBox();
    await visit('Progreso');
    await visit('Pokémon');
    await release();

    expect(await screen.findByRole('tab', { name: 'Caja 1' })).toBeDefined();
    expect(screen.queryByText(/No pudimos confirmar/)).toBeNull();
    expect(button('Registrar Pokémon').disabled).toBe(false);
  });

  it('warns when the write ended with an unknown result while in another section', async () => {
    const release = holdWrite();

    open('/pokemon');
    await moveToBox();
    await visit('Progreso');
    await release();
    await visit('Pokémon');

    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
  });

  it('keeps the list out of reach after leaving again with a failed check', async () => {
    server.write.answer = 'ok';
    const release = holdWrite();

    open('/pokemon');
    await moveToBox();
    await visit('Progreso');
    await visit('Pokémon');
    await mover();
    server.unreachable = /\/pokemon$/;
    await release();
    await find('Volver a consultar');

    await visit('Progreso');
    await visit('Pokémon');
    await find('Reintentar');
    expect(screen.queryByRole('combobox', { name: 'Mover Chispa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registrar Pokémon' })).toBeNull();

    server.unreachable = null;
    fireEvent.click(button('Reintentar'));
    expect(await screen.findByRole('tab', { name: 'Caja 1' })).toBeDefined();
    expect(server.writes).toHaveLength(1);
  });

  it('keeps the publication blocked after leaving again with a failed check', async () => {
    server.write.answer = 'ok';
    const release = holdWrite();

    open('/pokemon');
    await screen.findByText(/Última publicación/);
    fireEvent.click(button('Publicar ahora'));
    await visit('Progreso');
    await visit('Pokémon');
    expect((await find('Publicar ahora')).disabled).toBe(true);
    await screen.findByText(/Última publicación/);
    server.unreachable = /\/publication$/;
    await release();
    await find('Volver a consultar');

    await visit('Progreso');
    await visit('Pokémon');
    await screen.findByText(/No pudimos consultar la última publicación/);
    expect((await find('Publicar ahora')).disabled).toBe(true);

    server.unreachable = null;
    fireEvent.click(await find('Volver a consultar'));
    await waitFor(() => expect(button('Publicar ahora').disabled).toBe(false));
    expect(server.writes).toHaveLength(1);
  });

  it('keeps the publication blocked after leaving while the check is under way', async () => {
    server.write.answer = 'ok';
    const release = holdWrite();

    open('/pokemon');
    await screen.findByText(/Última publicación/);
    fireEvent.click(button('Publicar ahora'));
    await visit('Progreso');
    await visit('Pokémon');
    await screen.findByText(/Última publicación/);

    // La reconsulta queda en el aire hasta que la prueba la haga fallar.
    let failCheck: (error: Error) => void = () => {};
    const check = new Promise<Response>((_resolve, reject) => {
      failCheck = reject;
    });
    const heldFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/publication') ? check : transport(input, init),
    );

    vi.stubGlobal('fetch', heldFetch);
    await release();
    expect(heldFetch.mock.calls.map(([input]) => String(input))).toContainEqual(
      expect.stringMatching(/\/publication$/),
    );
    expect(button('Publicar ahora').disabled).toBe(true);

    await visit('Progreso');
    server.unreachable = /\/publication$/;
    vi.stubGlobal('fetch', vi.fn(transport));
    await act(async () => failCheck(new TypeError('Failed to fetch')));

    await visit('Pokémon');
    await screen.findByText(/No pudimos consultar la última publicación/);
    expect((await find('Publicar ahora')).disabled).toBe(true);

    server.unreachable = null;
    fireEvent.click(await find('Volver a consultar'));
    await waitFor(() => expect(button('Publicar ahora').disabled).toBe(false));
    expect(server.writes).toHaveLength(1);
  });

  it('does not register twice, nor drags the person back, after leaving with the browser', async () => {
    server.write.answer = 'ok';
    const release = holdWrite();

    open('/progress', '/pokemon');
    fireEvent.click(await find('Registrar Pokémon'));

    const dialog = await screen.findByRole('dialog', { hidden: true });

    fireEvent.change(within(dialog).getAllByRole('combobox', { hidden: true })[0]!, {
      target: { value: 'pikachu' },
    });
    fireEvent.click((await within(dialog).findAllByRole('option', { hidden: true }))[0]!);
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(() => expect(server.writes).toHaveLength(1));

    fireEvent.click(button('Atrás del navegador'));
    await screen.findByRole('heading', { level: 1, name: 'Progreso' });
    await release();

    expect(url()).toBe(`${base}/progress`);
    await visit('Pokémon');
    expect(await screen.findByRole('tab', { name: 'Caja 1' })).toBeDefined();
  });

  it('does not allow a badge to be marked again', async () => {
    const release = holdWrite();

    open('/progress');
    fireEvent.click(await screen.findByRole('button', { name: /Medalla Roca/ }));
    await visit('Resumen');
    await visit('Progreso');

    const roca = await screen.findByRole<HTMLButtonElement>('button', { name: /Medalla Roca/ });

    expect(roca.disabled).toBe(true);
    await release();
    await waitFor(() => expect(roca.getAttribute('aria-pressed')).toBe('true'));
    expect(roca.disabled).toBe(false);
    expect(server.writes).toHaveLength(1);
  });

  it('does not allow the run to be edited again', async () => {
    const release = holdWrite();

    open('/progress', '');
    fireEvent.click(await find('Editar partida'));

    const dialog = await screen.findByRole('dialog', { hidden: true });

    fireEvent.change(within(dialog).getByDisplayValue('Pokémon Y'), {
      target: { value: 'Pokémon X' },
    });
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(() => expect(server.writes).toHaveLength(1));

    fireEvent.click(button('Atrás del navegador'));
    await screen.findByRole('heading', { level: 1, name: 'Progreso' });
    await visit('Resumen');

    expect((await find('Editar partida')).disabled).toBe(true);
    expect(button('Eliminar partida').disabled).toBe(true);

    await release();

    await screen.findByRole('heading', { level: 1, name: 'Pokémon X' });
    await waitFor(() => expect(button('Editar partida').disabled).toBe(false));
    expect(screen.getByText(/Ya actualizamos los datos de la partida/)).toBeDefined();
    expect(server.writes).toHaveLength(1);
  });

  it('shows the configuration that was saved, not the one read before', async () => {
    const release = holdWrite();

    open('/settings');

    const game = () => screen.findByRole<HTMLSelectElement>('combobox', { name: /Juego/ });

    fireEvent.change(await game(), { target: { value: 'y' } });
    fireEvent.click(button('Guardar configuración'));
    await visit('Progreso');
    await visit('Configuración');

    expect((await game()).value).toBe('red');
    expect(button('Guardar configuración').disabled).toBe(true);

    await release();

    expect(await screen.findByText(/Esta es la configuración guardada ahora/)).toBeDefined();
    expect((await game()).value).toBe('y');
    expect(server.writes).toHaveLength(1);
  });

  it('shows the design that was saved, not the one read before', async () => {
    const release = holdWrite();

    open('/overlays');

    const name = () => screen.findByLabelText<HTMLInputElement>(/Nombre/);

    fireEvent.change(await name(), { target: { value: 'Final' } });
    fireEvent.click(button('Guardar diseño'));
    await visit('Progreso');
    fireEvent.click(button('Atrás del navegador'));

    expect((await name()).value).toBe('Gameplay');
    expect(screen.getByText(/todavía se está guardando/)).toBeDefined();

    await release();

    expect(await screen.findByText(/Ya actualizamos la lista de diseños/)).toBeDefined();
    expect((await name()).value).toBe('Final');
    expect(server.writes).toHaveLength(1);
  });
});

it('does not generate another OBS link while the current one is not known', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
  open('/overlays');
  await waitFor(() => expect(button('Generar enlace').disabled).toBe(false));

  server.unreachable = /\/obs-access$/;
  fireEvent.click(button('Generar enlace'));
  await find('Volver a consultar');
  await visit('Progreso');
  fireEvent.click(button('Atrás del navegador'));
  await find('Volver a consultar');

  // Copiar el ID limpia el error, pero no dice nada del enlace.
  fireEvent.click(button('Copiar ID'));
  await screen.findByText('ID copiado al portapapeles.');
  expect(button('Generar enlace').disabled).toBe(true);

  server.unreachable = null;
  fireEvent.click(button('Volver a consultar'));
  expect((await find('Renovar enlace')).disabled).toBe(false);
  expect(server.writes).toHaveLength(1);
});
