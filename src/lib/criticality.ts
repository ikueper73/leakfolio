import type { BreachEvent, DataClass } from './schema';

export const criticalityLabels = ['low', 'moderate', 'high', 'critical'] as const;
export type CriticalityLabel = (typeof criticalityLabels)[number];

export interface ScoreBreakdown {
  dataClasses: number;
  credentials: number;
  confirmation: number;
  affectedUsers: number;
  age: number;
  mitigation: number;
  total: number;
  label: CriticalityLabel;
  reasonKeys: string[];
}

const dataClassPoints: Record<DataClass, number> = {
  email: 5,
  password_hash: 20,
  password_plaintext: 30,
  name: 10,
  address: 8,
  phone: 8,
  financial: 25,
  health: 25,
  government_id: 20,
  other: 5,
};

const mitigationPoints = {
  none: 10,
  password_change: 5,
  vendor_remediated: 0,
  other: 5,
} as const;

export function criticalityLabel(score: number): CriticalityLabel {
  if (score >= 80) return 'critical';
  if (score >= 55) return 'high';
  if (score >= 30) return 'moderate';
  return 'low';
}

function affectedUserPoints(count: number | null): number {
  if (count === null) return 5;
  if (count > 100_000_000) return 15;
  if (count >= 10_000_000) return 12;
  if (count >= 1_000_000) return 8;
  if (count >= 100_000) return 5;
  return 2;
}

function agePoints(dateDiscovered: string, asOf: Date): number {
  const discovered = Date.parse(`${dateDiscovered}T00:00:00Z`);
  const days = Math.max(0, Math.floor((asOf.getTime() - discovered) / 86_400_000));
  if (days < 7) return 10;
  if (days <= 30) return 7;
  if (days <= 90) return 4;
  return 1;
}

function confirmationPoints(breach: BreachEvent): number {
  const types = new Set(breach.verification_sources.map((source) => source.source_type));
  if (types.has('vendor')) return 15;
  if (types.has('regulator')) return 12;
  const independent = new Set(
    breach.verification_sources
      .filter((source) => source.source_type === 'independent')
      .map((source) => source.source_name.trim().toLowerCase()),
  );
  return independent.size >= 2 ? 8 : 0;
}

export function scoreBreach(breach: BreachEvent, asOf: Date): ScoreBreakdown {
  const classes = breach.data_classes_exposed;
  const dataClassesScore = Math.max(...classes.map((dataClass) => dataClassPoints[dataClass]));
  const credentials = classes.includes('password_plaintext')
    ? 20
    : classes.includes('password_hash')
      ? 15
      : 0;
  const confirmation = confirmationPoints(breach);
  const affectedUsers = affectedUserPoints(breach.affected_users_estimate);
  const age = agePoints(breach.date_discovered, asOf);
  const mitigation = mitigationPoints[breach.mitigation_status];
  const total = dataClassesScore + credentials + confirmation + affectedUsers + age + mitigation;
  const reasonKeys: string[] = [];

  if (dataClassesScore >= 20) reasonKeys.push('criticality.reason.sensitive_data');
  if (credentials > 0) reasonKeys.push('criticality.reason.credentials');
  if (confirmation >= 15) reasonKeys.push('criticality.reason.vendor_confirmed');
  else if (confirmation >= 12) reasonKeys.push('criticality.reason.regulator_confirmed');
  if (affectedUsers >= 12) reasonKeys.push('criticality.reason.large_exposure');
  if (age >= 7) reasonKeys.push('criticality.reason.recent');
  if (mitigation >= 5) reasonKeys.push('criticality.reason.action_available');
  if (reasonKeys.length === 0) reasonKeys.push('criticality.reason.limited_impact');

  return {
    dataClasses: dataClassesScore,
    credentials,
    confirmation,
    affectedUsers,
    age,
    mitigation,
    total,
    label: criticalityLabel(total),
    reasonKeys,
  };
}

export function applyCriticality(breach: BreachEvent, asOf: Date): BreachEvent {
  const breakdown = scoreBreach(breach, asOf);
  return {
    ...breach,
    criticality_score: breakdown.total,
    criticality_explanation: {
      template_key: 'criticality.explanation',
      reason_keys: breakdown.reasonKeys,
    },
  };
}
