/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RunLiveStatusNotice } from './RunLiveStatusNotice';

afterEach(cleanup);

function region() {
  return screen.getByRole('status', { name: 'Sincronización de la partida' });
}

describe('RunLiveStatusNotice', () => {
  it('says nothing before the first connection', () => {
    render(<RunLiveStatusNotice status="idle" onRetry={vi.fn()} />);

    expect(region().textContent).toBe('');
  });

  it('keeps the same announced region across states, without a button while it retries', () => {
    const { rerender } = render(<RunLiveStatusNotice status="connected" onRetry={vi.fn()} />);
    const initial = region();

    rerender(<RunLiveStatusNotice status="reconnecting" onRetry={vi.fn()} />);

    expect(region()).toBe(initial);
    expect(region().textContent).toBe('Reconectando...');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('warns about old data and retries on demand without losing keyboard focus', () => {
    const onRetry = vi.fn();

    render(<RunLiveStatusNotice status="offline" onRetry={onRetry} />);

    expect(region().textContent).toContain('Puede que veas datos desactualizados.');

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(region());
  });

  it('offers to sign in, not to retry, when the session expired', () => {
    render(<RunLiveStatusNotice status="signed-out" onRetry={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Iniciar con Twitch' }).getAttribute('href')).toBe(
      '/api/auth/twitch/login',
    );
  });
});
