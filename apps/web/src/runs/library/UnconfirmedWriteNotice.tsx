import { useEffect, useRef } from 'react';
import { Link } from 'react-router';

import { DiscardPendingCreate } from '../recovery/DiscardPendingCreate';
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
  /** Con un alta que ya existe y no coincide con lo escrito. */
  onEditExisting: () => void;
  onCreateAnother: () => void;
}

function describe(write: UnconfirmedWrite, review: WriteReview | null) {
  if (write.type === 'create' && !write.values && review?.result !== 'exists') {
    return review
      ? {
          heading: 'Tu última partida nueva todavía no figura.',
          detail:
            'Puede que no se haya guardado, pero no podemos asegurarlo. No conservamos lo que escribiste: si la volvés a cargar, sigue siendo la misma y no se duplica.',
        }
      : {
          heading: 'No pudimos confirmar si tu última partida nueva se guardó.',
          detail:
            'Estamos buscándola en tu biblioteca. Mientras tanto no se pueden hacer otros cambios.',
        };
  }

  if (review?.result === 'exists') {
    return {
      heading: `La partida ya estaba guardada: «${review.run.title}».`,
      detail: review.differs
        ? 'Así está ahora, y no coincide con lo que escribiste. Podés llevar tus datos a esa partida o crear otra.'
        : 'No hace falta crearla otra vez.',
    };
  }

  const title = write.type === 'delete' ? write.run.title : (write.values?.title ?? '');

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
        'Puede que no se haya guardado, pero no podemos asegurarlo. Si la volvés a enviar desde acá, sigue siendo la misma y no se duplica.',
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
  onEditExisting,
  onCreateAnother,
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

      <div className="flex max-w-xl shrink-0 flex-wrap gap-3">
        {!review && (
          <button type="button" disabled={verifying} className={primaryButton} onClick={onVerify}>
            {verifying ? 'Revisando…' : 'Revisar biblioteca'}
          </button>
        )}

        {(review?.result === 'applied' || review?.result === 'exists') && review.run && (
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
            {write.type === 'create' && !write.values
              ? 'Volver a cargarla'
              : 'Recuperar lo que escribí'}
          </button>
        )}

        {write.type === 'create' && review?.result === 'not-visible' && (
          <button type="button" disabled={verifying} className={secondaryButton} onClick={onVerify}>
            {verifying ? 'Revisando…' : 'Volver a revisar'}
          </button>
        )}

        {review?.result === 'exists' && review.differs && (
          <>
            <button type="button" className={secondaryButton} onClick={onEditExisting}>
              Editarla con mis datos
            </button>
            <button type="button" className={secondaryButton} onClick={onCreateAnother}>
              Crear otra
            </button>
          </>
        )}

        {write.type === 'create' && canRecover(write, review) ? (
          <DiscardPendingCreate onDiscard={onDismiss} />
        ) : (
          review && (
            <button type="button" className={secondaryButton} onClick={onDismiss}>
              {canRecover(write, review) ? 'Descartar' : 'Entendido'}
            </button>
          )
        )}
      </div>
    </section>
  );
}
