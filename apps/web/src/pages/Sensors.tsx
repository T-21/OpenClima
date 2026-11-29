import type { SensorReading } from '@openclima/core';
import { useEffect, useMemo, useState } from 'react';
import { api, useStore, type Snapshot } from '../api';
import { SaveBar, useDraft } from '../components/form';
import { fmt, NumberInput, Pill, Row, Select, TextInput, Toggle } from '../components/ui';
import { useT } from '../i18n';

type Role = 'outsideTemp' | 'roomTemp.z1' | 'roomTemp.z2' | 'coolRoomTemp' | 'roomHumidity' | 'gridPower';
const ROLES: Role[] = ['outsideTemp', 'roomTemp.z1', 'roomTemp.z2', 'coolRoomTemp', 'roomHumidity', 'gridPower'];
const FALLBACK: Partial<Record<Role, boolean>> = { outsideTemp: true, 'roomTemp.z1': true, 'roomTemp.z2': true };

const cfgPath = (r: Role) => (r.startsWith('roomTemp') ? `sensors.roomTemp.${r.split('.')[1]}` : `sensors.${r}`);

function reading(s: Snapshot, r: Role): SensorReading {
  if (r === 'roomTemp.z1') return s.inputs.roomTemp.z1;
  if (r === 'roomTemp.z2') return s.inputs.roomTemp.z2;
  if (r === 'gridPower') return s.inputs.gridPowerKw;
  return s.inputs[r];
}

function hpKeys(s: Snapshot): { value: string; label: string }[] {
  const base = [
    { value: 'outsideTemp', label: 'Outside_Temp' },
    { value: 'zones.z1.thermostatTemp', label: 'Room_Thermostat_Temp' },
    { value: 'zones.z2.thermostatTemp', label: 'Second_Room_Thermostat_Temp' },
  ];
  const raw = Object.entries(s.hp.raw)
    .filter(([k, v]) => typeof v === 'number' && (k.startsWith('1wire/') || k.startsWith('s0/') || k.startsWith('main/')))
    .map(([k, v]) => ({ value: k, label: `${k} (${v})` }))
    .sort((a, b) => (a.value.startsWith('main/') ? 1 : 0) - (b.value.startsWith('main/') ? 1 : 0) || a.value.localeCompare(b.value));
  return [...base, ...raw];
}

function RoleEditor({ s, role, topics, entities }: { s: Snapshot; role: Role; topics: { topic: string; payload: string }[]; entities: { entityId: string; name: string; state: string; unit?: string }[] }) {
  const t = useT();
  const p = cfgPath(role);
  const fields = ['source', 'key', 'topic', 'jsonPath', 'entityId', 'attribute', 'scale', 'offset', 'maxAgeSec', 'smoothing', 'fallbackToHeatpump', ...(role === 'gridPower' ? ['unit', 'sign'] : [])];
  const d = useDraft(fields.map((f) => `${p}.${f}`));
  const g = (f: string) => d.draft[`${p}.${f}`];
  const set = (f: string, v: unknown) => d.set(`${p}.${f}`, v);
  const src = String(g('source') ?? 'none');
  const r = reading(s, role);
  const unit = role === 'roomHumidity' ? '%' : role === 'gridPower' ? 'kW' : '°C';
  const preview = src === 'mqtt' ? topics.find((x) => x.topic === g('topic'))?.payload : undefined;
  const listId = `topics-${role}`;
  return (
    <div className="surface mb-4 p-5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[16px] font-semibold">{t(`sensors.role.${role}`)}</h2>
        <div className="flex items-center gap-2 text-[14px]">
          <span className="t-3">{t('sensors.now')}</span>
          <span className="num text-[20px] font-semibold">{fmt(r.value, role === 'gridPower' ? 2 : 1)}</span>
          <span className="t-3">{unit}</span>
          {r.stale && r.value !== undefined && <Pill tone="warn">{t('sensors.stale')}</Pill>}
          {!r.stale && r.origin === 'heatpump' && src !== 'heatpump' && <Pill>{t('sensors.fromHp')}</Pill>}
        </div>
      </div>
      <Row label={t('sensors.source')}>
        <Select
          ariaLabel={t('sensors.source')}
          value={src}
          onChange={(v) => set('source', v)}
          options={(['none', 'heatpump', 'mqtt', 'homeassistant'] as const).map((v) => ({ value: v, label: t(`sensors.${v}`) }))}
        />
      </Row>
      {src === 'heatpump' && (
        <Row label={t('sensors.key')}>
          <Select ariaLabel={t('sensors.key')} className="max-w-[22rem]" value={String(g('key') ?? '')} onChange={(v) => set('key', v)} options={[{ value: '', label: t('sensors.pick') }, ...hpKeys(s)]} />
        </Row>
      )}
      {src === 'mqtt' && (
        <>
          <Row label={t('sensors.topic')} hint={preview !== undefined ? `${t('sensors.now')}: ${preview.slice(0, 120)}` : undefined}>
            <TextInput ariaLabel={t('sensors.topic')} list={listId} className="w-80 max-w-full" value={String(g('topic') ?? '')} onChange={(v) => set('topic', v)} placeholder="home/livingroom/temperature" />
            <datalist id={listId}>
              {topics.slice(0, 300).map((x) => (
                <option key={x.topic} value={x.topic}>
                  {x.payload.slice(0, 40)}
                </option>
              ))}
            </datalist>
          </Row>
          <Row label={t('sensors.jsonPath')} hint="temperature · data.0.value">
            <TextInput ariaLabel={t('sensors.jsonPath')} className="w-56" value={String(g('jsonPath') ?? '')} onChange={(v) => set('jsonPath', v)} />
          </Row>
        </>
      )}
      {src === 'homeassistant' && (
        <>
          <Row label={t('sensors.entity')} hint={s.ha.state !== 'connected' ? `Home Assistant: ${s.ha.state}` : undefined}>
            <Select
              ariaLabel={t('sensors.entity')}
              className="max-w-[24rem]"
              value={String(g('entityId') ?? '')}
              onChange={(v) => set('entityId', v)}
              options={[{ value: '', label: t('sensors.pick') }, ...entities.map((e) => ({ value: e.entityId, label: `${e.name} (${e.state}${e.unit ? ` ${e.unit}` : ''})` }))]}
            />
          </Row>
          <Row label={t('sensors.attribute')} hint="current_temperature">
            <TextInput ariaLabel={t('sensors.attribute')} className="w-56" value={String(g('attribute') ?? '')} onChange={(v) => set('attribute', v)} />
          </Row>
        </>
      )}
      {src !== 'none' && (
        <>
          {role === 'gridPower' && (
            <>
              <Row label={t('sensors.unit')}>
                <Select ariaLabel={t('sensors.unit')} value={String(g('unit') ?? 'W')} onChange={(v) => set('unit', v)} options={[{ value: 'W', label: 'W' }, { value: 'kW', label: 'kW' }]} />
              </Row>
              <Row label={t('sensors.sign')}>
                <Select ariaLabel={t('sensors.sign')} value={String(g('sign') ?? 'importPositive')} onChange={(v) => set('sign', v)} options={[{ value: 'importPositive', label: t('sensors.import') }, { value: 'exportPositive', label: t('sensors.export') }]} />
              </Row>
            </>
          )}
          <Row label={`${t('sensors.scale')} / ${t('sensors.offset')}`}>
            <NumberInput ariaLabel={t('sensors.scale')} value={Number(g('scale') ?? 1)} step={0.1} onChange={(v) => set('scale', v)} />
            <NumberInput ariaLabel={t('sensors.offset')} value={Number(g('offset') ?? 0)} step={0.1} onChange={(v) => set('offset', v)} />
          </Row>
          <Row label={t('sensors.maxAge')}>
            <NumberInput ariaLabel={t('sensors.maxAge')} value={Number(g('maxAgeSec') ?? 1800) / 60} step={1} min={1} onChange={(v) => set('maxAgeSec', Math.round(v * 60))} />
          </Row>
          {role !== 'gridPower' && (
            <Row label={t('sensors.smoothing')}>
              <Select ariaLabel={t('sensors.smoothing')} value={String(g('smoothing') ?? 'none')} onChange={(v) => set('smoothing', v)} options={[{ value: 'none', label: '–' }, { value: 'light', label: 'light' }, { value: 'strong', label: 'strong' }]} />
            </Row>
          )}
          {FALLBACK[role] && src !== 'heatpump' && (
            <Row label={t('sensors.fallback')}>
              <Toggle label={t('sensors.fallback')} checked={g('fallbackToHeatpump') !== false} onChange={(v) => set('fallbackToHeatpump', v)} />
            </Row>
          )}
        </>
      )}
      <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
    </div>
  );
}

export function SensorsPage() {
  const s = useStore((x) => x.snap);
  const t = useT();
  const [topics, setTopics] = useState<{ topic: string; payload: string }[]>([]);
  const [entities, setEntities] = useState<{ entityId: string; name: string; state: string; unit?: string }[]>([]);
  const haState = s?.ha.state;
  useEffect(() => {
    void api<{ topic: string; payload: string }[]>('mqtt/topics').then(setTopics).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (haState === 'connected') void api<typeof entities>('ha/entities').then(setEntities).catch(() => undefined);
  }, [haState]);
  const roles = useMemo(() => ROLES.filter((r) => r !== 'roomTemp.z2' || s?.hp.activeZones !== 'z1'), [s?.hp.activeZones]);
  if (!s) return null;
  return (
    <div>
      <h1 className="mb-1 metric text-[38px] md:text-[44px]">{t('sensors.title')}</h1>
      <p className="t-2 mb-5 max-w-[72ch] text-[14.5px]">{t('sensors.intro')}</p>
      {roles.map((r) => (
        <RoleEditor key={r} s={s} role={r} topics={topics} entities={entities} />
      ))}
    </div>
  );
}
