import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Download,
  FileSpreadsheet,
  Gauge,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2
} from 'lucide-react';

import {
  ASSET_TYPES,
  DATA_SENSITIVITIES,
  MIGRATION_PROGRESS,
  MIGRATION_STATUSES,
  TARGET_STANDARDS,
  assessAsset,
  type AttentionBand,
  type CryptoAsset,
  type CryptoAssetInput,
  type InventoryQuery,
  type InventoryReport
} from '@quantumnexus/shared';

import { AssetEditDialog } from '../components/AssetEditDialog';
import { useToast } from '../components/Toast';
import { ErrorNote, Panel, SectionHeading, Spinner, StatCard } from '../components/ui';
import { apiDelete, apiGet, apiPost, buildQuery } from '../lib/api';
import { cx, downloadJson, downloadText } from '../lib/format';

type Project = { id: string; name: string; seed: string };
type AssetsResponse = { assets: CryptoAsset[]; total: number; matched: number };
type NistUpdates = {
  updates: Array<{ title: string; date: string | null; summary: string; url: string }>;
  fetchedAt: string;
  source: { name: string; url: string };
  note: string;
};

const blank: CryptoAssetInput = {
  system: '',
  owner: '',
  algorithm: '',
  protocol: '',
  assetType: 'TLS certificate',
  dataSensitivity: 'Confidential',
  longLivedData: false,
  migrationStatus: 'Unknown',
  targetStandard: 'Undecided',
  targetDate: '',
  notes: ''
};

const standards = [
  { id: 'ML-KEM (FIPS 203)', href: 'https://csrc.nist.gov/pubs/fips/203/final', purpose: 'Key establishment' },
  { id: 'ML-DSA (FIPS 204)', href: 'https://csrc.nist.gov/pubs/fips/204/final', purpose: 'Digital signatures' },
  { id: 'SLH-DSA (FIPS 205)', href: 'https://csrc.nist.gov/pubs/fips/205/final', purpose: 'Stateless hash-based signatures' }
];

const BAND_TONE: Record<AttentionBand, string> = {
  low: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
  medium: 'border-sky-400/30 bg-sky-400/10 text-sky-200',
  high: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  critical: 'border-rose-400/30 bg-rose-400/10 text-rose-200'
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function isOverdue(asset: CryptoAsset): boolean {
  return (
    asset.targetDate !== '' &&
    asset.targetDate < today() &&
    !['Migrated', 'Exception'].includes(asset.migrationStatus)
  );
}

function ReadinessPanel({ report }: { report: InventoryReport }) {
  const statusRows = MIGRATION_STATUSES.map((status) => ({
    status,
    count: report.byMigrationStatus[status] ?? 0,
    weight: MIGRATION_PROGRESS[status]
  }));
  const standardRows = Object.entries(report.byTargetStandard)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <Panel
      title="Migration readiness"
      description="A transparent planning summary computed on the server from the metadata in this scope. It is not a compliance score or a cryptographic risk rating."
      actions={<span className="chip">as of {report.asOf}</span>}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Readiness"
          value={`${report.readinessPercent}%`}
          hint="Mean migration-progress weight"
          icon={<Gauge className="h-4 w-4" />}
        />
        <StatCard
          label="Attention average"
          value={report.averageAttentionScore}
          hint="Heuristic 0–100 across this scope"
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="text-amber-300"
        />
        <StatCard
          label="Long-lived data"
          value={report.longLivedCount}
          hint="HNDL exposure to prioritize"
          icon={<KeyRound className="h-4 w-4" />}
          tone="text-rose-300"
        />
        <StatCard
          label="Overdue targets"
          value={report.overdueCount}
          hint={`${report.dueSoonCount} due within 90 days`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="text-rose-300"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
            Migration status distribution
          </p>
          <ul className="mt-2 space-y-2">
            {statusRows.map(({ status, count, weight }) => (
              <li key={status}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-ink-muted">
                    {status}
                    <span className="ml-1 text-ink-faint">· weight {weight}</span>
                  </span>
                  <span className="font-mono text-ink-faint">{count}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-amber-300"
                    style={{ width: `${report.total ? (count / report.total) * 100 : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          {standardRows.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {standardRows.map(([standard, count]) => (
                <span key={standard} className="chip">
                  {standard} · {count}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Attention queue</p>
          {report.attention.length ? (
            <ol className="mt-2 space-y-1.5">
              {report.attention.map((item, index) => (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-line bg-surface-sunken/45 px-2.5 py-2"
                >
                  <span className="font-mono text-[10px] text-ink-faint">0{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink">{item.system}</p>
                    <p className="truncate text-[10px] text-ink-faint">
                      {item.factors.join(' · ') || 'No elevated heuristic factors'}
                    </p>
                  </div>
                  <span className={cx('chip', BAND_TONE[item.band])}>{item.score}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-xs text-ink-faint">No inventory items in this scope yet.</p>
          )}
          <div className="mt-3 rounded-lg border border-fuchsia-200/10 bg-fuchsia-300/[.035] p-3 text-[10px] leading-relaxed text-ink-muted">
            Readiness averages status weights (Migrated 100, In progress 70, Planned 40, Assessing 15, Exception 25,
            others 0). Target dates are compared with {report.asOf}; migrated and exception records are excluded from
            overdue counts. Review the underlying protocols before making migration decisions.
          </div>
        </div>
      </div>
    </Panel>
  );
}

export function CryptoInventoryPage() {
  const [projectId, setProjectId] = useState('');
  const [form, setForm] = useState<CryptoAssetInput>(blank);
  const [editing, setEditing] = useState<CryptoAsset | null>(null);
  const [filters, setFilters] = useState<InventoryQuery>({ sort: 'system' });
  const { addToast } = useToast();
  const client = useQueryClient();

  const projects = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => apiGet<{ projects: Project[] }>('/workspaces')
  });
  const nistUpdates = useQuery({
    queryKey: ['nist-pqc-updates'],
    queryFn: () => apiGet<NistUpdates>('/intelligence/nist-pqc'),
    staleTime: 15 * 60 * 1000,
    retry: 1
  });

  const effectiveId = projectId || projects.data?.projects[0]?.id || '';
  const deferredQuery = useDeferredValue(filters.q);
  const appliedFilters = { ...filters, q: deferredQuery };
  const assets = useQuery({
    queryKey: ['crypto-assets', effectiveId, appliedFilters],
    queryFn: () =>
      apiGet<AssetsResponse>(
        `/workspaces/${encodeURIComponent(effectiveId)}/assets${buildQuery({
          q: appliedFilters.q,
          assetType: appliedFilters.assetType,
          dataSensitivity: appliedFilters.dataSensitivity,
          migrationStatus: appliedFilters.migrationStatus,
          targetStandard: appliedFilters.targetStandard,
          sort: appliedFilters.sort
        })}`
      ),
    enabled: Boolean(effectiveId)
  });
  const report = useQuery({
    queryKey: ['crypto-report', effectiveId],
    queryFn: () =>
      apiGet<{ report: InventoryReport }>(`/workspaces/${encodeURIComponent(effectiveId)}/inventory/report`),
    enabled: Boolean(effectiveId)
  });

  function invalidateInventory() {
    void client.invalidateQueries({ queryKey: ['crypto-assets'] });
    void client.invalidateQueries({ queryKey: ['crypto-report'] });
    void client.invalidateQueries({ queryKey: ['workspaces'] });
  }

  const add = useMutation({
    mutationFn: () => apiPost<{ asset: CryptoAsset }>(`/workspaces/${encodeURIComponent(effectiveId)}/assets`, form),
    onSuccess: (data) => {
      setForm(blank);
      invalidateInventory();
      addToast({ type: 'success', title: 'Inventory item added', message: data.asset.system });
    }
  });
  const remove = useMutation({
    mutationFn: (assetId: string) =>
      apiDelete(`/workspaces/${encodeURIComponent(effectiveId)}/assets/${encodeURIComponent(assetId)}`),
    onSuccess: () => {
      invalidateInventory();
      addToast({ type: 'success', title: 'Inventory item deleted' });
    },
    onError: (error: Error) => addToast({ type: 'error', title: 'Delete failed', message: error.message })
  });
  const exportCsv = useMutation({
    mutationFn: async () => {
      const response = await fetch(
        `/api/v1/workspaces/${encodeURIComponent(effectiveId)}/inventory/export${buildQuery({
          q: filters.q,
          assetType: filters.assetType,
          dataSensitivity: filters.dataSensitivity,
          migrationStatus: filters.migrationStatus,
          targetStandard: filters.targetStandard,
          sort: filters.sort
        })}`
      );
      if (!response.ok) throw new Error(`Export failed (${response.status})`);
      const text = await response.text();
      downloadText('cryptographic-inventory.csv', text);
      return text;
    },
    onSuccess: (text) =>
      addToast({
        type: 'success',
        title: 'Inventory exported',
        message: `${Math.max(0, text.trim().split('\n').length - 1)} rows written to CSV.`
      }),
    onError: (error: Error) => addToast({ type: 'error', title: 'Export failed', message: error.message })
  });

  const rows = assets.data?.assets ?? [];
  const update = <K extends keyof CryptoAssetInput>(key: K, value: CryptoAssetInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  function setEnumFilter<K extends 'assetType' | 'dataSensitivity' | 'migrationStatus' | 'targetStandard'>(
    key: K,
    raw: string
  ) {
    const value = raw === '' ? undefined : (raw as NonNullable<InventoryQuery[K]>);
    setFilters((current) => ({ ...current, [key]: value }));
  }
  const activeFilters = [
    filters.q,
    filters.assetType,
    filters.dataSensitivity,
    filters.migrationStatus,
    filters.targetStandard
  ].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="PQC migration readiness"
        title="Cryptographic asset inventory"
        description="Track where cryptography is used, who owns it, and the migration status. Record metadata only: never enter keys, secrets, credentials, or certificate private material."
        actions={
          <Link className="btn text-xs" to="/workspaces">
            Manage organization scopes <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />

      <Panel
        title="Inventory scope"
        description="Each existing workspace can represent a system, team, or organization inventory scope."
      >
        <label className="label">
          Current scope
          <select
            className="input mt-1 max-w-xl"
            value={effectiveId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            {projects.data?.projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        {projects.isPending ? <Spinner label="Loading scopes…" /> : null}
        {projects.data?.projects.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">Create a workspace first to establish an inventory scope.</p>
        ) : null}
        {projects.isError ? <ErrorNote message={(projects.error as Error).message} /> : null}
      </Panel>

      {!effectiveId ? null : (
        <>
          {report.data ? <ReadinessPanel report={report.data.report} /> : null}
          {report.isPending ? (
            <Panel>
              <Spinner label="Computing migration readiness…" />
            </Panel>
          ) : null}
          {report.isError ? (
            <ErrorNote message={(report.error as Error).message} onRetry={() => void report.refetch()} />
          ) : null}

          <Panel
            title="Filter inventory"
            description="Filters and sort order are applied by the API, so they also shape the CSV export."
            actions={
              <button
                type="button"
                className="btn text-xs"
                disabled={activeFilters === 0 && filters.sort === 'system'}
                onClick={() => setFilters({ sort: 'system' })}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            }
          >
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[1.4fr_repeat(4,1fr)_1fr]">
              <label className="label">
                Search
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
                  <input
                    className="input pl-8"
                    maxLength={160}
                    value={filters.q ?? ''}
                    onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value || undefined }))}
                    placeholder="System, owner, algorithm, note…"
                  />
                </div>
              </label>
              <label className="label">
                Migration status
                <select
                  className="input mt-1"
                  value={filters.migrationStatus ?? ''}
                  onChange={(event) => setEnumFilter('migrationStatus', event.target.value)}
                >
                  <option value="">Any status</option>
                  {MIGRATION_STATUSES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Target standard
                <select
                  className="input mt-1"
                  value={filters.targetStandard ?? ''}
                  onChange={(event) => setEnumFilter('targetStandard', event.target.value)}
                >
                  <option value="">Any target</option>
                  {TARGET_STANDARDS.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Sensitivity
                <select
                  className="input mt-1"
                  value={filters.dataSensitivity ?? ''}
                  onChange={(event) => setEnumFilter('dataSensitivity', event.target.value)}
                >
                  <option value="">Any sensitivity</option>
                  {DATA_SENSITIVITIES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Asset type
                <select
                  className="input mt-1"
                  value={filters.assetType ?? ''}
                  onChange={(event) => setEnumFilter('assetType', event.target.value)}
                >
                  <option value="">Any type</option>
                  {ASSET_TYPES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Sort
                <select
                  className="input mt-1"
                  value={filters.sort}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, sort: event.target.value as InventoryQuery['sort'] }))
                  }
                >
                  <option value="system">System A → Z</option>
                  <option value="updated">Recently updated</option>
                  <option value="attention">Attention score</option>
                </select>
              </label>
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">
              {assets.data
                ? `${assets.data.matched} of ${assets.data.total} inventory items match this view.`
                : 'Reading inventory…'}
            </p>
          </Panel>

          <Panel
            title="Add cryptographic use"
            description="Describe algorithms and systems at a high level. Do not paste cryptographic material."
          >
            <form
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault();
                add.mutate();
              }}
            >
              <label className="label sm:col-span-2">
                System or service
                <input
                  className="input mt-1"
                  required
                  maxLength={160}
                  value={form.system}
                  onChange={(event) => update('system', event.target.value)}
                  placeholder="Customer API gateway"
                />
              </label>
              <label className="label">
                Owner
                <input
                  className="input mt-1"
                  maxLength={120}
                  value={form.owner}
                  onChange={(event) => update('owner', event.target.value)}
                  placeholder="Team or role"
                />
              </label>
              <label className="label">
                Current algorithm
                <input
                  className="input mt-1"
                  required
                  maxLength={120}
                  value={form.algorithm}
                  onChange={(event) => update('algorithm', event.target.value)}
                  placeholder="RSA-2048, ECDSA P-256…"
                />
              </label>
              <label className="label">
                Protocol / service
                <input
                  className="input mt-1"
                  maxLength={120}
                  value={form.protocol}
                  onChange={(event) => update('protocol', event.target.value)}
                  placeholder="TLS 1.3, SSH, IPsec…"
                />
              </label>
              <label className="label">
                Asset type
                <select
                  className="input mt-1"
                  value={form.assetType}
                  onChange={(event) => update('assetType', event.target.value as CryptoAssetInput['assetType'])}
                >
                  {ASSET_TYPES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Data sensitivity
                <select
                  className="input mt-1"
                  value={form.dataSensitivity}
                  onChange={(event) =>
                    update('dataSensitivity', event.target.value as CryptoAssetInput['dataSensitivity'])
                  }
                >
                  {DATA_SENSITIVITIES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Migration status
                <select
                  className="input mt-1"
                  value={form.migrationStatus}
                  onChange={(event) =>
                    update('migrationStatus', event.target.value as CryptoAssetInput['migrationStatus'])
                  }
                >
                  {MIGRATION_STATUSES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Target standard
                <select
                  className="input mt-1"
                  value={form.targetStandard}
                  onChange={(event) =>
                    update('targetStandard', event.target.value as CryptoAssetInput['targetStandard'])
                  }
                >
                  {TARGET_STANDARDS.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Target date
                <input
                  className="input mt-1"
                  type="date"
                  value={form.targetDate}
                  onChange={(event) => update('targetDate', event.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  checked={form.longLivedData}
                  onChange={(event) => update('longLivedData', event.target.checked)}
                />
                Long-lived sensitive data / HNDL concern
              </label>
              <label className="label sm:col-span-2 xl:col-span-3">
                Notes
                <textarea
                  className="input mt-1 min-h-16"
                  maxLength={2000}
                  value={form.notes}
                  onChange={(event) => update('notes', event.target.value)}
                  placeholder="Dependencies, vendor, owner follow-up, or migration assumptions"
                />
              </label>
              <div className="flex items-end">
                <button className="btn btn-primary w-full" disabled={add.isPending}>
                  <Plus className="h-4 w-4" />
                  Add inventory item
                </button>
              </div>
            </form>
            {add.isError ? <ErrorNote message={(add.error as Error).message} /> : null}
          </Panel>

          <Panel
            title="Tracked cryptographic uses"
            description="Inventory records contain no key material."
            actions={
              <div className="flex flex-wrap gap-1.5">
                <button
                  className="btn text-xs"
                  disabled={!rows.length || exportCsv.isPending}
                  onClick={() => exportCsv.mutate()}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {exportCsv.isPending ? 'Exporting…' : 'Export CSV'}
                </button>
                <button
                  className="btn text-xs"
                  disabled={!rows.length}
                  onClick={() => downloadJson('cryptographic-inventory.json', rows)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>
              </div>
            }
          >
            {assets.isPending ? (
              <Spinner label="Loading inventory…" />
            ) : assets.isError ? (
              <ErrorNote message={(assets.error as Error).message} onRetry={() => void assets.refetch()} />
            ) : rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-ink-faint">
                    <tr>
                      <th className="p-2">System / owner</th>
                      <th className="p-2">Current use</th>
                      <th className="p-2">Sensitivity / longevity</th>
                      <th className="p-2">Migration</th>
                      <th className="p-2">Target</th>
                      <th className="p-2">Attention</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((asset) => {
                      const assessment = assessAsset(asset);
                      return (
                        <tr key={asset.id} className="border-t border-line align-top">
                          <td className="p-2">
                            <strong>{asset.system}</strong>
                            <div className="text-ink-faint">{asset.owner || 'Owner not assigned'}</div>
                          </td>
                          <td className="p-2">
                            {asset.algorithm}
                            <div className="text-ink-faint">
                              {asset.protocol} · {asset.assetType}
                            </div>
                          </td>
                          <td className="p-2">
                            {asset.dataSensitivity}
                            {asset.longLivedData ? <div className="text-amber-200">Long-lived data flagged</div> : null}
                          </td>
                          <td className="p-2">{asset.migrationStatus}</td>
                          <td className="p-2">
                            {asset.targetStandard}
                            <div className={isOverdue(asset) ? 'text-rose-300' : 'text-ink-faint'}>
                              {asset.targetDate || 'No target date'}
                              {isOverdue(asset) ? ' · overdue' : ''}
                            </div>
                          </td>
                          <td className="p-2">
                            <span className={cx('chip', BAND_TONE[assessment.band])}>{assessment.score}</span>
                          </td>
                          <td className="p-2">
                            <div className="flex justify-end gap-1">
                              <button
                                className="btn btn-ghost px-2"
                                title={`Edit ${asset.system}`}
                                aria-label={`Edit ${asset.system}`}
                                onClick={() => setEditing(asset)}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                className="btn btn-ghost px-2"
                                title={`Delete ${asset.system}`}
                                aria-label={`Delete ${asset.system}`}
                                onClick={() => {
                                  if (window.confirm(`Delete the inventory record for “${asset.system}”?`)) {
                                    remove.mutate(asset.id);
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-ink-muted">
                {activeFilters
                  ? 'No inventory items match these filters. Reset the view to see the whole scope.'
                  : 'No cryptographic uses recorded in this scope.'}
              </p>
            )}
            {remove.isError ? <ErrorNote message={(remove.error as Error).message} /> : null}
          </Panel>
        </>
      )}

      <Panel
        title="NIST post-quantum standards"
        description="Standards references for migration planning."
      >
        <div className="grid gap-2 md:grid-cols-3">
          {standards.map((standard) => (
            <a
              key={standard.id}
              className="rounded-lg border border-line p-3 hover:bg-white/5"
              href={standard.href}
              target="_blank"
              rel="noreferrer"
            >
              <strong className="text-xs text-ink">{standard.id}</strong>
              <p className="mt-1 text-xs text-ink-muted">{standard.purpose} · NIST FIPS</p>
            </a>
          ))}
        </div>
        <p className="mt-3 text-xs text-ink-faint">
          Use this as an inventory and planning aid. Cryptographic migration choices require protocol, implementation,
          interoperability, and risk review. Follow current NIST guidance and vendor support; do not interpret these
          references as a compliance determination.
        </p>
      </Panel>

      <Panel
        title="NIST PQC publication watch"
        description="Recent announcements from the official NIST post-quantum cryptography project page."
        actions={
          <a
            className="btn text-xs"
            href="https://csrc.nist.gov/projects/post-quantum-cryptography/news"
            target="_blank"
            rel="noreferrer"
          >
            Open NIST page <ArrowRight className="h-3.5 w-3.5" />
          </a>
        }
      >
        {nistUpdates.isPending ? <Spinner label="Loading NIST updates…" /> : null}
        {nistUpdates.isError ? (
          <ErrorNote message={(nistUpdates.error as Error).message} onRetry={() => void nistUpdates.refetch()} />
        ) : null}
        {nistUpdates.data ? (
          <>
            <div className="space-y-2">
              {nistUpdates.data.updates.slice(0, 6).map((item) => (
                <a
                  key={item.url}
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-xl border border-line bg-surface-sunken/35 p-3 transition hover:border-fuchsia-200/30 hover:bg-white/[.03]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-xs text-ink">{item.title}</strong>
                    <span className="font-mono text-[10px] text-fuchsia-100">{item.date ?? 'NIST update'}</span>
                  </div>
                  {item.summary ? <p className="mt-1 text-xs leading-relaxed text-ink-muted">{item.summary}</p> : null}
                </a>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-ink-faint">
              Retrieved {new Date(nistUpdates.data.fetchedAt).toLocaleString()} · {nistUpdates.data.note}
            </p>
          </>
        ) : null}
      </Panel>

      {editing ? (
        <AssetEditDialog projectId={effectiveId} asset={editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}
