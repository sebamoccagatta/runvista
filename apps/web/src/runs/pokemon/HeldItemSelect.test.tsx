/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HeldItemSelect } from './HeldItemSelect';

afterEach(() => {
  cleanup();
});

describe('HeldItemSelect', () => {
  it('offers an empty choice and groups items by category', () => {
    const { container } = render(<HeldItemSelect id="held" value={null} onChange={vi.fn()} />);

    expect(screen.getByRole('option', { name: 'Sin objeto' })).toBeTruthy();
    expect(container.querySelectorAll('optgroup').length).toBeGreaterThan(1);
  });

  it('filters the options by name, ignoring accents and case', () => {
    render(<HeldItemSelect id="held" value={null} onChange={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Buscar objeto'), { target: { value: 'restos' } });

    expect(screen.getByRole('option', { name: 'Restos' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Vidasfera' })).toBeNull();
  });

  it('reports null when the empty choice is picked', () => {
    const onChange = vi.fn();
    render(<HeldItemSelect id="held" value="leftovers" onChange={onChange} />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });

    expect(onChange).toHaveBeenCalledWith(null);
  });
});
