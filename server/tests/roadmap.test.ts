/**
 * Crypto-agility migration roadmap and the board-ready summary.
 *
 * Both are pure functions of stored metadata, so they are tested directly, and
 * the HTTP surface is checked for the authenticated, tenant-scoped JSON and
 * Markdown downloads.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import {
  buildMigrationRoadmap,
  buildMigrationSummaryMarkdown,
  phaseForKey,
  type InventoryAssetLike
} from '@quantumnexus/shared';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { AuthService } from '../src/services/auth.service.js';
import { authStore } from '../src/store/authStore.js';

const AS_OF = new Date('2026-06-30T00:00:00Z');

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  PORT: '4201',
  CORS_ORIGIN: 'http://localhost:5173'
} as NodeJS.ProcessEnv);
const app = createApp({ config, logger: createLogger(config) });

let cookie: string;
let otherCookie: string;
beforeAll(async () => {
  const user = await authStore.upsertUser({ email: 'roadmap-test@example.com', displayName: 'Roadmap Test' });
  const session = await new AuthService(authStore, 1).createSession(user.id);
  cookie = `quantumnexus_session=${session.token}`;
  const other = await authStore.upsertUser({ email: 'roadmap-other@example.com', displayName: 'Other' });
  const otherSession = await new AuthService(authStore, 1).createSession(other.id);
  otherCookie = `quantumnexus_session=${otherSession.token}`;
});

function authed(which = cookie) {
  return {
    get: (path: string) => request(app).get(path).set('Cookie', which),
    post: (path: string) => request(app).post(path).set('Cookie', which),
    delete: (path: string) => request(app).delete(path).set('Cookie', which)
  };
}

function asset(overrides: Partial<InventoryAssetLike>): InventoryAssetLike {
  return {
    system: 'Example service',
    owner: 'Platform',
    algorithm: 'RSA-2048',
    protocol: 'TLS 1.2',
    assetType: 'TLS certificate',
    dataSensitivity: 'Confidential',
    longLivedData: false,
    migrationStatus: 'Not started',
    targetStandard: 'Undecided',
    targetDate: '',
    notes: '',
    ...overrides
  };
}

describe('migration roadmap', () => {
  it('maps every stored status to a phase', () => {
    expect(phaseForKey('Unknown')).toBe('discover');
    expect(phaseForKey('Not started')).toBe('discover');
    expect(phaseForKey('Assessing')).toBe('assess');
    expect(phaseForKey('Planned')).toBe('plan');
    expect(phaseForKey('In progress')).toBe('migrate');
    expect(phaseForKey('Migrated')).toBe('verify');
    expect(phaseForKey('Exception')).toBe('verify');
    expect(phaseForKey('something new')).toBe('discover');
  });

  it('sequences assets into phases, flags gaps and orders by attention', () => {
    const roadmap = buildMigrationRoadmap(
      [
        asset({ system: 'Unknown one', migrationStatus: 'Unknown' }),
        asset({
          system: 'Overdue legacy',
          migrationStatus: 'Not started',
          targetDate: '2026-01-01',
          longLivedData: true,
          dataSensitivity: 'Restricted',
          owner: ''
        }),
        asset({ system: 'Assessing one', migrationStatus: 'Assessing', targetStandard: 'ML-KEM (FIPS 203)' }),
        asset({ system: 'Planned one', migrationStatus: 'Planned', targetStandard: 'ML-DSA (FIPS 204)' }),
        asset({ system: 'Migrating one', migrationStatus: 'In progress' }),
        asset({ system: 'Migrated one', migrationStatus: 'Migrated', algorithm: 'ML-KEM' }),
        asset({ system: 'Exception one', migrationStatus: 'Exception' })
      ],
      AS_OF
    );

    expect(roadmap.total).toBe(7);
    expect(roadmap.phases.map((phase) => [phase.key, phase.count])).toEqual([
      ['discover', 2],
      ['assess', 1],
      ['plan', 1],
      ['migrate', 1],
      ['verify', 2]
    ]);

    const discover = roadmap.phases[0]!;
    expect(discover.assets[0]?.system).toBe('Overdue legacy');
    expect(discover.assets[0]?.flags).toEqual(
      expect.arrayContaining(['No owner', 'Target date overdue', 'Long-lived data', 'Target undecided', 'Classical public-key family'])
    );
    expect(discover.overdueCount).toBe(1);
    expect(discover.longLivedCount).toBe(1);
    expect(discover.sharePercent).toBe(28.6);

    const verify = roadmap.phases[4]!;
    const migrated = verify.assets.find((entry) => entry.system === 'Migrated one')!;
    expect(migrated.flags).toContain('Migrated - verify and retire the legacy path');
    expect(verify.assets.find((entry) => entry.system === 'Exception one')?.flags).toContain(
      'Exception - accepted risk needs review'
    );
  });

  it('summarises the snapshot and generates concrete next actions', () => {
    const roadmap = buildMigrationRoadmap(
      [
        asset({ system: 'A', migrationStatus: 'Not started', targetDate: '2026-01-01', longLivedData: true }),
        asset({ system: 'B', migrationStatus: 'Migrated', algorithm: 'ML-KEM' }),
        asset({ system: 'C', migrationStatus: 'Assessing', targetStandard: 'ML-KEM (FIPS 203)' })
      ],
      AS_OF
    );

    expect(roadmap.snapshot.migratedCount).toBe(1);
    expect(roadmap.snapshot.overdueCount).toBe(1);
    expect(roadmap.snapshot.longLivedNotMigrated).toBe(1);
    expect(roadmap.snapshot.undecidedTargetCount).toBe(2);
    expect(roadmap.snapshot.readinessPercent).toBe(38.3);
    expect(roadmap.nextActions.length).toBeGreaterThan(0);
    expect(roadmap.nextActions.length).toBeLessThanOrEqual(5);
    expect(roadmap.nextActions[0]).toMatch(/overdue target date/);
    expect(roadmap.nextActions.join(' ')).toMatch(/long-lived asset/);
    expect(roadmap.caveat).toMatch(/not a compliance attestation/);
  });
});

describe('board-ready migration summary', () => {
  it('renders a complete Markdown document with escaped table cells', () => {
    const markdown = buildMigrationSummaryMarkdown({
      workspaceName: 'Payments | Core',
      asOf: AS_OF,
      assets: [
        asset({ system: 'Core | gateway', owner: 'Payments', migrationStatus: 'In progress' }),
        asset({ system: 'Legacy signer', migrationStatus: 'Migrated', algorithm: 'ML-DSA' })
      ]
    });

    expect(markdown).toMatch(/^# Cryptographic migration summary - Payments \\\| Core/);
    expect(markdown).toContain('## Snapshot');
    expect(markdown).toContain('## Roadmap by phase');
    expect(markdown).toContain('| Migrate and deploy |');
    expect(markdown).toContain('Core \\| gateway');
    expect(markdown).toContain('## Attention queue');
    expect(markdown).toContain('## Recommended next actions');
    expect(markdown).toContain('## What this document is not');
    expect(markdown).toContain('do not prove compliance');
    expect(markdown.endsWith('\n')).toBe(true);
  });
});

describe('roadmap API', () => {
  let projectId = '';
  beforeAll(async () => {
    const created = await authed()
      .post('/api/v1/workspaces')
      .send({ name: 'Roadmap scope', seed: 'roadmap-seed', notes: '' })
      .expect(201);
    projectId = created.body.project.id as string;
    await authed()
      .post(`/api/v1/workspaces/${projectId}/assets`)
      .send({
        system: 'Customer portal',
        owner: 'Web team',
        algorithm: 'ECDSA P-256',
        protocol: 'TLS 1.3',
        assetType: 'TLS certificate',
        dataSensitivity: 'Restricted',
        longLivedData: true,
        migrationStatus: 'Not started',
        targetStandard: 'Undecided',
        targetDate: '2026-01-01'
      })
      .expect(201);
  });

  afterAll(async () => {
    await authed().delete(`/api/v1/workspaces/${projectId}`).expect(204);
  });

  it('serves the roadmap as JSON for the signed-in owner', async () => {
    const response = await authed().get(`/api/v1/workspaces/${projectId}/inventory/roadmap`).expect(200);
    expect(response.body.workspace).toMatchObject({ id: projectId, name: 'Roadmap scope' });
    expect(response.body.roadmap.phases).toHaveLength(5);
    expect(response.body.roadmap.total).toBe(1);
    expect(response.body.roadmap.phases[0].assets[0].system).toBe('Customer portal');
    expect(response.body.roadmap.snapshot.overdueCount).toBe(1);
  });

  it('downloads the board summary as Markdown', async () => {
    const response = await authed()
      .get(`/api/v1/workspaces/${projectId}/inventory/roadmap/export`)
      .expect(200);
    expect(response.headers['content-type']).toContain('text/markdown');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['content-disposition']).toMatch(/migration-summary-\d{4}-\d{2}-\d{2}\.md/);
    expect(response.text).toContain('# Cryptographic migration summary - Roadmap scope');
    expect(response.text).toContain('Customer portal');
  });

  it('never exposes another account’s roadmap', async () => {
    const foreign = await authed(otherCookie)
      .get(`/api/v1/workspaces/${projectId}/inventory/roadmap`)
      .expect(404);
    expect(foreign.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
