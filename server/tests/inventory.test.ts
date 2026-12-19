import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import {
  INVENTORY_CSV_HEADER,
  algorithmFamilies,
  algorithmFamily,
  assessAsset,
  assetsToCsv,
  buildInventoryReport,
  filterInventoryAssets,
  inventoryQuerySchema,
  type InventoryAssetLike
} from '@quantumnexus/shared';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { AuthService } from '../src/services/auth.service.js';
import { authStore } from '../src/store/authStore.js';

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  PORT: '4200',
  CORS_ORIGIN: 'http://localhost:5173'
} as NodeJS.ProcessEnv);
const app = createApp({ config, logger: createLogger(config) });

// Saved projects and inventories are per-account data.
let cookie: string;
beforeAll(async () => {
  const user = await authStore.upsertUser({ email: 'inventory-test@example.com', displayName: 'Inventory Test' });
  const session = await new AuthService(authStore, 1).createSession(user.id);
  cookie = `quantumnexus_session=${session.token}`;
});

/** Every request carries the test session; public routes simply ignore it. */
function authed() {
  return {
    get: (path: string) => request(app).get(path).set('Cookie', cookie),
    post: (path: string) => request(app).post(path).set('Cookie', cookie),
    patch: (path: string) => request(app).patch(path).set('Cookie', cookie),
    delete: (path: string) => request(app).delete(path).set('Cookie', cookie)
  };
}

function asset(overrides: Partial<InventoryAssetLike>): InventoryAssetLike {
  return {
    system: 'Example service',
    owner: '',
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

describe('inventory planning heuristics', () => {
  it('scores classical, sensitive, long-lived, unplanned records at the ceiling', () => {
    const worst = assessAsset(
      asset({ dataSensitivity: 'Restricted', longLivedData: true, migrationStatus: 'Not started' })
    );
    expect(worst.score).toBe(100);
    expect(worst.band).toBe('critical');
    expect(worst.factors).toContain('classical public-key family');
    expect(worst.factors).toContain('long-lived confidentiality');

    const best = assessAsset(
      asset({
        algorithm: 'ML-KEM',
        dataSensitivity: 'Public',
        migrationStatus: 'Migrated',
        targetStandard: 'ML-KEM (FIPS 203)'
      })
    );
    expect(best.score).toBe(0);
    expect(best.band).toBe('low');
    expect(best.factors).toEqual([]);
  });

  it('groups assets into algorithm families', () => {
    expect(algorithmFamily('RSA-2048')).toBe('RSA');
    expect(algorithmFamily('ECDSA P-256')).toBe('Elliptic curve');
    expect(algorithmFamily('ML-KEM-768')).toBe('Post-quantum');
    expect(algorithmFamily('AES-256-GCM')).toBe('Symmetric');
    expect(algorithmFamily('mystery-cipher')).toBe('Other');

    const families = algorithmFamilies([
      asset({ algorithm: 'RSA-2048' }),
      asset({ algorithm: 'RSA-OAEP', longLivedData: true }),
      asset({ algorithm: 'ML-KEM' })
    ]);
    const rsa = families.find((entry) => entry.family === 'RSA');
    expect(rsa).toMatchObject({ count: 2, longLived: 1 });
    expect(rsa?.averageAttention).toBeGreaterThan(0);
    expect(families[0]?.family).toBe('RSA');
  });

  it('aggregates readiness, status distributions, and overdue targets', () => {
    const report = buildInventoryReport(
      [
        asset({ system: 'Overdue relay', targetDate: '2026-01-01', migrationStatus: 'Not started' }),
        asset({
          system: 'Due soon gateway',
          algorithm: 'ECDH',
          migrationStatus: 'Planned',
          targetStandard: 'ML-KEM (FIPS 203)',
          targetDate: '2026-07-15'
        }),
        asset({
          system: 'Migrated signer',
          algorithm: 'ML-DSA',
          migrationStatus: 'Migrated',
          targetStandard: 'ML-DSA (FIPS 204)',
          targetDate: '2026-01-01'
        }),
        asset({ system: 'Exempted legacy', migrationStatus: 'Exception', targetDate: '2025-01-01' })
      ],
      new Date('2026-06-30T00:00:00Z')
    );

    expect(report.total).toBe(4);
    expect(report.asOf).toBe('2026-06-30');
    expect(report.overdueCount).toBe(1);
    expect(report.dueSoonCount).toBe(1);
    expect(report.migratedCount).toBe(1);
    expect(report.inProgressCount).toBe(1);
    expect(report.notStartedCount).toBe(1);
    expect(report.readinessPercent).toBe(41.3);
    expect(report.byMigrationStatus.Migrated).toBe(1);
    expect(report.byMigrationStatus.Exception).toBe(1);
    expect(report.attention).toHaveLength(4);
    expect(report.attention[0]?.score).toBeGreaterThanOrEqual(report.attention[1]?.score ?? 0);
  });

  it('filters and sorts records with the shared query', () => {
    const assets = [
      asset({ system: 'Zulu ledger', owner: 'Finance', migrationStatus: 'Migrated' }),
      asset({ system: 'Alpha gateway', owner: 'Platform', migrationStatus: 'Not started' }),
      asset({ system: 'Bravo signer', owner: 'Platform', migrationStatus: 'Not started', algorithm: 'ML-DSA' })
    ];

    expect(filterInventoryAssets(assets, { sort: 'system' }).map((item) => item.system)).toEqual([
      'Alpha gateway',
      'Bravo signer',
      'Zulu ledger'
    ]);
    expect(filterInventoryAssets(assets, { sort: 'system', q: 'platform' })).toHaveLength(2);
    expect(filterInventoryAssets(assets, { sort: 'system', migrationStatus: 'Migrated' })).toHaveLength(1);
    expect(filterInventoryAssets(assets, { sort: 'attention' })[0]?.system).toBe('Alpha gateway');
  });

  it('serialises a spreadsheet-safe CSV with a stable header', () => {
    const csv = assetsToCsv([
      asset({ system: 'Quoted "service", core', notes: 'line one\nline two' }),
      asset({ system: '=HYPERLINK("http://evil")' })
    ]);

    expect(csv.split('\n')[0]).toBe(INVENTORY_CSV_HEADER.join(','));
    expect(csv).toContain('"Quoted ""service"", core"');
    expect(csv).toContain('"line one\nline two"');
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv.endsWith('\n')).toBe(true);
  });

  it('rejects unknown inventory filter values', () => {
    expect(inventoryQuerySchema.safeParse({ migrationStatus: 'Done' }).success).toBe(false);
    expect(inventoryQuerySchema.safeParse({ sort: 'risk' }).success).toBe(false);
    expect(inventoryQuerySchema.parse({})).toEqual({ sort: 'system' });
  });
});

describe('inventory API', () => {
  let projectId = '';

  beforeAll(async () => {
    const created = await authed()
      .post('/api/v1/workspaces')
      .send({ name: 'API inventory scope', seed: 'inventory-seed', notes: 'Metadata only.' })
      .expect(201);
    projectId = created.body.project.id as string;
  });

  afterAll(async () => {
    await authed().delete(`/api/v1/workspaces/${projectId}`);
  });

  it('creates records with defaults and rejects malformed target dates', async () => {
    const created = await authed()
      .post(`/api/v1/workspaces/${projectId}/assets`)
      .send({
        system: 'Payments gateway',
        algorithm: 'RSA-2048',
        assetType: 'TLS certificate',
        dataSensitivity: 'Restricted',
        longLivedData: true,
        migrationStatus: 'Not started',
        targetStandard: 'Undecided',
        targetDate: '2020-01-01'
      })
      .expect(201);
    expect(created.body.asset).toMatchObject({ owner: '', protocol: '', notes: '' });
    expect(created.body.asset.id).toMatch(/^[0-9a-f-]{36}$/);

    for (const targetDate of ['30/06/2026', '2026-02-31']) {
      const invalid = await authed()
        .post(`/api/v1/workspaces/${projectId}/assets`)
        .send({
          system: 'Bad date service',
          algorithm: 'ECDSA P-256',
          assetType: 'Code signing',
          dataSensitivity: 'Internal',
          migrationStatus: 'Assessing',
          targetStandard: 'Undecided',
          targetDate
        })
        .expect(400);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('lists, filters, and reports the scope', async () => {
    await authed()
      .post(`/api/v1/workspaces/${projectId}/assets`)
      .send({
        system: 'Build runners',
        owner: 'Platform',
        algorithm: 'ML-KEM (hybrid)',
        protocol: 'SSH',
        assetType: 'SSH',
        dataSensitivity: 'Internal',
        migrationStatus: 'Migrated',
        targetStandard: 'ML-KEM (FIPS 203)'
      })
      .expect(201);

    const all = await authed().get(`/api/v1/workspaces/${projectId}/assets`).expect(200);
    expect(all.body).toMatchObject({ total: 2, matched: 2 });
    expect(all.body.assets).toHaveLength(2);

    const filtered = await authed()
      .get(`/api/v1/workspaces/${projectId}/assets?migrationStatus=${encodeURIComponent('Not started')}`)
      .expect(200);
    expect(filtered.body.matched).toBe(1);

    const searched = await authed().get(`/api/v1/workspaces/${projectId}/assets?q=payments`).expect(200);
    expect(searched.body.matched).toBe(1);

    const report = await authed().get(`/api/v1/workspaces/${projectId}/inventory/report`).expect(200);
    expect(report.body.report).toMatchObject({ total: 2, overdueCount: 1, migratedCount: 1 });
    expect(report.body.report.readinessPercent).toBe(50);
  });

  it('updates a record and reflects it in the report', async () => {
    const listed = await authed().get(`/api/v1/workspaces/${projectId}/assets?q=payments`).expect(200);
    const assetId = listed.body.assets[0].id as string;

    const patched = await authed()
      .patch(`/api/v1/workspaces/${projectId}/assets/${assetId}`)
      .send({ migrationStatus: 'In progress', targetDate: '2027-01-01', owner: 'Payments team' })
      .expect(200);
    expect(patched.body.asset).toMatchObject({
      migrationStatus: 'In progress',
      targetDate: '2027-01-01',
      owner: 'Payments team',
      system: 'Payments gateway'
    });

    const report = await authed().get(`/api/v1/workspaces/${projectId}/inventory/report`).expect(200);
    expect(report.body.report.overdueCount).toBe(0);

    const unknown = await authed()
      .patch(`/api/v1/workspaces/${projectId}/assets/not-an-asset`)
      .send({ owner: 'Nobody' })
      .expect(404);
    expect(unknown.body.error.code).toBe('ASSET_NOT_FOUND');
  });

  it('exports the filtered scope as CSV', async () => {
    const response = await authed()
      .get(`/api/v1/workspaces/${projectId}/inventory/export?migrationStatus=${encodeURIComponent('Migrated')}`)
      .expect(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('attachment');
    const lines = response.text.trimEnd().split('\n');
    expect(lines[0]).toBe(INVENTORY_CSV_HEADER.join(','));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Build runners');
  });

  it('deletes a record and returns a typed 404 for unknown scopes', async () => {
    const listed = await authed().get(`/api/v1/workspaces/${projectId}/assets?q=runners`).expect(200);
    const assetId = listed.body.assets[0].id as string;
    await authed().delete(`/api/v1/workspaces/${projectId}/assets/${assetId}`).expect(204);

    const remaining = await authed().get(`/api/v1/workspaces/${projectId}/assets`).expect(200);
    expect(remaining.body.total).toBe(1);

    const missing = await authed().get('/api/v1/workspaces/not-a-project/assets').expect(404);
    expect(missing.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
