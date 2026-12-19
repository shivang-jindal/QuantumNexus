import { z } from 'zod';

import {
  ACTION_IDS,
  ASSET_TYPES,
  CATEGORIES,
  DATA_SENSITIVITIES,
  INVENTORY_SORTS,
  MIGRATION_STATUSES,
  REGIONS,
  STATUSES,
  TARGET_STANDARDS
} from './constants.js';

export const entitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(CATEGORIES),
  region: z.enum(REGIONS),
  status: z.enum(STATUSES),
  summary: z.string().min(1),
  metrics: z.record(z.number()),
  tags: z.array(z.string())
});

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(CATEGORIES).optional(),
  region: z.enum(REGIONS).optional(),
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
  sort: z.enum(['name', 'risk']).default('name')
});

export const entityDetailSchema = z.object({
  entity: entitySchema,
  riskScore: z.number().min(0).max(100),
  history: z.array(
    z.object({
      period: z.string(),
      value: z.number()
    })
  ),
  related: z.array(entitySchema)
});

export const simulationRequestSchema = z.object({
  action: z.enum(ACTION_IDS),
  targetId: z.string().min(1).max(120),
  seed: z.string().trim().min(1).max(120).optional(),
  intensity: z.number().min(0).max(1).default(0.5),
  horizonHours: z.number().int().min(1).max(72).default(24)
});

export const simulationResultSchema = z.object({
  id: z.string().uuid(),
  action: z.string(),
  actionLabel: z.string(),
  targetId: z.string(),
  seed: z.string().optional(),
  targetName: z.string(),
  impactScore: z.number().min(0).max(100),
  affected: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      severity: z.enum(['low', 'medium', 'high', 'critical'])
    })
  ),
  timeline: z.array(
    z.object({
      hour: z.number().int().min(0),
      availability: z.number().min(0).max(100),
      load: z.number().min(0).max(100),
      risk: z.number().min(0).max(100)
    })
  ),
  recommendations: z.array(z.string()),
  createdAt: z.string()
});

export const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(600),
  conversationId: z.string().uuid().optional(),
  model: z.string().max(60).default('quantumnexus-1')
});

export const chatActionSchema = z.object({
  type: z.enum(['focus_entity', 'open_page', 'run_simulation', 'answer']),
  label: z.string(),
  params: z.record(z.unknown()).default({})
});

export const chatResponseSchema = z.object({
  message: z.string(),
  conversationId: z.string().uuid(),
  actions: z.array(chatActionSchema),
  metadata: z.object({
    model: z.string(),
    tokensUsed: z.number().int().nonnegative(),
    latencyMs: z.number().int().nonnegative()
  })
});

export const shareLinkSchema = z.object({
  entityId: z.string().min(1).optional(),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.number().int().min(1).optional()
});

export const analyticsSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  byStatus: z.record(z.number().int().nonnegative()),
  byCategory: z.record(z.number().int().nonnegative()),
  averageRisk: z.number().min(0).max(100),
  topRisks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      risk: z.number().min(0).max(100)
    })
  )
});

function isRealIsoDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const isoDateOrEmpty = z
  .string()
  .trim()
  .max(10)
  .refine((value) => value === '' || isRealIsoDay(value), {
    message: 'Use a real ISO date (YYYY-MM-DD) or leave the target date empty'
  })
  .default('');

/** Metadata only: never accepts keys, secrets, or certificate material. */
export const cryptoAssetInputSchema = z.object({
  system: z.string().trim().min(1).max(160),
  owner: z.string().trim().max(120).default(''),
  algorithm: z.string().trim().min(1).max(120),
  protocol: z.string().trim().max(120).default(''),
  assetType: z.enum(ASSET_TYPES),
  dataSensitivity: z.enum(DATA_SENSITIVITIES),
  longLivedData: z.boolean().default(false),
  migrationStatus: z.enum(MIGRATION_STATUSES),
  targetStandard: z.enum(TARGET_STANDARDS),
  targetDate: isoDateOrEmpty,
  notes: z.string().trim().max(2000).default('')
});

export const cryptoAssetSchema = cryptoAssetInputSchema.extend({
  id: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const inventoryQuerySchema = z.object({
  q: z.string().trim().max(160).optional(),
  assetType: z.enum(ASSET_TYPES).optional(),
  dataSensitivity: z.enum(DATA_SENSITIVITIES).optional(),
  migrationStatus: z.enum(MIGRATION_STATUSES).optional(),
  targetStandard: z.enum(TARGET_STANDARDS).optional(),
  sort: z.enum(INVENTORY_SORTS).default('system')
});

export const inventoryReportSchema = z.object({
  total: z.number().int().nonnegative(),
  asOf: z.string(),
  readinessPercent: z.number().min(0).max(100),
  averageAttentionScore: z.number().min(0).max(100),
  byMigrationStatus: z.record(z.number().int().nonnegative()),
  byTargetStandard: z.record(z.number().int().nonnegative()),
  byDataSensitivity: z.record(z.number().int().nonnegative()),
  byAlgorithmFamily: z.array(
    z.object({
      family: z.string().min(1),
      count: z.number().int().nonnegative(),
      longLived: z.number().int().nonnegative(),
      averageAttention: z.number().min(0).max(100)
    })
  ),
  longLivedCount: z.number().int().nonnegative(),
  migratedCount: z.number().int().nonnegative(),
  inProgressCount: z.number().int().nonnegative(),
  notStartedCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  dueSoonCount: z.number().int().nonnegative(),
  attention: z.array(
    z.object({
      id: z.string(),
      system: z.string(),
      algorithm: z.string(),
      migrationStatus: z.string(),
      targetStandard: z.string(),
      score: z.number().min(0).max(100),
      band: z.enum(['low', 'medium', 'high', 'critical']),
      factors: z.array(z.string())
    })
  )
});

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;
export type CryptoAsset = z.infer<typeof cryptoAssetSchema>;
export type CryptoAssetInput = z.infer<typeof cryptoAssetInputSchema>;
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;
export type InventoryReport = z.infer<typeof inventoryReportSchema>;
export type EntityDetail = z.infer<typeof entityDetailSchema>;
export type SimulationRequest = z.infer<typeof simulationRequestSchema>;
export type SimulationResult = z.infer<typeof simulationResultSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ChatResponse = z.infer<typeof chatResponseSchema>;
export type ShareLink = z.infer<typeof shareLinkSchema>;
export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

/* -------------------------------------------------------------------------- */
/* Auth                                                                        */
/* -------------------------------------------------------------------------- */

/** A Firebase ID token is a JWT; bound its size before any parsing. */
export const googleSignInSchema = z.object({
  idToken: z.string().trim().min(20).max(10_000)
});

export const sessionUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1).max(120),
  createdAt: z.string()
});

/** The payload every auth endpoint returns for a signed-in caller. */
export const authSessionSchema = z.object({
  user: sessionUserSchema
});

export type GoogleSignIn = z.infer<typeof googleSignInSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
export type AuthSession = z.infer<typeof authSessionSchema>;
