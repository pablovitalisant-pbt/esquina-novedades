'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type AvisoStock = {
  codigo: string;
  nombre: string;
  disponible: number;
  solicitado: number;
};

/**
 * pos-aviso-stock: aviso modal de stock insuficiente en el POS. Solo informa
 * (disponible y solicitado); la única acción es cerrar. Grande y notorio para
 * que el cajero lo lea de un vistazo. El teclado queda capturado en PosPage
 * mientras está abierto.
 */
export function PosStockDialog({
  aviso,
  onClose,
}: {
  aviso: AvisoStock | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!aviso}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-modal="true"
        data-testid="pos-stock-aviso"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-4 border-[var(--destructive)] sm:max-w-md"
      >
        {aviso && (
          <>
            <DialogHeader>
              <AlertTriangle
                className="mx-auto size-16 shrink-0 text-[var(--destructive)]"
                aria-hidden="true"
                data-testid="pos-stock-icono"
              />
              <DialogTitle className="flex items-center justify-center text-center text-3xl font-black leading-tight text-[var(--destructive)] sm:text-4xl">
                Sin stock suficiente
              </DialogTitle>
              <DialogDescription className="text-center">
                <span className="block text-center text-xl font-bold break-words text-[var(--heading)]">
                  {aviso.nombre}
                </span>
                <span className="block text-base text-[var(--body-subtle)]">
                  Código {aviso.codigo}
                </span>
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3 text-center">
                <p className="text-base font-bold text-[var(--body-subtle)]">Disponible</p>
                <p
                  className="text-5xl font-black leading-none tabular-nums text-[var(--destructive)]"
                  data-testid="pos-stock-disponible"
                >
                  {aviso.disponible}
                </p>
                <p className="text-base text-[var(--body-subtle)]">unidades</p>
              </div>
              <div className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3 text-center">
                <p className="text-base font-bold text-[var(--body-subtle)]">Solicitado</p>
                <p
                  className="text-5xl font-black leading-none tabular-nums text-[var(--heading)]"
                  data-testid="pos-stock-solicitado"
                >
                  {aviso.solicitado}
                </p>
                <p className="text-base text-[var(--body-subtle)]">unidades</p>
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="brand"
                className="h-16 w-full text-xl font-black"
                autoFocus
                data-testid="pos-stock-entendido"
                onClick={onClose}
              >
                Entendido
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
