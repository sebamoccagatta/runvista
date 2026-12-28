import { useEffect, useRef } from 'react';
import { Link } from 'react-router';

import { primaryButton, secondaryButton } from '../types';
import { canRecover, type UnconfirmedWrite, type WriteReview } from './unconfirmed-write';

interface UnconfirmedWriteNoticeProps {
  write: UnconfirmedWrite;
  /** `null` hasta que la biblioteca se vuelve a consultar con éxito. */
  review: WriteReview | null;
  verifying: boolean;
  error: string | null;
  onVerify: () => void;
  onRecover: () => void;
  onDismiss: () => void;
}

function describe(write: UnconfirmedWrite, review: WriteReview | null) {
  const title = write.type === 'delete' ? write.run.title : write.values.title;

  if (!review) {
    return {
      heading: 'No pudimos confirmar si el último cambio se guardó.',
      detail:
        write.type === 'delete'
          ? 'Revisá tu biblioteca antes de volver a intentarlo. Mientras tanto no se pueden hacer otros cambios.'
          : 'Conservamos lo que escribiste. Revisá tu biblioteca antes de volver a intentarlo. Mientras tanto no se pueden hacer otros cambios.',
    };
  }

  if (review.result === 'run-missing') {
    return {
      heading: `«${title}» ya no está en tu biblioteca.`,
      detail: 'No se pueden aplicar los cambios sobre una partida que no está disponible.',
    };
  }

  if (review.result === 'possible-match') {
    return {
      heading: `Hay una partida nueva llamada «${title}».`,
      detail:
        'Puede ser la que acabás de crear u otra con los mismos datos: no podemos asegurarlo. Abrila antes de crearla otra vez.',
    };
  }

  if (review.result === 'unlisted') {
    return {
      heading: `No podemos comprobar qué pasó con «${title}».`,
      detail:
        'La biblioteca muestra solo las 50 partidas más recientes y esta no está entre ellas.',
    };
  }

  if (review.result === 'applied') {
    return write.type === 'delete'
      ? {
          heading: `«${title}» ya no está en tu biblioteca.`,
          detail: 'No hace falta eliminarla otra vez.',
        }
      : {
          heading: `«${title}» ya muestra esos datos.`,
          detail: 'No hace falta guardarlos otra vez.',
        };
  }

  return {
    create: {
      heading: `No encontramos «${title}» en tu biblioteca.`,
      detail:
        'Puede que no se haya guardado, pero no podemos asegurarlo. Revisá la lista antes de crearla otra vez para no duplicarla.',
    },
    edit: {
      heading: `«${title}» todavía no muestra todos los cambios.`,
      detail:
        'Probablemente no se guardaron, pero no podemos asegurarlo. Revisá la partida antes de decidir si los repetís.',
    },
    delete: {
      heading: `«${title}» sigue en tu biblioteca.`,
      detail:
        'Probablemente no se eliminó, pero no podemos asegurarlo. Si todavía querés hacerlo, podés eliminarla desde la lista.',
    },
  }[write.type];
}

export function UnconfirmedWriteNotice({
  write,
  review,
  verifying,
  error,
  onVerify,
  onRecover,
  onDismiss,
}: UnconfirmedWriteNoticeProps) {
  const noticeRef = useRef<HTMLElement>(null);
  const { heading, detail } = describe(write, review);

  // El botón que abrió el formulario queda deshabilitado: el foco pasa al aviso para no perderse.
  useEffect(() => {
    noticeRef.current?.focus();
  }, [write, review]);

  return (
    <section
      ref={noticeRef}
      tabIndex={-1}
      role="alert"
      className="flex flex-col gap-4 rounded-card border border-border bg-surface-raised p-5 outline-none lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="min-w-0">
        <p className="break-words font-semibold text-text-primary">{heading}</p>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-text-secondary">{detail}</p>
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      </div>

      <div className="flex shrink-0 flex-wrap gap-3">
        {!review && (
          <button type="button" disabled={verifying} className={primaryButton} onClick={onVerify}>
            {verifying ? 'Revisando…' : 'Revisar biblioteca'}
          </button>
        )}

        {(review?.result === 'applied' || review?.result === 'possible-match') && review.run && (
          <Link
            to={`/app/runs/${encodeURIComponent(review.run.id)}`}
            aria-label={`Ir a ${review.run.title}`}
            className={primaryButton}
          >
            Abrir partida
          </Link>
        )}

        {canRecover(write, review) && (
          <button type="button" className={secondaryButton} onClick={onRecover}>
            Recuperar lo que escribí
          </button>
        )}

        {review && (
          <button type="button" className={secondaryButton} onClick={onDismiss}>
            {canRecover(write, review) ? 'Descartar' : 'Entendido'}
          </button>
        )}
      </div>
    </section>
  );
}
