import type { ComponentChildren } from 'preact';
import { AlertIcon, ArchiveIcon, PageXIcon, PauseIcon } from './icons';

export type StatusPillKind = 'active' | 'paused' | 'page' | 'stock' | 'degraded' | 'error';

interface StatusPillProps {
  kind: StatusPillKind;
  label?: ComponentChildren;
}

const DEFAULT_LABEL: Record<StatusPillKind, string> = {
  active: 'Live · checking',
  paused: 'Paused',
  page: 'Page gone',
  stock: 'Discontinued',
  degraded: 'Degraded',
  error: 'Errors',
};

const KIND_CLASS: Record<StatusPillKind, string> = {
  active: 'is-active',
  paused: 'is-paused',
  page: 'is-paused-page',
  stock: 'is-paused-stock',
  degraded: 'is-degraded',
  error: 'is-error',
};

export function StatusPill({ kind, label }: StatusPillProps) {
  const text = label ?? DEFAULT_LABEL[kind];
  return (
    <span class={`status-pill ${KIND_CLASS[kind]}`}>
      {kind === 'active' && (
        <span class="status-pill-bars">
          <i />
          <i />
          <i />
        </span>
      )}
      {kind === 'page' && <PageXIcon size={11} />}
      {kind === 'paused' && <PauseIcon size={11} />}
      {(kind === 'degraded' || kind === 'error') && <AlertIcon size={11} strokeWidth={2.5} />}
      {kind === 'stock' && <ArchiveIcon size={11} />}
      {text}
    </span>
  );
}
