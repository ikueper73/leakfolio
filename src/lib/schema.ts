import { z } from 'zod';

export const locales = ['en', 'de', 'fr', 'es'] as const;
export const categories = [
  'software',
  'hardware',
  'iot',
  'financial',
  'health',
  'social',
  'gaming',
  'retail',
  'other',
] as const;
export const dataClasses = [
  'email',
  'password_hash',
  'password_plaintext',
  'name',
  'address',
  'phone',
  'financial',
  'health',
  'government_id',
  'other',
] as const;
export const severities = ['low', 'medium', 'high', 'critical'] as const;
export const verificationStatuses = ['pending', 'verified', 'disputed', 'retracted'] as const;
export const sourceTypes = ['vendor', 'regulator', 'independent'] as const;
export const actionLevels = ['information', 'recommended', 'urgent'] as const;
export const mitigationStatuses = ['none', 'password_change', 'vendor_remediated', 'other'] as const;

const uuid = z.uuid();
const httpsUrl = z.string().regex(/^https:\/\//, 'URL must use HTTPS');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const isoDateTime = z.string().regex(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/,
  'Expected an ISO UTC datetime',
);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const verificationSourceSchema = z.object({
  source_name: z.string().min(1),
  source_url: httpsUrl,
  source_type: z.enum(sourceTypes),
  confirmed_at: isoDate,
}).strict();

export const disputeSchema = z.object({
  opened_at: isoDate,
  evidence_urls: z.array(httpsUrl).min(1),
}).strict();

export const breachEventSchema = z.object({
  id: uuid,
  slug,
  service_name: z.string().min(1),
  vendor: z.string().min(1),
  category: z.enum(categories),
  date_discovered: isoDate,
  date_occurred: isoDate.nullable(),
  severity: z.enum(severities).nullable(),
  data_classes_exposed: z.array(z.enum(dataClasses)).min(1),
  affected_users_estimate: z.number().int().nonnegative().nullable(),
  verified_status: z.enum(verificationStatuses),
  verification_sources: z.array(verificationSourceSchema).min(1),
  dispute: disputeSchema.optional(),
  source_urls: z.array(httpsUrl).min(1),
  recommended_action: z.object({
    action_key: z.string().min(1),
    severity_level: z.enum(actionLevels),
  }).strict(),
  mitigation_status: z.enum(mitigationStatuses),
  summary_key: z.string().min(1),
  details_key: z.string().min(1),
  criticality_score: z.number().int().min(0).max(100),
  criticality_explanation: z.object({
    template_key: z.string().min(1),
    reason_keys: z.array(z.string().min(1)).min(1),
  }).strict(),
  ingested_at: isoDateTime,
  last_updated: isoDateTime,
}).strict();

export type Locale = (typeof locales)[number];
export type Category = (typeof categories)[number];
export type DataClass = (typeof dataClasses)[number];
export type VerificationSource = z.infer<typeof verificationSourceSchema>;
export type BreachEvent = z.infer<typeof breachEventSchema>;
export type Dispute = z.infer<typeof disputeSchema>;

export function isLocale(value: string): value is Locale {
  return locales.includes(value as Locale);
}
