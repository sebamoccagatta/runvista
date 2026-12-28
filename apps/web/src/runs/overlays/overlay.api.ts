import {
  createDefaultOverlayLayout,
  upgradeLayout,
  type OverlayElement,
  type OverlayLayout,
} from '@runvista/overlay-engine';

import { RATE_LIMITED_MESSAGE, RunApiError, getRejectedWriteMessage } from '../api/runs.api';
import { requestRead, requestWrite, requestWriteWithoutBody } from '../api/transport';

export { createDefaultOverlayLayout };

export type { OverlayElement, OverlayLayout };

export interface RunOverlay {
  id: string;
  runId: string;
  name: string;
  layout: OverlayLayout;
  createdAt: string;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * La API siempre responde layouts versión 2, así que el cliente solo acepta esa
 * versión. Las reglas de geometría y estilo vienen del paquete compartido, las
 * mismas que valida el servidor.
 */
export function isOverlayLayout(value: unknown): value is OverlayLayout {
  return isRecord(value) && value.version === 2 && upgradeLayout(value) !== null;
}

function isRunOverlay(value: unknown, runId: string): value is RunOverlay {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.runId === runId &&
    typeof value.name === 'string' &&
    isOverlayLayout(value.layout) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  );
}

function basePath(runId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/overlays`;
}

export async function listRunOverlays(runId: string, signal?: AbortSignal): Promise<RunOverlay[]> {
  const result = await requestRead(basePath(runId), signal);

  if (
    !isRecord(result) ||
    !Array.isArray(result.overlays) ||
    !result.overlays.every((item) => isRunOverlay(item, runId))
  ) {
    throw new Error('Invalid overlays response');
  }

  return result.overlays;
}

function isSavedOverlay(value: unknown, runId: string): value is { overlay: RunOverlay } {
  return isRecord(value) && isRunOverlay(value.overlay, runId);
}

export async function createRunOverlay(
  runId: string,
  name: string,
  layout: OverlayLayout,
): Promise<RunOverlay> {
  const { overlay } = await requestWrite(
    basePath(runId),
    { method: 'POST', body: { name, layout } },
    (data): data is { overlay: RunOverlay } => isSavedOverlay(data, runId),
  );

  return overlay;
}

export async function updateRunOverlay(
  runId: string,
  overlayId: string,
  input: { name?: string; layout?: OverlayLayout },
): Promise<RunOverlay> {
  const { overlay } = await requestWrite(
    `${basePath(runId)}/${encodeURIComponent(overlayId)}`,
    { method: 'PATCH', body: input },
    (data): data is { overlay: RunOverlay } =>
      isSavedOverlay(data, runId) && data.overlay.id === overlayId,
  );

  return overlay;
}

export function deleteRunOverlay(runId: string, overlayId: string): Promise<void> {
  return requestWriteWithoutBody(`${basePath(runId)}/${encodeURIComponent(overlayId)}`, {
    method: 'DELETE',
  });
}

export function getOverlayErrorMessage(error: unknown): string {
  const rejected = getRejectedWriteMessage(error);

  if (rejected) {
    return rejected;
  }

  if (error instanceof RunApiError) {
    switch (error.status) {
      case 400:
        return 'El diseño contiene valores no válidos.';
      case 401:
        return 'Tu sesión expiró. Iniciá sesión nuevamente.';
      case 404:
        return 'La partida o el diseño ya no está disponible.';
      case 409:
        return error.code === 'QUOTA_EXCEEDED'
          ? 'Esta partida llegó al máximo de diseños de overlay.'
          : 'Ya existe un diseño con ese nombre en esta partida.';
      case 429:
        return RATE_LIMITED_MESSAGE;
    }
  }

  return 'No pudimos completar la operación. Intentá nuevamente.';
}
