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

describe('HeldItemSelect ordering', () => {
  it('lists categories and items in alphabetical order', () => {
    const { container } = render(<HeldItemSelect id="held" value={null} onChange={vi.fn()} />);

    const categories = Array.from(container.querySelectorAll('optgroup')).map(
      (group) => group.label,
    );
    const sorted = [...categories].sort((a, b) => a.localeCompare(b, 'es'));

    expect(categories).toEqual(sorted);

    const firstGroup = container.querySelector('optgroup');
    const names = Array.from(firstGroup!.querySelectorAll('option')).map(
      (option) => option.textContent,
    );

    expect(names).toEqual([...names].sort((a, b) => a!.localeCompare(b!, 'es')));
  });
});
