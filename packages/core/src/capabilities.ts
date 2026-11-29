/**
 * Capabilities describe what an adapter can read and write.
 * Functions declare what they need; the engine only runs a function
 * when the adapter offers all of its required capabilities.
 */
export type Capability =
  | 'power.write'
  | 'operatingMode.write'
  | 'heatRequest.write'
  | 'coolRequest.write'
  | 'curve.write'
  | 'dhwTarget.write'
  | 'forceDhw.write'
  | 'sterilization.write'
  | 'quietMode.write'
  | 'pumpDuty.write'
  | 'defrost.write'
  | 'powerfulMode.write'
  | 'holidayMode.write'
  | 'errorReset.write'
  | 'compressor.read'
  | 'defrost.read'
  | 'outletTemp.read'
  | 'buffer.read'
  | 'zone2.read'
  | 'energy.read';

export type CapabilitySet = ReadonlySet<Capability>;

export function hasAll(caps: CapabilitySet, needed: readonly Capability[]): boolean {
  return needed.every((c) => caps.has(c));
}
