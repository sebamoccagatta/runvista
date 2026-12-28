/**
 * @vitest-environment jsdom
 */

import { ActionMenu, ModalBody, ModalDialog, ModalFooter, ModalHeader } from '@runvista/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PokemonSpeciesSelect } from '../runs/pokemon/PokemonSpeciesSelect';

afterEach(cleanup);

const button = (name: string) => screen.getByRole('button', { name });

function DialogExample({ locked = false, onClose = vi.fn() }) {
  const [open, setOpen] = useState(false);

  function close() {
    onClose();
    setOpen(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <ModalDialog titleId="example-title" open={open} locked={locked} onClose={close}>
        <ModalHeader onClose={close} closeDisabled={locked}>
          <h2 id="example-title">Ejemplo</h2>
        </ModalHeader>
        <ModalBody>
          <PokemonSpeciesSelect value={null} onChange={vi.fn()} disabled={locked} />
          <input aria-label="Apodo" disabled={locked} />
        </ModalBody>
        <ModalFooter>
          <button type="button" disabled={locked}>
            Guardar
          </button>
        </ModalFooter>
      </ModalDialog>
    </>
  );
}

function openDialog() {
  button('Abrir').focus();
  fireEvent.click(button('Abrir'));

  return screen.getByRole('dialog', { name: 'Ejemplo' });
}

describe('ModalDialog', () => {
  it('starts on the first field and gives the focus back, keeping what was typed', () => {
    render(<DialogExample />);
    openDialog();

    expect(document.activeElement).toBe(screen.getByRole('combobox'));

    fireEvent.change(screen.getByLabelText('Apodo'), { target: { value: 'Pica' } });
    fireEvent.click(button('Cerrar'));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button('Abrir'));

    openDialog();
    expect(screen.getByLabelText('Apodo')).toHaveProperty('value', 'Pica');
  });

  it('keeps Tab inside', () => {
    render(<DialogExample />);
    openDialog();

    button('Guardar').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(button('Cerrar'));

    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(button('Guardar'));
  });

  it('closes an open list with Escape before closing itself', () => {
    const onClose = vi.fn();

    render(<DialogExample onClose={onClose} />);
    openDialog();

    const species = screen.getByRole('combobox');

    fireEvent.change(species, { target: { value: 'pika' } });
    expect(screen.getByRole('listbox')).toBeDefined();

    fireEvent.keyDown(species, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(species, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('cannot be closed while an operation is running, and holds the focus', () => {
    const onClose = vi.fn();
    const { rerender } = render(<DialogExample onClose={onClose} />);
    const dialog = openDialog();

    rerender(<DialogExample locked onClose={onClose} />);
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.click(button('Cerrar'));

    // El navegador puede cerrarlo de todos modos: vuelve a abrirse.
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Ejemplo' })).toBeDefined();
  });

  it('does not close when the background is pressed', () => {
    const onClose = vi.fn();

    render(<DialogExample onClose={onClose} />);

    const dialog = openDialog();

    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ActionMenu', () => {
  const edit = vi.fn();

  function openMenu() {
    render(
      <ActionMenu
        label="Acciones"
        trigger="…"
        items={[
          { label: 'Editar', onSelect: edit },
          { label: 'Eliminar', onSelect: vi.fn(), tone: 'danger' },
        ]}
      />,
    );
    fireEvent.click(button('Acciones'));

    return screen.getByRole('menu', { name: 'Acciones' });
  }

  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  const focused = () => document.activeElement?.textContent;

  it('moves through the options with the keyboard', () => {
    openMenu();

    expect(button('Acciones').getAttribute('aria-expanded')).toBe('true');
    expect(focused()).toBe('Editar');
    press('ArrowDown');
    expect(focused()).toBe('Eliminar');
    press('ArrowDown');
    expect(focused()).toBe('Editar');
    press('End');
    expect(focused()).toBe('Eliminar');
    press('Home');
    expect(focused()).toBe('Editar');
  });

  it.each(['Escape', 'Tab'])('closes with %s and gives the focus back', (key) => {
    openMenu();
    press(key);

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button('Acciones'));
  });

  it('closes when pressing outside, and returns the focus before running an option', () => {
    openMenu();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    edit.mockImplementation(() => expect(document.activeElement).toBe(button('Acciones')));
    fireEvent.click(button('Acciones'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
    expect(edit).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
