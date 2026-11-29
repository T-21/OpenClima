import { describe, expect, it } from 'vitest';
import { computeCcc, defaultConfig, dewPoint, interpolateCurve, rtcCorrection, stickyCeil, configSchema } from '../src/index.js';
import { Sim } from './helpers.js';

describe('config', () => {
  it('fills every default from an empty document', () => {
    const c = configSchema.parse({});
    expect(c.control.mode).toBe('active');
    expect(c.softStart.restartAfterDefrost).toBe(true);
    expect(c.zones.z2.name).toBe('Zone 2');
    expect(c.sensors.roomTemp.z1.key).toBe('zones.z1.thermostatTemp');
  });
});

describe('CCC', () => {
  const cfg = defaultConfig().ccc.z1;
  it('interpolates between points and holds the ends', () => {
    expect(interpolateCurve(cfg.points, 15)).toBe(25);
    expect(interpolateCurve(cfg.points, 20)).toBe(25);
    expect(interpolateCurve(cfg.points, -20)).toBe(38);
    expect(interpolateCurve(cfg.points, 10)).toBeCloseTo(27.5);
    expect(interpolateCurve(cfg.points, -2.5)).toBeCloseTo(34);
  });
  it('rejects a curve where water rises with outside temperature', () => {
    expect(computeCcc({ enabled: true, points: [{ outside: 15, water: 40 }, { outside: -10, water: 30 }] }, 0).state).toBe('invalid_curve');
  });
  it('needs an outside temperature', () => {
    expect(computeCcc({ ...cfg, enabled: true }, undefined).state).toBe('no_outside_temp');
  });
});

describe('RTC', () => {
  const r = defaultConfig().rtc.z1;
  it('applies bands', () => {
    expect(rtcCorrection(r, 0)).toBe(0);
    expect(rtcCorrection(r, 0.4)).toBe(-1);
    expect(rtcCorrection(r, 1.2)).toBe(-3);
    expect(rtcCorrection(r, -0.3)).toBe(1);
    expect(rtcCorrection(r, -0.7)).toBe(2);
    expect(rtcCorrection(r, -1.5)).toBe(3);
    expect(rtcCorrection(r, -2.5)).toBe(6);
  });
  it('interpolates towards the extreme correction', () => {
    const c = { ...r, extreme: { dt: -2, correction: 7, interpolate: true } };
    expect(rtcCorrection(c, -1.5)).toBeCloseTo(5);
  });
});

describe('RTC hysteresis', () => {
  it('keeps the band while the room hovers on its boundary', () => {
    const s = new Sim((c) => {
      c.rtc.z1.enabled = true;
      c.rtc.z1.roomSetpoint = 21;
    });
    const room = (v: number) => (s.inputs.roomTemp.z1 = { value: v, ts: s.now, stale: false, origin: 'binding' });
    room(20.4);
    expect(s.step().status.zones.z1.rtc).toBe(2);
    room(20.45);
    expect(s.step().status.zones.z1.rtc).toBe(2);
    room(20.5);
    expect(s.step().status.zones.z1.rtc).toBe(2);
    room(20.4);
    expect(s.step().status.zones.z1.rtc).toBe(2);
    room(20.55);
    expect(s.step().status.zones.z1.rtc).toBe(1);
  });
});

describe('helpers', () => {
  it('dew point', () => {
    expect(dewPoint(25, 60)).toBeCloseTo(16.7, 0);
  });
  it('sticky ceil holds near the boundary', () => {
    expect(stickyCeil(27.05, undefined)).toBe(28);
    expect(stickyCeil(26.95, 28)).toBe(28); // within 0.3 below the boundary of 27
    expect(stickyCeil(26.6, 28)).toBe(27);
    expect(stickyCeil(28.2, 28)).toBe(28);
    expect(stickyCeil(28.4, 28)).toBe(29);
  });
});

describe('heat pipeline', () => {
  it('sends CCC + RTC as integer setpoint in direct mode', () => {
    const s = new Sim((c) => {
      c.zones.z1.control = true;
      c.ccc.z1.enabled = true;
      c.rtc.z1.enabled = true;
      c.rtc.z1.roomSetpoint = 21;
    });
    s.inputs.roomTemp.z1 = { value: 20.3, ts: s.now, stale: false, origin: 'binding' };
    const r = s.step();
    // CCC at 5 °C outside = 30, RTC dt -0.7 → +2
    expect(r.status.zones.z1.ccc).toBe(30);
    expect(r.status.zones.z1.rtc).toBe(2);
    expect(r.desired.heat.z1).toEqual({ kind: 'direct', value: 32 });
  });

  it('does not touch zones that are not controlled', () => {
    const s = new Sim((c) => {
      c.ccc.z1.enabled = true;
    });
    expect(s.step().desired.heat.z1).toBeUndefined();
  });

  it('suppresses flapping around a half degree', () => {
    const s = new Sim((c) => {
      c.zones.z1.control = true;
      c.zones.z1.manualSetpoint = 30;
      c.rtc.z1.enabled = true;
      c.rtc.z1.hot = [];
      c.rtc.z1.cold = [{ dt: -0.3, correction: 0.6 }];
    });
    s.inputs.roomTemp.z1 = { value: 21, ts: s.now, stale: false, origin: 'binding' };
    expect(s.step().desired.heat.z1?.value).toBe(30);
    // 30.6 rounds to 31 but does not pass the deadband (0.5 + 0.3)
    s.inputs.roomTemp.z1 = { value: 20.6, ts: s.now, stale: false, origin: 'binding' };
    const r = s.step();
    expect(r.desired.heat.z1?.value).toBe(30);
    expect(r.status.zones.z1.held).toBe('deadband');
  });

  it('holds a reversal but lets a big jump through', () => {
    const s = new Sim((c) => {
      c.zones.z1.control = true;
      c.zones.z1.manualSetpoint = 30;
    });
    s.step();
    s.cfg.zones.z1.manualSetpoint = 32;
    expect(s.step().desired.heat.z1?.value).toBe(32);
    s.cfg.zones.z1.manualSetpoint = 31;
    expect(s.step().status.zones.z1.held).toBe('reversal_hold');
    s.now += 300_000;
    expect(s.step().desired.heat.z1?.value).toBe(31);
    s.cfg.zones.z1.manualSetpoint = 26;
    expect(s.step().desired.heat.z1?.value).toBe(26);
  });

  it('clamps to the configured limits', () => {
    const s = new Sim((c) => {
      c.zones.z1.control = true;
      c.zones.z1.manualSetpoint = 70;
      c.control.heatSetpointMax = 45;
    });
    expect(s.step().desired.heat.z1?.value).toBe(45);
  });

  it('sends a shift in curve mode', () => {
    const s = new Sim(
      (c) => {
        c.zones.z1.control = true;
        c.zones.z1.manualShift = 1;
        c.nightReduction.enabled = true;
        c.nightReduction.active = true;
        c.nightReduction.waterCorrection = -3;
      },
      { heatControl: 'curve' },
    );
    s.hp.zones.z1.heatRequest = 0;
    expect(s.step().desired.heat.z1).toEqual({ kind: 'shift', value: -2 });
  });

  it('holds the setpoint during defrost', () => {
    const s = new Sim((c) => {
      c.zones.z1.control = true;
      c.zones.z1.manualSetpoint = 30;
    });
    s.step();
    s.hp.defrosting = true;
    s.cfg.zones.z1.manualSetpoint = 34;
    expect(s.step().desired.heat.z1?.value).toBe(30);
    s.hp.defrosting = false;
    expect(s.step().desired.heat.z1?.value).toBe(34);
  });
});

describe('SoftStart', () => {
  const mk = () =>
    new Sim((c) => {
      c.zones.z1.control = true;
      c.zones.z1.manualSetpoint = 30;
      c.softStart.enabled = true;
      c.softStart.startupDurationSec = 300;
      c.softStart.totalDurationSec = 900;
      c.softStart.endingStepDelaySec = 60;
      c.softStart.maxRestarts = 0;
    });

  it('lowers the setpoint right after a compressor start', () => {
    const s = mk();
    s.step();
    s.hp.compressorHz = 50;
    s.hp.outletTemp = 26.4;
    const r = s.step();
    // outlet 26.4 → ceil 27 + 1 = 28 → correction -2
    expect(r.status.functions.softStart?.state).toBe('startup');
    expect(r.status.zones.z1.softStart).toBe(-2);
    expect(r.desired.heat.z1?.value).toBe(28);
  });

  it('never goes lower than base - 5', () => {
    const s = mk();
    s.hp.compressorHz = 50;
    s.hp.outletTemp = 20;
    expect(s.step().status.zones.z1.softStart).toBe(-5);
  });

  it('goes through all phases and ends without correction', () => {
    const s = mk();
    s.hp.compressorHz = 50;
    s.hp.outletTemp = 26.4;
    s.run(320);
    s.hp.compressorHz = 20;
    s.run(30);
    expect(s.last.status.functions.softStart?.state).toBe('stable');
    // stable: outlet 26.4 → 27 - 1 = 26 → correction -4
    expect(s.last.status.zones.z1.softStart).toBe(-4);
    s.run(700, 10);
    expect(['ending', 'done']).toContain(s.last.status.functions.softStart?.state);
    s.run(400, 10);
    expect(s.last.status.functions.softStart?.state).toBe('done');
    expect(s.last.status.zones.z1.softStart).toBe(0);
  });

  it('does not flip on outlet temperature noise', () => {
    const s = mk();
    s.hp.compressorHz = 20;
    s.hp.outletTemp = 27.05;
    s.run(400);
    const before = s.events('heat.target').length;
    for (let i = 0; i < 40; i++) {
      s.hp.outletTemp = i % 2 ? 26.95 : 27.05;
      s.step(10);
    }
    expect(s.events('heat.target').length - before).toBe(0);
  });

  it('restarts after a defrost when enabled', () => {
    const s = mk();
    s.hp.compressorHz = 50;
    s.hp.outletTemp = 26.4;
    s.run(400);
    s.hp.defrosting = true;
    s.step();
    expect(s.last.status.functions.softStart?.state).toBe('defrost');
    s.hp.defrosting = false;
    s.step();
    expect(s.last.status.functions.softStart?.state).toBe('startup');
  });
});

describe('DHW run', () => {
  it('switches to DHW only, forces the run and restores the mode', () => {
    const s = new Sim((c) => {
      c.dhw.restoreDelayMin = 1;
    });
    s.step(5, [{ type: 'startDhwRun', kind: 'force', owner: 'test' }]);
    expect(s.hp.operatingMode).toBe('dhw');
    s.step();
    expect(s.hp.forceDhw).toBe(true);
    s.hp.valve = 'dhw';
    s.run(60);
    // tank reached target, unit ends the forced run
    s.hp.dhwTemp = 50;
    s.hp.forceDhw = false;
    s.hp.valve = 'room';
    s.step();
    expect(s.last.status.functions.dhwRun?.state).toBe('force:finishing');
    expect(s.hp.operatingMode).toBe('dhw');
    s.run(70);
    expect(s.hp.operatingMode).toBe('heat_dhw');
    expect(s.last.status.functions.dhwRun?.state).toBe('idle');
  });

  it('keeps a user mode change for after the run', () => {
    const s = new Sim();
    s.step(5, [{ type: 'startDhwRun', kind: 'force', owner: 'test' }]);
    const r = s.step(5, [{ type: 'userSet', channel: 'operatingMode', value: 'heat' }]);
    expect(r.absorbed).toContain('operatingMode');
    s.step(5, [{ type: 'stopDhwRun', owner: 'test' }]);
    s.run(20);
    expect(s.hp.operatingMode).toBe('heat');
  });
});

describe('scheduler', () => {
  it('fires once at the set time and honours conditions', () => {
    const s = new Sim((c) => {
      c.ui.timezone = 'UTC';
      c.schedules = [
        { id: 'a', enabled: true, name: 'morning', days: [0, 1, 2, 3, 4, 5, 6], time: '10:01', action: { type: 'roomSetpoint', zone: 'z1', value: 22 }, ensurePowerOn: false, conditions: [] },
        { id: 'b', enabled: true, name: 'blocked', days: [0, 1, 2, 3, 4, 5, 6], time: '10:01', action: { type: 'power', value: false }, ensurePowerOn: false, conditions: [{ type: 'outsideBelow', value: 10 }] },
      ];
    });
    s.run(120);
    const fired = s.log.flatMap((r) => r.scheduled);
    expect(fired).toHaveLength(1);
    expect(fired[0]?.action).toEqual({ type: 'roomSetpoint', zone: 'z1', value: 22 });
    expect(s.events('scheduler.blocked')).toHaveLength(1);
  });
});

describe('Solar²DHW', () => {
  it('starts on sustained export and restores the DHW target', () => {
    const s = new Sim((c) => {
      c.solar2dhw.enabled = true;
      c.solar2dhw.sustainSec = 60;
      c.solar2dhw.completionDelayMin = 1;
      c.solar2dhw.dhwTarget = 58;
      c.dhw.restoreDelayMin = 0;
    });
    s.inputs.gridPowerKw = { value: -2.5, ts: s.now, stale: false, origin: 'binding' };
    s.run(90);
    expect(s.last.status.functions.solar2dhw?.state).toBe('running');
    expect(s.hp.dhwTarget).toBe(58);
    s.hp.dhwTemp = 58;
    s.hp.forceDhw = false;
    s.run(120);
    expect(s.last.status.functions.solar2dhw?.active).toBe(false);
    s.run(30);
    expect(s.hp.dhwTarget).toBe(50);
    s.run(300);
    expect(s.last.status.functions.solar2dhw?.state).toBe('done_today');
  });
});

describe('RTC automation', () => {
  it('pauses heating when too warm and resumes', () => {
    const s = new Sim(
      (c) => {
        c.rtcAutomation.enabled = true;
        c.rtcAutomation.offAboveDt = 1;
        c.rtcAutomation.onBelowDt = 0;
      },
      { operatingMode: 'heat' },
    );
    s.inputs.roomTemp.z1 = { value: 22.2, ts: s.now, stale: false, origin: 'binding' };
    s.step();
    expect(s.hp.power).toBe(false);
    s.inputs.roomTemp.z1 = { value: 21.5, ts: s.now, stale: false, origin: 'binding' };
    s.step();
    expect(s.hp.power).toBe(false);
    s.inputs.roomTemp.z1 = { value: 20.9, ts: s.now, stale: false, origin: 'binding' };
    s.step();
    s.step();
    expect(s.hp.power).toBe(true);
  });
});

describe('cool', () => {
  it('stays above the dew point', () => {
    const s = new Sim(
      (c) => {
        c.cool.enabled = true;
        c.cool.setpoint = 15;
      },
      { operatingMode: 'cool', coolControl: 'direct' },
    );
    s.inputs.coolRoomTemp = { value: 25, ts: s.now, stale: false, origin: 'binding' };
    s.inputs.roomHumidity = { value: 60, ts: s.now, stale: false, origin: 'binding' };
    const r = s.step();
    expect(r.desired.cool.z1).toBe(19); // dew 16.7 + 2 → 18.7 → 19
  });
});
