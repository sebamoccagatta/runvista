import { useEffect, useState, type FormEvent } from 'react';

import { POKEMON_GAMES, getPokemonGame } from '@runvista/pokemon';
import { Card } from '@runvista/ui';

import { apiUrl } from '../../config/api-url';
import { RunApiError, getRejectedWriteMessage, isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { inputStyles, primaryButton, secondaryButton } from '../types';

import {
  CHALLENGE_LABELS,
  CHALLENGE_TYPES,
  MAX_LEVEL_CAP_INCREASE,
  getRunConfiguration,
  saveRunConfiguration,
  type ChallengeType,
  type RunConfiguration,
} from './configuration.api';

interface RunConfigurationPanelProps {
  runId: string;
  /** Avisa tras guardar, para que otros paneles (como las medallas) se actualicen. */
  onSaved?: (configuration: RunConfiguration) => void;
}

type LoadState = 'loading' | 'ready' | 'guest' | 'error';

/** Devuelve el aumento como entero o `null` si el texto no es válido. */
function parseLevelCapIncrease(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) {
    return null;
  }

  const value = Number(text.trim());

  return value <= MAX_LEVEL_CAP_INCREASE ? value : null;
}

export function RunConfigurationPanel({ runId, onSaved }: RunConfigurationPanelProps) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [configuration, setConfiguration] = useState<RunConfiguration | null>(null);

  const [gameId, setGameId] = useState('');
  const [challengeType, setChallengeType] = useState<ChallengeType>('NORMAL');
  // Texto del campo: se valida al guardar, así el usuario puede escribir libremente.
  const [levelCapIncrease, setLevelCapIncrease] = useState('0');

  const [retryCount, setRetryCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Si se salió de la sección, lo que se había elegido ya no está para compararlo.
  const [submitted, setSubmitted] = useState(false);

  function showSaved(result: RunConfiguration | null) {
    setGameId(result?.gameId ?? '');
    setChallengeType(result?.challengeType ?? 'NORMAL');
    setLevelCapIncrease(String(result?.levelCapIncrease ?? 0));
  }

  const untouched =
    gameId === (configuration?.gameId ?? '') &&
    challengeType === (configuration?.challengeType ?? 'NORMAL') &&
    levelCapIncrease === String(configuration?.levelCapIncrease ?? 0);

  // Lo que la persona escribió sigue en el formulario; sin cambios, muestra lo guardado.
  const { review, check, clear, track, blocked } = useSaveReview('configuration', async () => {
    const result = await getRunConfiguration(runId);

    setConfiguration(result);

    if (untouched) {
      showSaved(result);
    }

    return true;
  });

  useEffect(() => {
    const controller = new AbortController();

    getRunConfiguration(runId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;

        setConfiguration(result);
        showSaved(result);
        setError(null);
        setSaved(false);
        setLoadState('ready');
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;

        if (cause instanceof RunApiError && cause.status === 401) {
          setLoadState('guest');
        } else {
          setLoadState('error');
        }
      });

    return () => controller.abort();
  }, [runId, retryCount]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const increase = parseLevelCapIncrease(levelCapIncrease);

    if (saving || blocked || !gameId) return;

    if (increase === null) {
      setError(
        `El aumento de nivel tiene que ser un número entero entre 0 y ${MAX_LEVEL_CAP_INCREASE}.`,
      );
      return;
    }

    setSaving(true);
    setSubmitted(true);
    setError(null);
    setSaved(false);
    clear();

    try {
      const result = await track(
        saveRunConfiguration(runId, {
          gameId,
          challengeType,
          levelCapIncrease: increase,
        }),
      );

      setConfiguration(result);
      setSaved(true);
      onSaved?.(result);
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
      } else if (cause instanceof RunApiError && cause.status === 401) {
        setLoadState('guest');
      } else if (cause instanceof RunApiError && cause.status === 404) {
        setError('Esta partida ya no está disponible.');
      } else if (cause instanceof RunApiError && cause.status === 400) {
        setError('Revisá el juego y el tipo de desafío.');
      } else {
        setError(
          getRejectedWriteMessage(cause) ??
            'No pudimos guardar la configuración. Intentá nuevamente.',
        );
      }
    } finally {
      setSaving(false);
    }
  }

  const selectedGame = getPokemonGame(gameId);

  const matchesSaved =
    configuration !== null &&
    configuration.gameId === gameId &&
    configuration.challengeType === challengeType &&
    configuration.levelCapIncrease === parseLevelCapIncrease(levelCapIncrease);

  return (
    <section aria-label="Juego y desafío" className="max-w-2xl">
      <Card className="p-5 sm:p-6">
        {loadState === 'loading' && (
          <p role="status" className="text-sm text-text-secondary">
            Cargando configuración...
          </p>
        )}

        {loadState === 'guest' && (
          <div className="space-y-3">
            <p className="text-sm text-text-secondary">
              Necesitás iniciar sesión para editar la configuración.
            </p>
            <a href={apiUrl('/api/auth/twitch/login')} className={primaryButton}>
              Iniciar con Twitch
            </a>
          </div>
        )}

        {loadState === 'error' && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-danger">
              No pudimos cargar la configuración.
            </p>

            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setLoadState('loading');
                setRetryCount((count) => count + 1);
              }}
            >
              Reintentar
            </button>
          </div>
        )}

        {loadState === 'ready' && (
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="run-game" className="mb-2 block text-sm font-semibold">
                Juego Pokémon
              </label>

              <select
                id="run-game"
                className={inputStyles}
                required
                value={gameId}
                disabled={saving}
                onChange={(event) => {
                  setGameId(event.target.value);
                  setSaved(false);
                }}
              >
                <option value="">Seleccioná un juego</option>

                {POKEMON_GAMES.map((game) => (
                  <option key={game.id} value={game.id}>
                    {game.name} (Gen. {game.generation})
                  </option>
                ))}
              </select>

              {selectedGame && (
                <p className="mt-2 text-xs text-text-secondary">
                  Generación {selectedGame.generation}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="run-challenge" className="mb-2 block text-sm font-semibold">
                Tipo de desafío
              </label>

              <select
                id="run-challenge"
                className={inputStyles}
                value={challengeType}
                disabled={saving}
                onChange={(event) => {
                  setChallengeType(event.target.value as ChallengeType);
                  setSaved(false);
                }}
              >
                {CHALLENGE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {CHALLENGE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="run-level-increase" className="mb-2 block text-sm font-semibold">
                Aumento del nivel de los rivales (%)
              </label>

              <input
                id="run-level-increase"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_LEVEL_CAP_INCREASE}
                step={1}
                className={inputStyles}
                value={levelCapIncrease}
                disabled={saving}
                onChange={(event) => {
                  setLevelCapIncrease(event.target.value);
                  setSaved(false);
                }}
              />

              <p className="mt-2 text-xs text-text-secondary">
                Sube el tope de nivel de cada medalla. Con 10 %, 14 pasa a 15 (se redondea al entero
                más cercano).
              </p>
            </div>

            {configuration === null && (
              <p className="text-xs text-text-secondary">
                Esta partida todavía no tiene configuración.
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
              >
                {error}
              </p>
            )}

            <SaveReviewNotice review={review} onCheck={() => void check()}>
              {!submitted
                ? 'Esta es la configuración guardada ahora. Revisala antes de volver a cambiarla.'
                : matchesSaved
                  ? 'La partida ya tiene esta configuración: no hace falta guardarla otra vez.'
                  : 'La partida todavía no tiene esta configuración. Conservamos lo que elegiste: si querés, podés guardarla otra vez.'}
            </SaveReviewNotice>

            {saved && (
              <p role="status" className="text-sm font-semibold text-success">
                Configuración guardada correctamente.
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className={primaryButton}
                disabled={saving || blocked || !gameId}
              >
                {saving ? 'Guardando...' : 'Guardar configuración'}
              </button>
            </div>
          </form>
        )}
      </Card>
    </section>
  );
}
