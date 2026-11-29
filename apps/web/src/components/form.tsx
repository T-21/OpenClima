import type { Config } from '@openclima/core';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { patchConfig, useStore } from '../api';
import { useT } from '../i18n';
import { Button, NumberInput, Row, Select, TextInput, toast, Toggle } from './ui';

export function getAt(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), obj);
}

export function patchFor(path: string, value: unknown): Record<string, unknown> {
  const parts = path.split('.');
  const root: Record<string, unknown> = {};
  let o = root;
  parts.forEach((p, i) => {
    if (i === parts.length - 1) o[p] = value;
    else o = (o[p] = {}) as Record<string, unknown>;
  });
  return root;
}

function merge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? merge(out[k] as Record<string, unknown>, v as Record<string, unknown>) : v;
  }
  return out;
}

export type FieldDef =
  | { kind: 'number'; path: string; label: string; hint?: string; unit?: string; step?: number; min?: number; max?: number; scale?: number }
  | { kind: 'bool'; path: string; label: string; hint?: string }
  | { kind: 'select'; path: string; label: string; hint?: string; options: { value: string; label: string }[]; numeric?: boolean }
  | { kind: 'text'; path: string; label: string; hint?: string; placeholder?: string; type?: string };

/**
 * Edits a set of config paths as a draft; nothing is sent until Save.
 * Server updates replace the draft as long as the user has not edited it.
 */
export function useDraft(paths: string[]) {
  const cfg = useStore((s) => s.snap?.config);
  const server = useMemo(() => Object.fromEntries(paths.map((p) => [p, getAt(cfg, p)])), [cfg, paths.join('|')]);
  const [draft, setDraft] = useState<Record<string, unknown>>(server);
  const [dirty, setDirty] = useState(false);
  const t = useT();
  useEffect(() => {
    if (!dirty) setDraft(server);
  }, [JSON.stringify(server)]);
  return {
    draft,
    dirty,
    set: (path: string, v: unknown) => {
      setDraft((d) => ({ ...d, [path]: v }));
      setDirty(true);
    },
    reset: () => {
      setDraft(server);
      setDirty(false);
    },
    save: async () => {
      let patch: Record<string, unknown> = {};
      for (const [p, v] of Object.entries(draft)) if (JSON.stringify(v) !== JSON.stringify(server[p])) patch = merge(patch, patchFor(p, v));
      try {
        const r = await patchConfig(patch);
        if (r.ok) {
          setDirty(false);
          toast(t('saved'));
        } else toast(r.message ?? 'Error', 'warn');
      } catch (e) {
        toast((e as Error).message, 'warn');
      }
    },
  };
}

export function FieldRows({ fields, draft, set }: { fields: FieldDef[]; draft: Record<string, unknown>; set: (p: string, v: unknown) => void }) {
  return (
    <div>
      {fields.map((f) => {
        const v = draft[f.path];
        let control: ReactNode = null;
        if (f.kind === 'number') {
          const scale = f.scale ?? 1;
          control = <NumberInput ariaLabel={f.label} value={Number(v ?? 0) / scale} step={f.step} min={f.min} max={f.max} unit={f.unit} onChange={(n) => set(f.path, n * scale)} />;
        } else if (f.kind === 'bool') control = <Toggle label={f.label} checked={v === true} onChange={(b) => set(f.path, b)} />;
        else if (f.kind === 'select')
          control = <Select ariaLabel={f.label} className="max-w-[min(100%,22rem)]" value={String(v ?? '')} options={f.options} onChange={(s) => set(f.path, f.numeric ? Number(s) : s)} />;
        else control = <TextInput ariaLabel={f.label} className="w-full sm:w-72" type={f.type} placeholder={f.placeholder} value={String(v ?? '')} onChange={(s) => set(f.path, s)} />;
        return (
          <Row key={f.path} label={f.label} hint={f.hint}>
            {control}
          </Row>
        );
      })}
    </div>
  );
}

export function SaveBar({ dirty, onSave, onReset }: { dirty: boolean; onSave: () => void; onReset: () => void }) {
  const t = useT();
  if (!dirty) return null;
  return (
    <div className="sticky bottom-[84px] z-10 mt-4 flex items-center justify-end gap-2 rounded-[14px] border b-line bg-[var(--panel-2)] py-2 pl-4 pr-2 shadow-[0_12px_30px_rgba(0,0,0,0.45)] md:bottom-4">
      <span className="t-2 mr-auto flex items-center gap-2 text-[13px] font-semibold">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-warn)]" />
        {t('unsaved')}
      </span>
      <Button kind="ghost" size="sm" onClick={onReset}>
        {t('cancel')}
      </Button>
      <Button kind="primary" size="sm" onClick={onSave}>
        {t('save')}
      </Button>
    </div>
  );
}

export function ConfigForm({ fields, children }: { fields: FieldDef[]; children?: ReactNode }) {
  const d = useDraft(fields.map((f) => f.path));
  return (
    <div>
      <FieldRows fields={fields} draft={d.draft} set={d.set} />
      {children}
      <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
    </div>
  );
}

export type { Config };
