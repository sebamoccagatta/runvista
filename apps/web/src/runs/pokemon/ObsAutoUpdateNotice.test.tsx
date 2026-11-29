/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ObsAutoUpdateNotice } from './ObsAutoUpdateNotice';

afterEach(() => {
  cleanup();
});

describe('ObsAutoUpdateNotice', () => {
  it('explains that the overlay updates on its own', () => {
    render(<ObsAutoUpdateNotice />);

    expect(screen.getByText(/se actualiza solo cuando cambia el equipo/)).toBeTruthy();
  });

  it('no longer asks the user to publish by hand', () => {
    render(<ObsAutoUpdateNotice />);

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Actualizar OBS/)).toBeNull();
  });
});
