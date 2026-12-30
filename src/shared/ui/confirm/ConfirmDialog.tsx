import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/components/alert-dialog';
import { buttonVariants } from '@/shared/ui/components/button';

export interface ConfirmDialogProps {
  /** Elemento que abre el diálogo (normalmente un <Button>). Opcional si se controla con open. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Estilo destructivo para acciones irreversibles (eliminar, suspender...). */
  destructive?: boolean;
  /**
   * Acción confirmada. Si devuelve una promesa, los botones se deshabilitan mientras corre y el
   * diálogo solo se cierra si se resuelve; si se rechaza, permanece abierto (el error lo notifica quien llama).
   */
  onConfirm: () => void | Promise<void>;
  /**
   * Destino del foco al terminar de cerrarse. Radix solo lo devuelve a `trigger`: si el diálogo se controla con
   * `open`, quien llama indica aquí el botón que lo abrió (o un destino estable si ya no existe). Se evalúa al
   * cerrar; sin esta prop, o si devuelve `null`, se mantiene el comportamiento de Radix.
   */
  returnFocus?: () => HTMLElement | null;
}

export function ConfirmDialog({
  trigger,
  open: controlledOpen,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  destructive = false,
  onConfirm,
  returnFocus,
}: ConfirmDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;

  // Mientras dura la animación de cierre se conserva el último texto mostrado: quien controla `open` suele
  // descartar a la vez el dato del que salen el título y la descripción.
  const [lastOpenText, setLastOpenText] = useState({ title, description });
  if (open && (lastOpenText.title !== title || lastOpenText.description !== description)) {
    setLastOpenText({ title, description });
  }
  const text = open ? { title, description } : lastOpenText;

  const setOpen = (next: boolean) => {
    if (pending) {
      return;
    }
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const handleConfirm = async (event: { preventDefault: () => void }) => {
    // Evita el cierre automático de Radix para poder esperar la acción.
    event.preventDefault();
    setPending(true);
    try {
      await onConfirm();
      setPending(false);
      setUncontrolledOpen(false);
      onOpenChange?.(false);
    } catch {
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.();
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{text.title}</AlertDialogTitle>
          <AlertDialogDescription>{text.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            aria-busy={pending || undefined}
            className={destructive ? buttonVariants({ variant: 'destructive' }) : undefined}
            onClick={handleConfirm}
          >
            {pending ? 'Procesando…' : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
