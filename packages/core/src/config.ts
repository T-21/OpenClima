import { z } from 'zod';

/**
 * The OpenClima settings document.
 *
 * Everything a user can set lives here: connection settings, function
 * settings and runtime controls such as manual setpoints. The scheduler and
 * Home Assistant change values in this document, the engine reads it.
 */

const zoneId = z.enum(['z1', 'z2']);
const num = (def: number) => z.number().finite().default(def);

export const sensorSourceSchema = z.enum(['none', 'heatpump', 'mqtt', 'homeassistant']);

export const sensorBindingSchema = z.object({
  source: sensorSourceSchema.default('none'),
  /** heatpump: field key, e.g. "outsideTemp" or "zones.z1.thermostatTemp" or raw "1wire/28-xxx". */
  key: z.string().optional(),
  /** mqtt: topic to subscribe to. */
  topic: z.string().optional(),
  /** mqtt: dotted path into a JSON payload, e.g. "temperature" or "data.0.value". Empty = plain payload. */
  jsonPath: z.string().optional(),
  /** homeassistant: entity id. */
  entityId: z.string().optional(),
  /** homeassistant: attribute instead of state. */
  attribute: z.string().optional(),
  scale: num(1),
  offset: num(0),
  /** Value is considered stale after this many seconds without an update. */
  maxAgeSec: num(1800),
  smoothing: z.enum(['none', 'light', 'strong']).default('none'),
  /** When stale or missing: fall back to the heat pump's own value (only for roles that have one). */
  fallbackToHeatpump: z.boolean().default(true),
});
export type SensorBinding = z.infer<typeof sensorBindingSchema>;

export const gridPowerBindingSchema = sensorBindingSchema.extend({
  unit: z.enum(['W', 'kW']).default('W'),
  /** How the meter reports: positive = import (most P1 meters) or positive = export. */
  sign: z.enum(['importPositive', 'exportPositive']).default('importPositive'),
});

const curvePoint = z.object({ outside: z.number(), water: z.number() });

const zoneSettings = z.object({
  name: z.string().default(''),
  /** OpenClima manages the heat request of this zone (setpoint or shift). */
  control: z.boolean().default(false),
  /** Base water setpoint in direct mode (°C). */
  manualSetpoint: num(30),
  /** Base shift in curve mode (K). */
  manualShift: num(0),
});

const cccZone = z.object({
  enabled: z.boolean().default(false),
  /** Curve points, warmest outside first. Between points the water target is interpolated. */
  points: z
    .array(curvePoint)
    .min(2)
    .max(6)
    .default([
      { outside: 15, water: 25 },
      { outside: 5, water: 30 },
      { outside: -10, water: 38 },
    ]),
});

const rtcBand = z.object({ dt: z.number(), correction: z.number() });

const rtcZone = z.object({
  enabled: z.boolean().default(false),
  roomSetpoint: num(21),
  /** Applied when room minus setpoint is at or above dt (dt > 0). Largest matching dt wins. */
  hot: z.array(rtcBand).default([
    { dt: 0.3, correction: -1 },
    { dt: 0.6, correction: -2 },
    { dt: 1.0, correction: -3 },
  ]),
  /** Applied when room minus setpoint is at or below dt (dt < 0). Most negative matching dt wins. */
  cold: z.array(rtcBand).default([
    { dt: -0.3, correction: 1 },
    { dt: -0.6, correction: 2 },
    { dt: -1.0, correction: 3 },
  ]),
  /** Very cold: correction at or below this dt. With interpolate, the step from the last cold band is linear. */
  extreme: z
    .object({ dt: z.number().default(-2), correction: z.number().default(6), interpolate: z.boolean().default(false) })
    .prefault({}),
});

export const scheduleConditionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dhwTempAbove'), value: z.number() }),
  z.object({ type: z.literal('sinceSterilizationLessThanHours'), value: z.number() }),
  z.object({ type: z.literal('sinceDhwAtTargetLessThanHours'), value: z.number() }),
  z.object({ type: z.literal('sinceLastTriggerLessThanHours'), value: z.number() }),
  z.object({ type: z.literal('outsideAbove'), value: z.number() }),
  z.object({ type: z.literal('outsideBelow'), value: z.number() }),
  z.object({ type: z.literal('roomAbove'), zone: zoneId, value: z.number() }),
  z.object({ type: z.literal('roomBelow'), zone: zoneId, value: z.number() }),
]);
export type ScheduleCondition = z.infer<typeof scheduleConditionSchema>;

export const functionIdSchema = z.enum([
  'ccc.z1',
  'ccc.z2',
  'rtc.z1',
  'rtc.z2',
  'rtcAutomation',
  'softStart',
  'softStartQuiet',
  'nightReduction',
  'pumpSpeed',
  'cool',
  'autoDhw',
  'solar2dhw',
]);
export type FunctionId = z.infer<typeof functionIdSchema>;

export const scheduleActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('power'), value: z.boolean() }),
  z.object({ type: z.literal('waterSetpoint'), zone: zoneId, value: z.number() }),
  z.object({ type: z.literal('roomSetpoint'), zone: zoneId, value: z.number() }),
  z.object({ type: z.literal('forceDhw') }),
  z.object({ type: z.literal('sterilization') }),
  z.object({ type: z.literal('quietLevel'), value: z.number().int().min(0).max(3) }),
  z.object({ type: z.literal('operatingMode'), value: z.enum(['heat', 'cool', 'auto', 'dhw', 'heat_dhw', 'cool_dhw', 'auto_dhw']) }),
  z.object({ type: z.literal('dhwTarget'), value: z.number() }),
  z.object({ type: z.literal('function'), function: functionIdSchema, value: z.boolean() }),
  z.object({ type: z.literal('nightReduction'), value: z.boolean() }),
]);
export type ScheduleAction = z.infer<typeof scheduleActionSchema>;

export const scheduleSchema = z.object({
  id: z.string(),
  enabled: z.boolean().default(true),
  name: z.string().default(''),
  /** 0 = Sunday … 6 = Saturday. */
  days: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4, 5, 6]),
  /** Local time HH:MM. */
  time: z.string().regex(/^\d{2}:\d{2}$/),
  action: scheduleActionSchema,
  /** Turn the heat pump on first if it is off. */
  ensurePowerOn: z.boolean().default(false),
  /** Each condition blocks the action when it is true. */
  conditions: z.array(scheduleConditionSchema).default([]),
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const configSchema = z.object({
  version: z.literal(1).default(1),

  control: z
    .object({
      /**
       * active: functions send commands.
       * shadow: functions run and log what they would send, nothing automatic is sent. Manual actions still work.
       * readonly: nothing is sent at all.
       */
      mode: z.enum(['active', 'shadow', 'readonly']).default('active'),
      heatSetpointMin: num(20),
      heatSetpointMax: num(55),
      /** Extra margin before an increase or decrease of the integer setpoint is sent (K). */
      deadband: num(0.3),
      /** A change in the opposite direction of the previous change is held back for this long (s). */
      reversalHoldSec: num(240),
      /** Keep the heat setpoint unchanged while the unit defrosts. */
      holdDuringDefrost: z.boolean().default(true),
    })
    .prefault({}),

  zones: z.object({ z1: zoneSettings.prefault({ name: 'Zone 1' }), z2: zoneSettings.prefault({ name: 'Zone 2' }) }).prefault({}),

  ccc: z.object({ z1: cccZone.prefault({}), z2: cccZone.prefault({}) }).prefault({}),
  rtc: z.object({ z1: rtcZone.prefault({}), z2: rtcZone.prefault({}) }).prefault({}),

  rtcAutomation: z
    .object({
      enabled: z.boolean().default(false),
      zone: zoneId.default('z1'),
      /** Switch off (or to DHW only) when the room is this much above its setpoint (K). */
      offAboveDt: num(1.0),
      /** Switch back on when the room is this much below or above its setpoint (K). Must be lower than offAboveDt. */
      onBelowDt: num(0),
      /** auto: DHW-only when the mode includes DHW, otherwise power off. */
      offAction: z.enum(['auto', 'power', 'dhwOnly']).default('auto'),
    })
    .prefault({}),

  softStart: z
    .object({
      enabled: z.boolean().default(false),
      totalDurationSec: num(1800),
      startupDurationSec: num(600),
      /** In startup the setpoint is kept at least this far above the outlet temperature (K). */
      startupMaxDt: num(1),
      startupStepDelaySec: num(60),
      stableStepDelaySec: num(120),
      endingStepDelaySec: num(300),
      /** Limits for the correction in the stable phase (K). */
      lowerLimit: num(-5),
      upperLimit: num(3),
      /** Start the cycle again after a defrost. */
      restartAfterDefrost: z.boolean().default(true),
      /** Compressor frequency regarded as relaxed. 0 = automatic (36 Hz for T-CAP below 5 °C outside, else 21 Hz). */
      relaxedHz: num(0),
      /** How often the startup phase may be repeated when the compressor stays above relaxed frequency. */
      maxRestarts: z.number().int().min(0).max(10).default(5),
      quiet: z
        .object({
          enabled: z.boolean().default(false),
          activeLevel: z.number().int().min(0).max(3).default(3),
          defaultLevel: z.number().int().min(0).max(3).default(0),
          durationMin: num(5),
        })
        .prefault({}),
    })
    .prefault({}),

  nightReduction: z
    .object({
      enabled: z.boolean().default(false),
      /** Toggled by schedules or manually. */
      active: z.boolean().default(false),
      waterCorrection: num(-2),
      /** Room setpoint offset for RTC while active (K). */
      roomOffset: num(0),
    })
    .prefault({}),

  pumpSpeed: z
    .object({
      enabled: z.boolean().default(false),
      idlePercent: num(0),
      heatPercent: num(100),
      dhwPercent: num(100),
    })
    .prefault({}),

  cool: z
    .object({
      enabled: z.boolean().default(false),
      zone: zoneId.default('z1'),
      setpoint: num(18),
      dewPointMargin: num(2),
      minSetpoint: num(16),
      overrideSafety: z.boolean().default(false),
    })
    .prefault({}),

  dhw: z
    .object({
      /** Wait before restoring the operating mode after a natural end of a DHW run (min). */
      restoreDelayMin: num(15),
      /** Do not start a forced DHW run when the tank is already this warm (°C). */
      upperThreshold: num(75),
    })
    .prefault({}),

  autoDhw: z
    .object({
      enabled: z.boolean().default(false),
      lowerThreshold: num(40),
    })
    .prefault({}),

  solar2dhw: z
    .object({
      enabled: z.boolean().default(false),
      method: z.enum(['power', 'exportToday', 'netToday']).default('power'),
      /** power: export (kW) needed to start. */
      thresholdKw: num(1.5),
      /** exportToday / netToday: energy (kWh) needed to start. */
      thresholdKwh: num(3),
      /** power: condition must hold this long (s). */
      sustainSec: num(180),
      dhwTarget: num(60),
      powerOnIfOff: z.boolean().default(false),
      useForceDhw: z.boolean().default(true),
      /** power: stop when importing again for sustainSec. */
      stopOnImport: z.boolean().default(true),
      completionDelayMin: num(10),
      maxRunsPerDay: z.number().int().min(1).max(10).default(1),
      maxDurationMin: num(180),
    })
    .prefault({}),

  sensors: z
    .object({
      outsideTemp: sensorBindingSchema.prefault({ source: 'heatpump', key: 'outsideTemp' }),
      roomTemp: z
        .object({
          z1: sensorBindingSchema.prefault({ source: 'heatpump', key: 'zones.z1.thermostatTemp' }),
          z2: sensorBindingSchema.prefault({ source: 'heatpump', key: 'zones.z2.thermostatTemp' }),
        })
        .prefault({}),
      coolRoomTemp: sensorBindingSchema.prefault({}),
      roomHumidity: sensorBindingSchema.prefault({}),
      gridPower: gridPowerBindingSchema.prefault({ maxAgeSec: 120 }),
    })
    .prefault({}),

  schedules: z.array(scheduleSchema).default([]),

  stats: z.object({ degreeDayBase: num(18) }).prefault({}),

  mqtt: z
    .object({
      url: z.string().default(''),
      username: z.string().default(''),
      password: z.string().default(''),
      clientId: z.string().default(''),
      rejectUnauthorized: z.boolean().default(true),
    })
    .prefault({}),

  heishamon: z
    .object({
      prefix: z.string().default('panasonic_heat_pump'),
      /** Minimum time between two commands (ms). HeishaMon drops commands sent too fast. */
      commandIntervalMs: num(1500),
      commandTimeoutMs: num(30000),
      commandRetries: z.number().int().min(0).max(5).default(3),
    })
    .prefault({}),

  homeassistant: z
    .object({
      discovery: z.boolean().default(true),
      discoveryPrefix: z.string().default('homeassistant'),
      baseTopic: z.string().default('openclima'),
      ws: z
        .object({
          enabled: z.boolean().default(false),
          url: z.string().default(''),
          token: z.string().default(''),
        })
        .prefault({}),
    })
    .prefault({}),

  ui: z
    .object({
      language: z.enum(['nl', 'en']).default('en'),
      theme: z.enum(['dark', 'light', 'system']).default('dark'),
      timezone: z.string().default('Europe/Amsterdam'),
      setupComplete: z.boolean().default(false),
    })
    .prefault({}),

  auth: z
    .object({
      /** scrypt hash "salt:hash". Empty = no password. */
      passwordHash: z.string().default(''),
    })
    .prefault({}),
});

export type Config = z.infer<typeof configSchema>;
export type ConfigInput = z.input<typeof configSchema>;

export function defaultConfig(): Config {
  return configSchema.parse({});
}

export function parseConfig(input: unknown): Config {
  return configSchema.parse(input ?? {});
}

/** Deep merge for partial updates from the API. Arrays are replaced. */
export function mergeConfig(base: Config, patch: unknown): Config {
  return configSchema.parse(deepMerge(base as unknown as Record<string, unknown>, patch));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function deepMerge(base: Record<string, unknown>, patch: unknown): Record<string, unknown> {
  if (!isPlainObject(patch)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const cur = out[k];
    out[k] = isPlainObject(v) && isPlainObject(cur) ? deepMerge(cur, v) : v;
  }
  return out;
}

/** Fields that must never leave the server unmasked. */
export const SECRET_PATHS = ['mqtt.password', 'homeassistant.ws.token', 'auth.passwordHash'] as const;

export function redactConfig(cfg: Config): Config {
  const copy = structuredClone(cfg);
  if (copy.mqtt.password) copy.mqtt.password = '********';
  if (copy.homeassistant.ws.token) copy.homeassistant.ws.token = '********';
  copy.auth.passwordHash = copy.auth.passwordHash ? 'set' : '';
  return copy;
}

/** Remove masked secrets from a patch so they don't overwrite the stored value. */
export function stripMaskedSecrets(patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch;
  const p = structuredClone(patch) as Record<string, any>;
  if (p.mqtt?.password === '********') delete p.mqtt.password;
  if (p.homeassistant?.ws?.token === '********') delete p.homeassistant.ws.token;
  if (p.auth) delete p.auth;
  return p;
}
