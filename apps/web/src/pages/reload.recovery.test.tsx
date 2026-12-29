/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '../App';
import {
  closeSession,
  loseSessionUser,
  rememberPendingCreate,
} from '../runs/recovery/pending-creates';

/**
 * Altas sin confirmar a través de una recarga, con la sesión real de la web. La API es un transporte
 * simulado con estado: no prueba nada sobre PostgreSQL (eso está en `run-write-identity.ts`).
 */
const KEY = 'runvista.pendingCreates.v1';
const ana = '11111111-1111-4111-8111-111111111111';
const beto = '22222222-2222-4222-8222-222222222222';
const runId = '33333333-3333-4333-8333-333333333333';
const at = '2026-12-28T15:00:00.000Z';

type Entity = Record<string, unknown> & { id: string };

interface Server {
  user: string | null;
  runs: Entity[];
  pokemon: Entity[];
  /** Qué pasa con la próxima alta. */
  write: { saved: boolean; answer: 'ok' | 'lost' | 'rejected' | 'never' };
  unreachable: RegExp | null;
  /** Consultas cuya respuesta se demora. */
  slow: RegExp | null;
  /** Entrega las respuestas retenidas (`never` y `slow`), en orden. */
  held: (() => void)[];
  sent: { path: string; body: Entity }[];
}

let server: Server;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const makeRun = (data: Entity): Entity => ({
  description: null,
  title: 'x',
  status: 'DRAFT',
  role: 'OWNER',
  createdAt: at,
  updatedAt: at,
  ...data,
});

const makePokemon = (data: Entity): Entity => ({
  runId,
  speciesId: 25,
  pokemonId: null,
  nickname: null,
  level: null,
  isShiny: false,
  pokeBall: null,
  heldItem: null,
  status: 'BOX',
  createdAt: at,
  updatedAt: at,
  ...data,
  teamSlot: (data.teamSlot as number | undefined) ?? null,
});

function create(list: Entity[], entity: Entity): [Entity, number] {
  const found = list.find((item) => item.id === entity.id);

  if (!found) list.push(entity);

  return [found ?? entity, found ? 200 : 201];
}

async function transport(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const path = String(input);

  if (server.slow?.test(path)) await new Promise<void>((resolve) => server.held.push(resolve));

  if (server.unreachable?.test(path)) throw new TypeError('Failed to fetch');

  if (path === '/api/auth/me') {
    return server.user
      ? json({ user: { id: server.user, displayName: 'Persona' } })
      : json({}, 401);
  }
  if (path === '/api/auth/logout') {
    server.user = null;
    return new Response(null, { status: 204 });
  }
  if (!server.user) return json({ error: 'UNAUTHORIZED' }, 401);

  if (init.method === 'POST') {
    const body = JSON.parse(String(init.body)) as Entity;
    const { saved, answer } = server.write;

    server.sent.push({ path, body });
    if (answer === 'rejected') return json({ error: 'DATABASE_BUSY' }, 503);

    const isRun = path === '/api/runs';
    const entity = isRun ? makeRun(body) : makePokemon(body);
    const [result, status] = saved
      ? create(isRun ? server.runs : server.pokemon, entity)
      : [entity, 201];

    if (answer === 'never') await new Promise<void>((resolve) => server.held.push(resolve));
    if (answer === 'lost') throw new TypeError('Failed to fetch');

    return json(isRun ? result : { pokemon: result }, status);
  }

  if (path === '/api/runs') return json(server.runs);
  if (path.endsWith('/pokemon')) return json({ pokemon: server.pokemon });
  if (path.endsWith('/publication')) return json({ publication: null });

  const run = server.runs.find((item) => path === `/api/runs/${item.id}`);

  return run ? json(run) : json({ error: 'RUN_NOT_FOUND' }, 404);
}

class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 1;
  addEventListener() {}
  close() {}
}

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

/** Lo que queda después de recargar: solo `sessionStorage`. */
function reload(path: string) {
  cleanup();
  loseSessionUser();
  open(path);
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const find = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const stored = () => window.sessionStorage.getItem(KEY);
const title = () => screen.getByLabelText<HTMLInputElement>(/Nombre de la partida/);
const signedIn = () => screen.findAllByText('Persona');

async function submitRun(name = 'Esmeralda') {
  await waitFor(() => expect(button('Nueva partida').disabled).toBe(false));
  fireEvent.click(button('Nueva partida'));
  await sendRun(name);
}

async function sendRun(name: string) {
  const before = server.sent.length;

  fireEvent.change(title(), { target: { value: name } });
  fireEvent.click(button('Crear partida'));
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
}

async function submitPokemon(nickname: string) {
  const before = server.sent.length;
  const dialog = await screen.findByRole('dialog', { hidden: true });
  const species = within(dialog).getAllByRole('combobox', { hidden: true })[0]!;

  fireEvent.change(species, { target: { value: 'pikachu' } });
  fireEvent.click((await within(dialog).findAllByRole('option', { hidden: true }))[0]!);
  fireEvent.change(within(dialog).getByLabelText('Apodo'), { target: { value: nickname } });
  fireEvent.submit(dialog.querySelector('form')!);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
}

/** Entrega la respuesta retenida más vieja y deja que la web la procese. */
const deliver = () =>
  act(async () => {
    server.held.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

/** Sale de la biblioteca y vuelve, sin recargar: el envío en curso sigue. */
async function leaveAndReturn() {
  fireEvent.click(screen.getAllByRole('link', { name: /Inicio|Runvista/i })[0]!);
  fireEvent.click((await screen.findAllByRole('link', { name: /Mis partidas/ }))[0]!);
  await screen.findByText('Pokémon Y');
}

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn(transport));
  window.sessionStorage.clear();
  closeSession();

  server = {
    user: ana,
    runs: [makeRun({ id: runId, title: 'Pokémon Y' })],
    pokemon: [],
    write: { saved: true, answer: 'lost' },
    unreachable: null,
    slow: null,
    held: [],
    sent: [],
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('recargar con una partida sin confirmar', () => {
  it('stores no form data, and finds the run after reloading while it was being sent', async () => {
    server.write.answer = 'never';
    open('/app');
    await signedIn();
    await submitRun();

    const { id } = server.sent[0]!.body;
    expect(JSON.parse(stored()!)).toEqual([{ kind: 'run', id, runId: null, userId: ana }]);

    reload('/app');

    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
    expect(stored()).toBeNull();
    expect(button('Nueva partida').disabled).toBe(false);
    expect(server.sent).toHaveLength(1);
  });

  it('keeps the id when it is not there yet, and the retry does not duplicate it', async () => {
    server.write = { saved: false, answer: 'never' };
    open('/app');
    await signedIn();
    await submitRun();
    reload('/app');

    await screen.findByText('Tu última partida nueva todavía no figura.');
    expect(button('Nueva partida').disabled).toBe(true);
    expect(server.sent).toHaveLength(1);

    // El envío original se guarda después de la consulta, y la persona la vuelve a cargar distinta.
    const { id } = server.sent[0]!.body;
    server.runs.push(makeRun({ id, title: 'Esmeralda' }));
    server.write = { saved: true, answer: 'ok' };
    fireEvent.click(button('Volver a cargarla'));
    expect(title().value).toBe('');
    await sendRun('Rubí');

    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
    expect(server.sent[1]!.body.id).toBe(id);
    expect(server.runs).toHaveLength(2);

    // No coincide con lo escrito: crear otra es una intención nueva, con otro id.
    fireEvent.click(button('Crear otra'));
    expect(title().value).toBe('Rubí');
    fireEvent.click(button('Crear partida'));
    await waitFor(() => expect(server.runs).toHaveLength(3));
    expect(server.sent[2]!.body.id).not.toBe(id);
  });

  it('stays blocked while it cannot be checked', async () => {
    server.write.answer = 'never';
    open('/app');
    await signedIn();
    await submitRun();
    server.unreachable = new RegExp(server.sent[0]!.body.id);
    reload('/app');

    await screen.findByText('No pudimos revisar tu biblioteca. Intentá nuevamente.');
    expect(button('Nueva partida').disabled).toBe(true);
    expect(button('Acciones de Pokémon Y').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull();

    server.unreachable = null;
    fireEvent.click(button('Revisar biblioteca'));
    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
    expect(server.sent).toHaveLength(1);
  });

  it('keeps the doubt and what was written when a retry is rejected', async () => {
    server.write.saved = false;
    open('/app');
    await signedIn();
    await submitRun();
    fireEvent.click(await find('Revisar biblioteca'));
    fireEvent.click(await find('Recuperar lo que escribí'));

    server.write.answer = 'rejected';
    await sendRun('Zafiro');
    await screen.findByText(/La base de datos está ocupada/);
    fireEvent.click(button('Cancelar'));

    await screen.findByText('No encontramos «Zafiro» en tu biblioteca.');
    expect(button('Nueva partida').disabled).toBe(true);
    expect(server.sent[1]!.body.id).toBe(server.sent[0]!.body.id);
    expect(stored()).toContain(server.sent[0]!.body.id);
  });

  it('warns before discarding, and the next one uses another id', async () => {
    server.write = { saved: false, answer: 'never' };
    open('/app');
    await signedIn();
    await submitRun();
    reload('/app');

    fireEvent.click(await find('Descartar'));
    expect(screen.getByText(/todavía podría aparecer/)).toBeDefined();
    expect(stored()).not.toBeNull();
    fireEvent.click(button('Descartar igual'));
    expect(stored()).toBeNull();

    await submitRun();
    expect(server.sent[1]!.body.id).not.toBe(server.sent[0]!.body.id);
  });
});

describe('la sesión', () => {
  it('keeps the record while the session is expired and offers it to the same person', async () => {
    server.write.answer = 'never';
    open('/app');
    await signedIn();
    await submitRun();

    server.user = null;
    reload('/app');
    await screen.findByText('Tus aventuras te esperan');
    expect(screen.queryByText(/última partida/)).toBeNull();
    expect(stored()).not.toBeNull();

    server.user = ana;
    reload('/app');
    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
  });

  it('never shows it to another person', async () => {
    server.write.answer = 'never';
    open('/app');
    await signedIn();
    await submitRun();

    server.user = beto;
    server.runs = [];
    reload('/app');
    await signedIn();
    await screen.findByText('Tu próxima aventura comienza acá');

    await waitFor(() => expect(stored()).toBeNull());
    expect(screen.queryByText(/última partida/)).toBeNull();
    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).not.toContain(
      `/api/runs/${server.sent[0]!.body.id}`,
    );
  });

  it('deletes it when the person signs out', async () => {
    server.write.saved = false;
    open('/app');
    await signedIn();
    await submitRun();
    await find('Revisar biblioteca');
    expect(stored()).not.toBeNull();

    fireEvent.click(button('Salir'));
    await screen.findByText('Iniciar con Twitch');
    expect(stored()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revisar biblioteca' })).toBeNull();
  });
});

describe('recargar con un Pokémon sin confirmar', () => {
  const path = `/app/runs/${runId}/pokemon`;

  async function register(nickname: string) {
    open(path);
    await signedIn();
    fireEvent.click(await find('Registrar Pokémon'));
    await submitPokemon(nickname);
  }

  it('recognizes it by its id in the list', async () => {
    server.write.answer = 'never';
    await register('Chispa');
    const { id } = server.sent[0]!.body;
    expect(JSON.parse(stored()!)).toEqual([{ kind: 'pokemon', id, runId, userId: ana }]);

    reload(path);

    await screen.findByText('Ese Pokémon ya estaba registrado.');
    expect(screen.getByText(/Chispa, Pikachu, caja/)).toBeDefined();
    expect(stored()).toBeNull();
    fireEvent.click(button('Entendido'));
    expect(screen.queryByText('Ese Pokémon ya estaba registrado.')).toBeNull();
    expect(server.sent).toHaveLength(1);
  });

  it('reuses the id, and lets the person choose when the existing one is different', async () => {
    server.write = { saved: false, answer: 'never' };
    await register('Chispa');
    reload(path);
    await screen.findByText('El último Pokémon que registraste todavía no figura.');

    const { id } = server.sent[0]!.body;
    server.pokemon.push(makePokemon({ id, nickname: 'Chispa', level: 12 }));
    server.write = { saved: true, answer: 'ok' };
    fireEvent.click(button('Volver a cargarlo'));
    await submitPokemon('Rayo');

    expect(server.sent[1]!.body.id).toBe(id);
    expect(await screen.findByText(/Chispa, Pikachu, nivel 12, caja/)).toBeDefined();
    expect(server.pokemon).toHaveLength(1);

    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Apodo').value).toBe('Rayo');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar otro', hidden: true }));
    fireEvent.submit(dialog.querySelector('form')!);

    await waitFor(() => expect(server.pokemon).toHaveLength(2));
    expect(server.sent[2]!.body.id).not.toBe(id);
  });

  it('keeps what was written in the session, and the doubt after a rejected retry', async () => {
    server.write.saved = false;
    await register('Chispa');
    await screen.findByText('El último Pokémon que registraste todavía no figura.');

    server.write.answer = 'rejected';
    const dialog = screen.getByRole('dialog', { hidden: true });
    fireEvent.submit(dialog.querySelector('form')!);
    await screen.findByText(/La base de datos está ocupada/);

    expect(within(dialog).getByLabelText<HTMLInputElement>('Apodo').value).toBe('Chispa');
    expect(screen.getByText('El último Pokémon que registraste todavía no figura.')).toBeDefined();
    expect(server.sent[1]!.body.id).toBe(server.sent[0]!.body.id);
  });

  it('does not offer to register again while the list cannot be read', async () => {
    server.write.answer = 'never';
    await register('Chispa');
    server.unreachable = /\/pokemon$/;
    reload(path);

    await find('Reintentar');
    expect(screen.queryByRole('button', { name: 'Registrar Pokémon' })).toBeNull();
    expect(stored()).not.toBeNull();

    server.unreachable = null;
    await act(async () => fireEvent.click(button('Reintentar')));
    await screen.findByText('Ese Pokémon ya estaba registrado.');
    expect(server.sent).toHaveLength(1);
  });
});

describe('respuestas que llegan tarde', () => {
  async function leaveOneInFlight() {
    server.write = { saved: false, answer: 'never' };
    open('/app');
    await signedIn();
    await submitRun();
    await leaveAndReturn();
    await screen.findByText('Tu última partida nueva todavía no figura.');

    return server.sent[0]!.body;
  }

  it('do not take the person away from the next one, nor touch its record', async () => {
    await leaveOneInFlight();
    fireEvent.click(button('Descartar'));
    fireEvent.click(button('Descartar igual'));

    fireEvent.click(button('Nueva partida'));
    fireEvent.change(title(), { target: { value: 'Rubí' } });
    await deliver();

    expect(title().value).toBe('Rubí');
    server.write = { saved: true, answer: 'lost' };
    fireEvent.click(button('Crear partida'));
    await find('Revisar biblioteca');

    const second = server.sent[1]!.body.id;
    expect(second).not.toBe(server.sent[0]!.body.id);
    expect(JSON.parse(stored()!)).toMatchObject([{ id: second }]);
  });

  it('do not hide an attempt that is still on screen without saying what happened', async () => {
    const first = await leaveOneInFlight();
    server.runs.push(makeRun(first));
    await deliver();

    fireEvent.click(await find('Volver a revisar'));
    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
    expect(stored()).toBeNull();
  });

  it('do not confirm the next one with the check of the previous one', async () => {
    const first = await leaveOneInFlight();
    server.slow = new RegExp(first.id);
    fireEvent.click(button('Volver a revisar'));
    await waitFor(() => expect(server.held).toHaveLength(2));
    fireEvent.click(button('Descartar'));
    fireEvent.click(button('Descartar igual'));

    server.write = { saved: false, answer: 'lost' };
    await submitRun('Rubí');
    await find('Revisar biblioteca');

    server.runs.push(makeRun(first));
    await deliver();
    await deliver();

    expect(button('Revisar biblioteca')).toBeDefined();
    expect(button('Acciones de Pokémon Y').disabled).toBe(true);
    expect(JSON.parse(stored()!)).toMatchObject([{ id: server.sent[1]!.body.id }]);
  });
});

describe('mientras no se sabe quién es', () => {
  const path = `/app/runs/${runId}/pokemon`;

  /** Recarga con un alta pendiente y la consulta de la sesión sin responder. */
  function reloadWithoutSession(to: string) {
    server.held = [];
    server.slow = /auth\/me/;
    reload(to);
  }

  it('does not start another run, and offers the pending one once it is known', async () => {
    server.write = { saved: false, answer: 'never' };
    open('/app');
    await signedIn();
    await submitRun();
    reloadWithoutSession('/app');

    // La biblioteca se puede leer y las partidas que ya existen se pueden usar.
    await screen.findByText('Pokémon Y');
    expect(button('Acciones de Pokémon Y').disabled).toBe(false);
    expect(button('Nueva partida').disabled).toBe(true);
    expect(screen.queryByText(/última partida nueva/)).toBeNull();

    await deliver();
    await screen.findByText('Tu última partida nueva todavía no figura.');
    expect(button('Nueva partida').disabled).toBe(true);
    expect(server.sent).toHaveLength(1);
  });

  it('does not register another Pokémon, and offers the pending one once it is known', async () => {
    server.write = { saved: false, answer: 'never' };
    open(path);
    await signedIn();
    fireEvent.click(await find('Registrar Pokémon'));
    await submitPokemon('Chispa');
    reloadWithoutSession(path);

    await screen.findByText('Posición 1');
    expect(button('Registrar Pokémon').disabled).toBe(true);

    await deliver();
    await screen.findByText('El último Pokémon que registraste todavía no figura.');
    expect(button('Registrar Pokémon').disabled).toBe(false);
    expect(server.sent).toHaveLength(1);
  });

  it('keeps waiting when the session cannot be checked', async () => {
    server.unreachable = /auth\/me/;
    open('/app');
    await screen.findByText('Pokémon Y');
    const retry = await find('Reintentar conexión');
    expect(button('Nueva partida').disabled).toBe(true);

    server.unreachable = null;
    fireEvent.click(retry);
    await signedIn();
    expect(button('Nueva partida').disabled).toBe(false);
  });
});

describe('un registro abierto como nuevo', () => {
  const path = `/app/runs/${runId}/pokemon`;
  const olderId = '44444444-4444-4444-8444-444444444444';

  it('does not take the id of an attempt that appears later', async () => {
    open(path);
    await signedIn();
    fireEvent.click(await find('Registrar Pokémon'));
    act(() => rememberPendingCreate({ kind: 'pokemon', runId }, olderId));

    // Sus reintentos conservan el suyo.
    server.write = { saved: false, answer: 'lost' };
    await submitPokemon('Chispa');
    const { id } = server.sent[0]!.body;
    expect(id).not.toBe(olderId);

    await screen.findByText('El último Pokémon que registraste todavía no figura.');
    server.write = { saved: true, answer: 'ok' };
    fireEvent.submit(screen.getByRole('dialog', { hidden: true }).querySelector('form')!);
    await waitFor(() => expect(server.pokemon).toHaveLength(1));
    expect(server.sent[1]!.body.id).toBe(id);

    // La anterior sigue pendiente, y se ofrece aparte.
    await screen.findByText('El último Pokémon que registraste todavía no figura.');
    expect(JSON.parse(stored()!)).toMatchObject([{ id: olderId }]);
  });

  it('uses another id after discarding the one it was retrying', async () => {
    server.write = { saved: false, answer: 'never' };
    open(path);
    await signedIn();
    fireEvent.click(await find('Registrar Pokémon'));
    await submitPokemon('Chispa');
    reload(path);

    fireEvent.click(await find('Volver a cargarlo'));
    const dialog = within(await screen.findByRole('dialog', { hidden: true }));
    fireEvent.click(dialog.getByRole('button', { name: 'Descartar', hidden: true }));
    fireEvent.click(dialog.getByRole('button', { name: 'Descartar igual', hidden: true }));
    await submitPokemon('Rayo');

    expect(server.sent[1]!.body.id).not.toBe(server.sent[0]!.body.id);
  });
});
