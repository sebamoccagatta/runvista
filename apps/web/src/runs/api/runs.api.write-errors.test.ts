import { describe, expect, it } from 'vitest';

import { RunApiError, getRunErrorMessage, isWriteOutcomeUnknown } from './runs.api';

describe('write error handling', () => {
  it('flags an unknown outcome so the write is not repeated blindly', () => {
    const error = new RunApiError('HTTP 500', 500, 'WRITE_OUTCOME_UNKNOWN');

    expect(isWriteOutcomeUnknown(error)).toBe(true);
    expect(getRunErrorMessage(error, 'create')).toContain('No pudimos confirmar');
  });

  it('says that nothing was saved when the database is busy', () => {
    const error = new RunApiError('HTTP 503', 503, 'DATABASE_BUSY');

    expect(isWriteOutcomeUnknown(error)).toBe(false);
    expect(getRunErrorMessage(error, 'update')).toContain('no se guardó nada');
  });

  it('says that nothing was saved while writes are paused', () => {
    const error = new RunApiError('HTTP 503', 503, 'WRITES_PAUSED');

    expect(getRunErrorMessage(error, 'delete')).toContain('no se guardó nada');
  });

  it('keeps the generic message for other failures', () => {
    expect(getRunErrorMessage(new Error('network'), 'delete')).toBe(
      'No pudimos eliminar la partida. Intentá nuevamente.',
    );
  });
});
