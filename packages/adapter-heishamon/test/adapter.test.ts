import { describe, expect, it } from 'vitest';
import { detectPrefixes, dutyPercentToRaw, dutyRawToPercent, HeishaMonAdapter } from '../src/index.js';

function mk() {
  const sent: [string, string][] = [];
  const a = new HeishaMonAdapter({ prefix: 'panasonic_heat_pump', commandIntervalMs: 1000, commandTimeoutMs: 5000, commandRetries: 1 }, (t, p) => sent.push([t, p]));
  const events: string[] = [];
  a.onEvent((e) => events.push(e.code));
  return { a, sent, events };
}

describe('HeishaMon adapter', () => {
  it('maps topics to the model', () => {
    const { a } = mk();
    const t0 = 1_000_000;
    a.handleMessage('panasonic_heat_pump/LWT', 'Online', t0);
    a.handleMessage('panasonic_heat_pump/main/Heatpump_State', '1', t0);
    a.handleMessage('panasonic_heat_pump/main/Operating_Mode_State', '8', t0);
    a.handleMessage('panasonic_heat_pump/main/ThreeWay_Valve_State', '1', t0);
    a.handleMessage('panasonic_heat_pump/main/Heating_Mode', '1', t0);
    a.handleMessage('panasonic_heat_pump/main/Max_Pump_Duty', '254', t0);
    a.handleMessage('panasonic_heat_pump/main/Heat_Pump_Model', '8', t0);
    a.handleMessage('panasonic_heat_pump/1wire/28-0001', '21.5', t0);
    const s = a.state;
    expect(s.online).toBe(true);
    expect(s.power).toBe(true);
    expect(s.operatingMode).toBe('auto_dhw');
    expect(s.autoSubMode).toBe('cool');
    expect(s.valve).toBe('dhw');
    expect(s.heatControl).toBe('direct');
    expect(s.pumpMaxDutyPercent).toBe(100);
    expect(s.model.name).toContain('WH-UD09JE5');
    expect(s.raw['1wire/28-0001']).toBe(21.5);
  });

  it('sends a direct setpoint with SetCurves and waits for confirmation', () => {
    const { a, sent, events } = mk();
    const t0 = 1_000_000;
    a.handleMessage('panasonic_heat_pump/main/Heatpump_State', '1', t0);
    a.handleMessage('panasonic_heat_pump/main/Z1_Water_Target_Temp', '30', t0);
    a.setHeat('z1', { kind: 'direct', value: 27 }, 'test', t0);
    expect(sent).toEqual([['panasonic_heat_pump/commands/SetCurves', '{"zone1":{"heat":{"target":{"high":27}}}}']]);
    a.handleMessage('panasonic_heat_pump/main/Z1_Water_Target_Temp', '27', t0 + 2000);
    a.process(t0 + 2100);
    expect(events).toContain('command.confirmed');
  });

  it('retries and then fails an unconfirmed command', () => {
    const { a, sent, events } = mk();
    a.setChannel('quietLevel', 2, 'test', 0);
    a.process(6000);
    a.process(7100);
    expect(sent.length).toBe(2);
    a.process(13000);
    expect(events).toContain('command.failed');
  });

  it('rate limits and coalesces', () => {
    const { a, sent } = mk();
    a.setChannel('dhwTarget', 50, 'test', 0);
    a.setChannel('quietLevel', 1, 'test', 10);
    a.setChannel('quietLevel', 3, 'test', 20);
    expect(sent.length).toBe(1);
    a.process(1100);
    expect(sent[1]).toEqual(['panasonic_heat_pump/commands/SetQuietMode', '3']);
  });

  it('skips a command that is already set', () => {
    const { a, sent } = mk();
    a.handleMessage('panasonic_heat_pump/main/DHW_Target_Temp', '50', 0);
    a.setChannel('dhwTarget', 50, 'test', 0);
    expect(sent.length).toBe(0);
  });

  it('pump duty conversion', () => {
    expect(dutyPercentToRaw(0)).toBe(64);
    expect(dutyPercentToRaw(100)).toBe(254);
    expect(dutyRawToPercent(159)).toBe(50);
  });

  it('detects prefixes', () => {
    expect(detectPrefixes(['a/b', 'hp1/main/Heatpump_State', 'x/main/Heatpump_State'])).toEqual(['hp1', 'x']);
  });
});
