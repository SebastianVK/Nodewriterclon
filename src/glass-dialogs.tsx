import { useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from './components/liquid-glass/glass-dialog';
import { GlassInput } from './components/liquid-glass/glass-input';
import { useStore } from './store';

/* Confirmaciones y prompts del tema.
   - En modo glass se muestran con el GlassDialog del kit (variante alert para
     confirmar; diálogo con GlassInput para pedir texto).
   - En Rendimiento se conserva el window.confirm / window.prompt nativo. */

type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  /** Texto exacto del window.confirm en Rendimiento (por defecto, el título). */
  plain?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

type PromptOptions = {
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Texto exacto del window.prompt en Rendimiento (por defecto, el título). */
  plain?: string;
  onSubmit: (value: string) => void;
};

type Pending =
  | { id: number; kind: 'confirm'; options: ConfirmOptions }
  | { id: number; kind: 'prompt'; options: PromptOptions }
  | null;

let pending: Pending = null;
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: Pending) {
  pending = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => pending;

export function confirmAction(options: ConfirmOptions) {
  if (useStore.getState().mode !== 'glass') {
    if (window.confirm(options.plain ?? options.title)) options.onConfirm();
    return;
  }
  publish({ id: nextId++, kind: 'confirm', options });
}

export function promptAction(options: PromptOptions) {
  if (useStore.getState().mode !== 'glass') {
    const value = window.prompt(options.plain ?? options.title, options.initialValue);
    if (value !== null) options.onSubmit(value);
    return;
  }
  publish({ id: nextId++, kind: 'prompt', options });
}

function ConfirmDialog({ options }: { options: ConfirmOptions }) {
  const accept = () => {
    const run = options.onConfirm;
    publish(null);
    run();
  };
  return (
    <GlassDialog
      alert
      open
      onOpenChange={(open) => {
        if (!open) publish(null);
      }}
    >
      <GlassDialogContent className="glass-dialog-pane">
        <GlassDialogTitle>{options.title}</GlassDialogTitle>
        {options.description && (
          <GlassDialogDescription>{options.description}</GlassDialogDescription>
        )}
        <GlassDialogFooter>
          <GlassDialogClose variant="quiet">{options.cancelLabel ?? 'Cancelar'}</GlassDialogClose>
          <GlassDialogClose variant="solid" onClick={accept}>
            {options.confirmLabel ?? 'Aceptar'}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

function PromptDialog({ options }: { options: PromptOptions }) {
  const [value, setValue] = useState(options.initialValue ?? '');
  const accept = () => {
    const next = value;
    publish(null);
    options.onSubmit(next);
  };
  return (
    <GlassDialog
      open
      onOpenChange={(open) => {
        if (!open) publish(null);
      }}
    >
      <GlassDialogContent className="glass-dialog-pane">
        <GlassDialogTitle>{options.title}</GlassDialogTitle>
        {options.label && <GlassDialogDescription>{options.label}</GlassDialogDescription>}
        <div
          className="glass-prompt-field"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              accept();
            }
          }}
        >
          <GlassInput
            autoFocus
            className="w-full"
            value={value}
            onValueChange={(next) => setValue(next)}
            placeholder={options.placeholder}
            clearLabel="Limpiar"
          />
        </div>
        <GlassDialogFooter>
          <GlassDialogClose variant="quiet">{options.cancelLabel ?? 'Cancelar'}</GlassDialogClose>
          <GlassDialogClose variant="solid" onClick={accept}>
            {options.confirmLabel ?? 'Aceptar'}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/** Envoltorio de diálogo glass para los modales existentes: conserva su
    marcado interno (.modal-header/.modal-body/.modal-footer) y usa el
    GlassDialog del kit como superficie. El contenido largo va en .modal-body
    (que hace de hijo con scroll); el panel del kit nunca scrollea. */
export function GlassModal({
  onClose,
  className = '',
  onKeyDown,
  children,
}: {
  onClose: () => void;
  className?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  return (
    <GlassDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <GlassDialogContent onKeyDown={onKeyDown} className={`glass-dialog-pane ${className}`.trim()}>
        {children}
      </GlassDialogContent>
    </GlassDialog>
  );
}

/** Montado una vez en App: pinta la confirmación o el prompt pendientes. */
export function GlassDialogs() {
  const state = useSyncExternalStore(subscribe, snapshot, () => null);
  if (!state) return null;
  if (state.kind === 'confirm') return <ConfirmDialog key={state.id} options={state.options} />;
  return <PromptDialog key={state.id} options={state.options} />;
}
