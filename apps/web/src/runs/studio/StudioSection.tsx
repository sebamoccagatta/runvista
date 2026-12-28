import { Card } from '@runvista/ui';
import type { ReactNode } from 'react';
import { Link, Outlet } from 'react-router';

import { secondaryButton } from '../types';
import { useStudio } from './studio-context';
import { studioPath } from './studio-navigation';

export function StudioMain({ children }: { children: ReactNode }) {
  return <main className="w-full space-y-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">{children}</main>;
}

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-secondary">{description}</p>
      </div>
      {action}
    </header>
  );
}

/**
 * Secciones del dueño. A un colaborador que abre la URL no se le monta la sección, así que tampoco
 * se piden sus datos. Es solo presentación: el permiso lo decide la API.
 */
export function OwnerSections() {
  const studio = useStudio();

  if (studio.isOwner) {
    return <Outlet context={studio} />;
  }

  return (
    <StudioMain>
      <Card className="flex flex-col items-center px-6 py-12 text-center">
        <h1 className="font-display text-xl font-semibold">Esta sección no está disponible</h1>
        <p className="mt-2 max-w-md text-sm leading-6 text-text-secondary">
          Solo el dueño de la partida puede abrirla.
        </p>
        <Link to={studioPath(studio.run.id)} className={`${secondaryButton} mt-6`}>
          Volver al resumen
        </Link>
      </Card>
    </StudioMain>
  );
}
