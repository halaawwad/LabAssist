import policy from '../../backend/api/src/circuit-advisory/data/electrical-lab-policy.json';
export const ELECTRICAL_LAB_POLICY = {
  // Product validation scope, not a manufacturer's absolute maximum rating.
  maxEducationalDcVoltage: policy.maxEducationalDcVoltage,
  virtualWireType: 'power' as const,
  virtualWireGauge: 22 as const,
};
