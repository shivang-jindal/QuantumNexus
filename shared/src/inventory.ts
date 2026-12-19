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
  MIGRATION_PHASES,
  MIGRATION_PROGRESS,
  MIGRATION_STATUSES,
  TARGET_STANDARDS,
  type MigrationPhaseKey,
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

/**
 * Coarse algorithm family for a free-text algorithm label. Ordered: the
 * post-quantum names are checked before the classical ones they resemble
 * (ML-KEM is not RSA), and the specific classical families before the
 * generic protocol words.
 */
const ALGORITHM_FAMILIES: ReadonlyArray<{ family: string; pattern: RegExp }> = [
  { family: 'Post-quantum', pattern: /ML-?KEM|Kyber|ML-?DSA|Dilithium|SLH-?DSA|SPHINCS|Falcon|BIKE|HQC|Lattice/i },
  { family: 'RSA', pattern: /\bRSA\b/i },
  { family: 'Elliptic curve', pattern: /ECDSA|ECDH|Ed25519|Ed448|X25519|X448|\bEC\b|elliptic/i },
  { family: 'Diffie-Hellman', pattern: /Diffie|Hellman|\bDH\b/i },
  { family: 'DSA', pattern: /\bDSA\b/i },
  { family: 'Symmetric', pattern: /AES|ChaCha|3DES|\bDES\b|Blowfish|Camellia|\bGCM\b|\bCBC\b|symmetric/i },
  { family: 'Hash / MAC', pattern: /SHA|MD5|HMAC|BLAKE/i },
  { family: 'TLS / protocol', pattern: /TLS|SSL|SSH|IPsec|IKE/i }
];

export function algorithmFamily(algorithm: string): string {
  return ALGORITHM_FAMILIES.find((entry) => entry.pattern.test(algorithm))?.family ?? 'Other';
}

export interface AlgorithmFamilySummary {
  family: string;
  count: number;
  longLived: number;
  averageAttention: number;
}

/**
 * How the inventory splits across algorithm families. The question a
 * migration lead actually asks is "how much of the estate is RSA, how much
 * is elliptic curve, and how much is already post-quantum", which neither the
 * status nor the target-standard distribution answers.
 */
export function algorithmFamilies(assets: InventoryAssetLike[]): AlgorithmFamilySummary[] {
  const groups = new Map<string, InventoryAssetLike[]>();
  for (const asset of assets) {
    const family = algorithmFamily(asset.algorithm);
    groups.set(family, [...(groups.get(family) ?? []), asset]);
  }
  return [...groups.entries()]
    .map(([family, members]) => ({
      family,
      count: members.length,
      longLived: members.filter((member) => member.longLivedData).length,
      averageAttention: round(members.reduce((sum, member) => sum + assessAsset(member).score, 0) / members.length)
    }))
    .sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
}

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
    byAlgorithmFamily: algorithmFamilies(assets),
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

/* -------------------------------------------------------------------------- */
/* Crypto-agility migration roadmap                                           */
/* -------------------------------------------------------------------------- */

export interface RoadmapAsset {
  id: string;
  system: string;
  owner: string;
  algorithm: string;
  assetType: string;
  dataSensitivity: string;
  longLivedData: boolean;
  migrationStatus: string;
  targetStandard: string;
  targetDate: string;
  attentionScore: number;
  attentionBand: AttentionBand;
  flags: string[];
}

export interface MigrationRoadmap {
  asOf: string;
  total: number;
  phases: Array<{
    key: MigrationPhaseKey;
    name: string;
    goal: string;
    exitCriteria: string[];
    count: number;
    sharePercent: number;
    overdueCount: number;
    longLivedCount: number;
    assets: RoadmapAsset[];
  }>;
  snapshot: {
    readinessPercent: number;
    migratedCount: number;
    inProgressCount: number;
    notStartedCount: number;
    exceptionCount: number;
    overdueCount: number;
    dueSoonCount: number;
    longLivedNotMigrated: number;
    undecidedTargetCount: number;
  };
  nextActions: string[];
  caveat: string;
}

/** Workflow phase for a stored migration status. */
export function phaseForKey(status: string): MigrationPhaseKey {
  switch (status) {
    case 'Assessing':
      return 'assess';
    case 'Planned':
      return 'plan';
    case 'In progress':
      return 'migrate';
    case 'Migrated':
    case 'Exception':
      return 'verify';
    default:
      return 'discover';
  }
}

/**
 * Sequence the inventory into the five migration phases.
 *
 * The mapping from status to phase is deliberately simple and documented, and
 * within a phase assets are ordered by the attention heuristic. The roadmap
 * does not claim that an asset is compliant: it says where the review work is.
 */
export function buildMigrationRoadmap(
  assets: InventoryAssetLike[],
  asOf = new Date()
): MigrationRoadmap {
  const asOfDay = isoDay(asOf);
  const report = buildInventoryReport(assets, asOf);
  const openTarget = (status: string) => status !== 'Migrated' && status !== 'Exception';

  const roadmapAssets: RoadmapAsset[] = assets.map((asset) => {
    const assessment = assessAsset(asset);
    const flags: string[] = [];
    if (asset.owner.trim() === '') flags.push('No owner');
    if (asset.targetStandard === 'Undecided') flags.push('Target undecided');
    if (asset.targetDate === '') flags.push('No target date');
    if (asset.targetDate !== '' && asset.targetDate < asOfDay && openTarget(asset.migrationStatus)) {
      flags.push('Target date overdue');
    }
    if (asset.longLivedData) flags.push('Long-lived data');
    if (asset.migrationStatus === 'Exception') flags.push('Exception - accepted risk needs review');
    if (asset.migrationStatus === 'Migrated') flags.push('Migrated - verify and retire the legacy path');
    if (assessment.factors.includes('classical public-key family')) flags.push('Classical public-key family');

    return {
      id: asset.id ?? asset.system,
      system: asset.system,
      owner: asset.owner,
      algorithm: asset.algorithm,
      assetType: asset.assetType,
      dataSensitivity: asset.dataSensitivity,
      longLivedData: asset.longLivedData,
      migrationStatus: asset.migrationStatus,
      targetStandard: asset.targetStandard,
      targetDate: asset.targetDate,
      attentionScore: assessment.score,
      attentionBand: assessment.band,
      flags
    };
  });

  const phases = MIGRATION_PHASES.map((phase) => {
    const phaseAssets = roadmapAssets
      .filter((asset) => phaseForKey(asset.migrationStatus) === phase.key)
      .sort(
        (a, b) =>
          b.attentionScore - a.attentionScore || a.system.localeCompare(b.system)
      );
    return {
      key: phase.key,
      name: phase.name,
      goal: phase.goal,
      exitCriteria: [...phase.exitCriteria],
      count: phaseAssets.length,
      sharePercent: round((phaseAssets.length / Math.max(1, roadmapAssets.length)) * 100),
      overdueCount: phaseAssets.filter((asset) => asset.flags.includes('Target date overdue')).length,
      longLivedCount: phaseAssets.filter((asset) => asset.longLivedData).length,
      assets: phaseAssets
    };
  });

  const longLivedNotMigrated = roadmapAssets.filter(
    (asset) => asset.longLivedData && openTarget(asset.migrationStatus)
  ).length;
  const undecidedTargetCount = roadmapAssets.filter(
    (asset) => asset.targetStandard === 'Undecided'
  ).length;

  const nextActions: string[] = [];
  const byKey = new Map(phases.map((phase) => [phase.key, phase]));
  const discover = byKey.get('discover')!.count;
  const assess = byKey.get('assess')!.count;
  const plan = byKey.get('plan')!.count;
  const migrate = byKey.get('migrate')!.count;
  const verify = byKey.get('verify')!.count;
  if (report.overdueCount > 0) {
    nextActions.push(`Review ${report.overdueCount} overdue target date(s) with their owners: replan or record an exception.`);
  }
  if (discover > 0) {
    nextActions.push(`Classify ${discover} unstarted asset(s): owner, algorithm, protocol and long-lived data.`);
  }
  if (assess > 0 && undecidedTargetCount > 0) {
    nextActions.push(`Assess ${assess} asset(s) and choose a target standard for ${undecidedTargetCount} asset(s) - an undecided target cannot be planned.`);
  } else if (assess > 0) {
    nextActions.push(`Assess ${assess} asset(s): confirm sensitivity and commit a target date.`);
  } else if (undecidedTargetCount > 0) {
    nextActions.push(`Choose a target standard for ${undecidedTargetCount} asset(s) - an undecided target cannot be planned.`);
  }
  if (longLivedNotMigrated > 0) {
    nextActions.push(`Prioritise ${longLivedNotMigrated} long-lived asset(s): their confidentiality has to outlast the migration.`);
  }
  if (plan > 0) {
    nextActions.push(`Sequence ${plan} planned asset(s): commit an owner and a date per asset.`);
  }
  if (migrate > 0) {
    nextActions.push(`Track ${migrate} in-progress migration(s) to deployment evidence.`);
  }
  if (verify > 0) {
    nextActions.push(`Verify ${verify} deployed asset(s) and retire their legacy algorithms.`);
  }

  return {
    asOf: asOfDay,
    total: roadmapAssets.length,
    phases,
    snapshot: {
      readinessPercent: report.readinessPercent,
      migratedCount: report.migratedCount,
      inProgressCount: report.inProgressCount,
      notStartedCount: report.notStartedCount,
      exceptionCount: roadmapAssets.filter((asset) => asset.migrationStatus === 'Exception').length,
      overdueCount: report.overdueCount,
      dueSoonCount: report.dueSoonCount,
      longLivedNotMigrated,
      undecidedTargetCount
    },
    nextActions: nextActions.slice(0, 5),
    caveat:
      'This roadmap sequences review work from self-reported metadata. It is not a compliance attestation, a cryptographic risk rating, or proof that an asset is post-quantum ready.'
  };
}

/* -------------------------------------------------------------------------- */
/* Board-ready migration summary                                              */
/* -------------------------------------------------------------------------- */

function mdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * A one-page migration summary for a board or steering meeting, as Markdown.
 *
 * It is generated from the same report and roadmap the screen shows, so the
 * document and the app can never disagree. Every caveat is included in the
 * document itself.
 */
export function buildMigrationSummaryMarkdown(input: {
  workspaceName: string;
  assets: InventoryAssetLike[];
  asOf?: Date;
}): string {
  const asOf = input.asOf ?? new Date();
  const roadmap = buildMigrationRoadmap(input.assets, asOf);
  const report = buildInventoryReport(input.assets, asOf);
  const lines: string[] = [];

  lines.push(`# Cryptographic migration summary - ${mdCell(input.workspaceName)}`, '');
  lines.push(
    `Generated ${roadmap.asOf} from the QuantumNexus cryptographic inventory. Metadata only: no keys, secrets or certificate material are included.`,
    ''
  );

  lines.push('## Snapshot', '');
  lines.push(`- **Assets in scope:** ${roadmap.total}`);
  lines.push(`- **Readiness heuristic:** ${roadmap.snapshot.readinessPercent}% (mean migration-progress weight, not a compliance score)`);
  lines.push(`- **Migrated:** ${roadmap.snapshot.migratedCount} · **In progress:** ${roadmap.snapshot.inProgressCount} · **Not started:** ${roadmap.snapshot.notStartedCount}`);
  lines.push(`- **Exceptions (accepted risk):** ${roadmap.snapshot.exceptionCount}`);
  lines.push(`- **Overdue target dates:** ${roadmap.snapshot.overdueCount} · **Due within 90 days:** ${roadmap.snapshot.dueSoonCount}`);
  lines.push(`- **Long-lived assets not migrated:** ${roadmap.snapshot.longLivedNotMigrated}`);
  lines.push(`- **Undecided target standards:** ${roadmap.snapshot.undecidedTargetCount}`, '');

  lines.push('## Roadmap by phase', '');
  lines.push('| Phase | Assets | Share | Overdue | Long-lived |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const phase of roadmap.phases) {
    lines.push(`| ${mdCell(phase.name)} | ${phase.count} | ${phase.sharePercent}% | ${phase.overdueCount} | ${phase.longLivedCount} |`);
  }
  lines.push('');

  for (const phase of roadmap.phases) {
    if (phase.count === 0) continue;
    lines.push(`### ${phase.name} (${phase.count})`, '');
    lines.push(`_${phase.goal}_`, '');
    lines.push(`Exit criteria: ${phase.exitCriteria.join('; ')}.`, '');
    for (const asset of phase.assets.slice(0, 10)) {
      const flags = asset.flags.length > 0 ? ` - ${asset.flags.join(', ')}` : '';
      lines.push(
        `- **${mdCell(asset.system)}** (${mdCell(asset.owner || 'no owner')}) · ${mdCell(asset.migrationStatus)} · target ${mdCell(asset.targetStandard)}${asset.targetDate ? ` by ${asset.targetDate}` : ''}${flags}`
      );
    }
    if (phase.assets.length > 10) lines.push(`- …and ${phase.assets.length - 10} more`);
    lines.push('');
  }

  lines.push('## Attention queue', '');
  if (report.attention.length === 0) {
    lines.push('Nothing in the attention queue.', '');
  } else {
    lines.push('| System | Status | Target | Score | Why |');
    lines.push('| --- | --- | --- | ---: | --- |');
    for (const entry of report.attention) {
      lines.push(
        `| ${mdCell(entry.system)} | ${mdCell(entry.migrationStatus)} | ${mdCell(entry.targetStandard)} | ${entry.score} | ${mdCell(entry.factors.join('; ') || 'no factors')} |`
      );
    }
    lines.push('');
  }

  lines.push('## Recommended next actions', '');
  if (roadmap.nextActions.length === 0) {
    lines.push('No open migration work is recorded.', '');
  } else {
    for (const action of roadmap.nextActions) lines.push(`1. ${action}`);
    lines.push('');
  }

  lines.push('## What this document is not', '');
  lines.push(roadmap.caveat, '');
  lines.push(
    'Inventory completion and the readiness percentage do not prove compliance, cryptographic safety, or migration readiness. Target standards are references (NIST FIPS 203/204/205); the choice of protocol and implementation still requires cryptographic review.',
    ''
  );

  return `${lines.join('\n')}\n`;
}
