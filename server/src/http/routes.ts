import { Router, type Request } from 'express';
import { z } from 'zod';

import {
  assetsToCsv,
  buildInventoryReport,
  buildMigrationRoadmap,
  buildMigrationSummaryMarkdown,
  catalogQuerySchema,
  chatRequestSchema,
  cryptoAssetInputSchema,
  filterInventoryAssets,
  inventoryQuerySchema,
  shareLinkSchema,
  simulationRequestSchema,
  type CatalogQuery,
  type InventoryQuery
} from '@quantumnexus/shared';

import { asyncHandler, requireAuthenticated, validateBody, validateQuery } from './middleware.js';
import { workspaceStore } from '../store/workspaceStore.js';
import { fetchNistPqcUpdates } from '../providers/nistPqc.js';
import {
  analyticsSummary,
  capabilities,
  decodeShareLink,
  encodeShareLink,
  getEntityDetail,
  listEntities,
  respondToChat,
  simulate
} from '../domain/engine.js';

export const apiRouter = Router();

function queryOf<T>(req: Request): T {
  return (req as Request & { validatedQuery: T }).validatedQuery;
}

apiRouter.get('/v1/version', (_req, res) => {
  res.json({ name: 'QuantumNexus', version: '1.0.0', apiVersion: 'v1' });
});

apiRouter.get('/v1/capabilities', (_req, res) => {
  res.json(capabilities());
});

apiRouter.get('/v1/catalog', validateQuery(catalogQuerySchema), (req, res) => {
  res.json(listEntities(queryOf<CatalogQuery>(req)));
});

apiRouter.get('/v1/catalog/:id', (req, res, next) => {
  try {
    res.json(getEntityDetail(req.params.id ?? ''));
  } catch (error) {
    next(error);
  }
});

apiRouter.get('/v1/analytics/summary', (_req, res) => {
  res.json(analyticsSummary());
});

apiRouter.get('/v1/intelligence/nist-pqc', asyncHandler(async (_req, res) => {
  res.json(await fetchNistPqcUpdates());
}));

const projectInput = z.object({
  name: z.string().trim().min(1).max(100),
  seed: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).default('')
});

/*
 * Saved projects and their cryptographic inventories are per-account data:
 * every route below requires a signed-in caller and only ever touches that
 * caller's projects. The simulator, catalogue, intelligence feed and share
 * links stay public.
 */
apiRouter.get('/v1/workspaces', requireAuthenticated(), asyncHandler(async (req, res) => {
  res.json({ projects: await workspaceStore.list(req.principal!.user.id) });
}));

apiRouter.post('/v1/workspaces', requireAuthenticated(), validateBody(projectInput), asyncHandler(async (req, res) => {
  res.status(201).json({ project: await workspaceStore.create(req.body, req.principal!.user.id) });
}));

apiRouter.delete('/v1/workspaces/:id', requireAuthenticated(), asyncHandler(async (req, res) => {
  await workspaceStore.remove(req.params.id ?? '', req.principal!.user.id);
  res.status(204).end();
}));

apiRouter.get('/v1/workspaces/:id/assets', requireAuthenticated(), validateQuery(inventoryQuerySchema), asyncHandler(async (req, res) => {
  const project = await workspaceStore.get(req.params.id ?? '', req.principal!.user.id);
  const query = queryOf<InventoryQuery>(req);
  const assets = filterInventoryAssets(project.assets, query);
  res.json({ assets, total: project.assets.length, matched: assets.length, query });
}));
apiRouter.get('/v1/workspaces/:id/inventory/report', requireAuthenticated(), asyncHandler(async (req, res) => {
  const project = await workspaceStore.get(req.params.id ?? '', req.principal!.user.id);
  res.json({ report: buildInventoryReport(project.assets) });
}));
apiRouter.get('/v1/workspaces/:id/inventory/export', requireAuthenticated(), validateQuery(inventoryQuerySchema), asyncHandler(async (req, res) => {
  const project = await workspaceStore.get(req.params.id ?? '', req.principal!.user.id);
  const assets = filterInventoryAssets(project.assets, queryOf<InventoryQuery>(req));
  res.set('Content-Disposition', 'attachment; filename="cryptographic-inventory.csv"');
  res.type('text/csv').send(assetsToCsv(assets));
}));
/**
 * Crypto-agility roadmap: the same inventory sequenced into five phases.
 * Read-only, derived from stored metadata and never persisted.
 */
apiRouter.get('/v1/workspaces/:id/inventory/roadmap', requireAuthenticated(), asyncHandler(async (req, res) => {
  const project = await workspaceStore.get(req.params.id ?? '', req.principal!.user.id);
  res.json({
    workspace: { id: project.id, name: project.name },
    roadmap: buildMigrationRoadmap(project.assets)
  });
}));
/**
 * Board-ready migration summary as Markdown. Generated from the same roadmap
 * the screen shows, including every caveat in the document itself.
 */
apiRouter.get('/v1/workspaces/:id/inventory/roadmap/export', requireAuthenticated(), asyncHandler(async (req, res) => {
  const project = await workspaceStore.get(req.params.id ?? '', req.principal!.user.id);
  const markdown = buildMigrationSummaryMarkdown({ workspaceName: project.name, assets: project.assets });
  res.set('Content-Disposition', `attachment; filename="migration-summary-${new Date().toISOString().slice(0, 10)}.md"`);
  res.type('text/markdown').send(markdown);
}));
apiRouter.post('/v1/workspaces/:id/assets', requireAuthenticated(), validateBody(cryptoAssetInputSchema), asyncHandler(async (req, res) => {
  res.status(201).json({ asset: await workspaceStore.addAsset(req.params.id ?? '', req.body, req.principal!.user.id) });
}));
apiRouter.patch('/v1/workspaces/:id/assets/:assetId', requireAuthenticated(), validateBody(cryptoAssetInputSchema.partial()), asyncHandler(async (req, res) => {
  res.json({ asset: await workspaceStore.updateAsset(req.params.id ?? '', req.params.assetId ?? '', req.body, req.principal!.user.id) });
}));
apiRouter.delete('/v1/workspaces/:id/assets/:assetId', requireAuthenticated(), asyncHandler(async (req, res) => {
  await workspaceStore.removeAsset(req.params.id ?? '', req.params.assetId ?? '', req.principal!.user.id); res.status(204).end();
}));

apiRouter.post('/v1/workspaces/:id/runs', requireAuthenticated(), validateBody(simulationRequestSchema), asyncHandler(async (req, res) => {
  const result = simulate(req.body);
  const project = await workspaceStore.addRun(req.params.id ?? '', result.actionLabel, result, req.principal!.user.id);
  res.status(201).json({ project, result });
}));

apiRouter.post(
  '/v1/simulate',
  validateBody(simulationRequestSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(simulate(req.body));
  })
);

apiRouter.post(
  '/v1/ai/chat',
  validateBody(chatRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(respondToChat(req.body));
  })
);

apiRouter.post(
  '/v1/share-links',
  validateBody(shareLinkSchema),
  asyncHandler(async (req, res) => {
    const token = encodeShareLink(req.body);
    res.status(201).json({ token, path: `/?share=${token}` });
  })
);

apiRouter.get('/v1/share-links/:token', (req, res, next) => {
  try {
    res.json({ payload: decodeShareLink(req.params.token ?? '') });
  } catch (error) {
    next(error);
  }
});
