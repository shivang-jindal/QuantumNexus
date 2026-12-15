/**
 * Cryptographic-inventory planning helpers.
 *
 * These functions are deliberately transparent heuristics: they read only the
 * metadata an operator entered, and they exist to sequence review work. They
 * are not a cryptographic risk rating, a compliance score, or an estimate of
 * exploitability.
 */

import {
  DATA_SENSITIVITIES,
  MIGRATION_PROGRESS,
  MIGRATION_STATUSES,
  TARGET_STANDARDS,
  type MigrationStatus
} from './constants.js';
import { inventoryReportSchema, type InventoryQuery, type InventoryReport } from './schemas.js';

/** The metadata subset every inventory record carries. */
export interface InventoryAssetLike {
  id?: string;
  system: string;
  owner: string;
  algorithm: string;
  protocol: string;
  assetType: string;
  dataSensitivity: string;
  longLivedData: boolean;
  migrationStatus: string;
  targetStandard: string;
  targetDate: string;
  notes: string;
  updatedAt?: string;
}

export type AttentionBand = 'low' | 'medium' | 'high' | 'critical';

export interface AssetAssessment {
  score: number;
  band: AttentionBand;
  factors: string[];
}

const CLASSICAL_PUBLIC_KEY = /RSA|ECDSA|ECDH|DSA|Diffie.?Hellman|elliptic|Ed25519/i;

function bandFor(score: number): AttentionBand {
  if (score >= 70) return 'critical';
  if (score >= 45) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}

/**
 * Transparent triage heuristic (0–100):
 * +35 familiar classical public-key family, +20 restricted / +15 confidential
 * / +5 internal data, +25 long-lived confidentiality, +15 no migration
 * progress (+8 assessing), +5 undecided target.
 */
export function assessAsset(asset: InventoryAssetLike): AssetAssessment {
  const algorithm = CLASSICAL_PUBLIC_KEY.test(asset.algorithm) ? 35 : 0;
  const sensitivity =
    asset.dataSensitivity === 'Restricted'
      ? 20
      : asset.dataSensitivity === 'Confidential'
        ? 15
        : asset.dataSensitivity === 'Internal'
          ? 5
          : 0;
  const longevity = asset.longLivedData ? 25 : 0;
  const progress = ['Unknown', 'Not started'].includes(asset.migrationStatus)
    ? 15
    : asset.migrationStatus === 'Assessing'
      ? 8
      : 0;
  const target = asset.targetStandard === 'Undecided' ? 5 : 0;
  const score = Math.min(100, algorithm + sensitivity + longevity + progress + target);

  const factors = [
    algorithm ? 'classical public-key family' : '',
    sensitivity ? `${asset.dataSensitivity.toLowerCase()} data` : '',
    longevity ? 'long-lived confidentiality' : '',
    progress ? 'migration not yet planned' : '',
    target ? 'target undecided' : ''
  ].filter(Boolean);

  return { score, band: bandFor(score), factors };
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function countBy(values: readonly string[], pick: (asset: InventoryAssetLike) => string, assets: InventoryAssetLike[]) {
  return Object.fromEntries(values.map((value) => [value, assets.filter((asset) => pick(asset) === value).length]));
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Aggregate an inventory scope into a readiness summary. Readiness is the
 * mean migration-progress weight; overdue and due-soon counts only consider
 * explicit target dates on records that are not migrated or exempted.
 */
export function buildInventoryReport(assets: InventoryAssetLike[], asOf = new Date()): InventoryReport {
  const asOfDay = isoDay(asOf);
  const dueSoonLimit = new Date(asOf);
  dueSoonLimit.setUTCDate(dueSoonLimit.getUTCDate() + 90);
  const dueSoonDay = isoDay(dueSoonLimit);

  const assessments = assets.map((asset) => ({ asset, assessment: assessAsset(asset) }));
  const openTarget = (status: string) => status !== 'Migrated' && status !== 'Exception';
  const overdueCount = assets.filter(
    (asset) => asset.targetDate !== '' && asset.targetDate < asOfDay && openTarget(asset.migrationStatus)
  ).length;
  const dueSoonCount = assets.filter(
    (asset) =>
      asset.targetDate !== '' &&
      asset.targetDate >= asOfDay &&
      asset.targetDate <= dueSoonDay &&
      openTarget(asset.migrationStatus)
  ).length;

  const scoreTotal = assessments.reduce((sum, entry) => sum + entry.assessment.score, 0);
  const progressTotal = assets.reduce(
    (sum, asset) => sum + (MIGRATION_PROGRESS[asset.migrationStatus as MigrationStatus] ?? 0),
    0
  );

  const attention = [...assessments]
    .sort((a, b) => b.assessment.score - a.assessment.score || a.asset.system.localeCompare(b.asset.system))
    .slice(0, 5)
    .map(({ asset, assessment }) => ({
      id: asset.id ?? asset.system,
      system: asset.system,
      algorithm: asset.algorithm,
      migrationStatus: asset.migrationStatus,
      targetStandard: asset.targetStandard,
      score: assessment.score,
      band: assessment.band,
      factors: assessment.factors
    }));

  return inventoryReportSchema.parse({
    total: assets.length,
    asOf: asOfDay,
    readinessPercent: round(progressTotal / Math.max(1, assets.length)),
    averageAttentionScore: round(scoreTotal / Math.max(1, assets.length)),
    byMigrationStatus: countBy(MIGRATION_STATUSES, (asset) => asset.migrationStatus, assets),
    byTargetStandard: countBy(TARGET_STANDARDS, (asset) => asset.targetStandard, assets),
    byDataSensitivity: countBy(DATA_SENSITIVITIES, (asset) => asset.dataSensitivity, assets),
    longLivedCount: assets.filter((asset) => asset.longLivedData).length,
    migratedCount: assets.filter((asset) => asset.migrationStatus === 'Migrated').length,
    inProgressCount: assets.filter((asset) => ['Planned', 'In progress'].includes(asset.migrationStatus)).length,
    notStartedCount: assets.filter((asset) => ['Unknown', 'Not started'].includes(asset.migrationStatus)).length,
    overdueCount,
    dueSoonCount,
    attention
  });
}

/** Apply the shared inventory query to a scope's records. */
export function filterInventoryAssets<T extends InventoryAssetLike>(assets: T[], query: InventoryQuery): T[] {
  const search = query.q?.toLowerCase();
  const filtered = assets.filter((asset) => {
    if (query.assetType && asset.assetType !== query.assetType) return false;
    if (query.dataSensitivity && asset.dataSensitivity !== query.dataSensitivity) return false;
    if (query.migrationStatus && asset.migrationStatus !== query.migrationStatus) return false;
    if (query.targetStandard && asset.targetStandard !== query.targetStandard) return false;
    if (search) {
      const haystack = [
        asset.system,
        asset.owner,
        asset.algorithm,
        asset.protocol,
        asset.targetStandard,
        asset.notes
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (query.sort === 'updated') return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.system.localeCompare(b.system);
    if (query.sort === 'attention') {
      return assessAsset(b).score - assessAsset(a).score || a.system.localeCompare(b.system);
    }
    return a.system.localeCompare(b.system);
  });
}

function csvCell(value: string): string {
  // Neutralise spreadsheet formula injection (including leading whitespace) before quoting.
  const safe = /^[=+\-@]/.test(value.trimStart()) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const INVENTORY_CSV_HEADER = [
  'System',
  'Owner',
  'Algorithm',
  'Protocol',
  'Asset type',
  'Data sensitivity',
  'Long-lived data',
  'Migration status',
  'Target standard',
  'Target date',
  'Attention score',
  'Attention factors',
  'Notes',
  'Updated at'
] as const;

/** Serialise inventory metadata (never key material) to a spreadsheet-safe CSV. */
export function assetsToCsv(assets: InventoryAssetLike[]): string {
  const rows = assets.map((asset) => {
    const { score, factors } = assessAsset(asset);
    return [
      asset.system,
      asset.owner,
      asset.algorithm,
      asset.protocol,
      asset.assetType,
      asset.dataSensitivity,
      asset.longLivedData ? 'yes' : 'no',
      asset.migrationStatus,
      asset.targetStandard,
      asset.targetDate,
      String(score),
      factors.join('; '),
      asset.notes,
      asset.updatedAt ?? ''
    ];
  });
  return [INVENTORY_CSV_HEADER, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}
