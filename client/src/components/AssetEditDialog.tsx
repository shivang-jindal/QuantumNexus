import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, X } from 'lucide-react';

import {
  ASSET_TYPES,
  DATA_SENSITIVITIES,
  MIGRATION_STATUSES,
  TARGET_STANDARDS,
  type CryptoAsset,
  type CryptoAssetInput
} from '@quantumnexus/shared';

import { apiPatch } from '../lib/api';
import { ErrorNote } from './ui';
import { useToast } from './Toast';

function toInput(asset: CryptoAsset): CryptoAssetInput {
  return {
    system: asset.system,
    owner: asset.owner,
    algorithm: asset.algorithm,
    protocol: asset.protocol,
    assetType: asset.assetType,
    dataSensitivity: asset.dataSensitivity,
    longLivedData: asset.longLivedData,
    migrationStatus: asset.migrationStatus,
    targetStandard: asset.targetStandard,
    targetDate: asset.targetDate,
    notes: asset.notes
  };
}

/**
 * Edit one inventory record. Metadata only: the form never accepts key
 * material, and every field is validated again by the shared schema on the API.
 */
export function AssetEditDialog({
  projectId,
  asset,
  onClose
}: {
  projectId: string;
  asset: CryptoAsset;
  onClose: () => void;
}) {
  const [form, setForm] = useState<CryptoAssetInput>(() => toInput(asset));
  const { addToast } = useToast();
  const client = useQueryClient();

  const save = useMutation({
    mutationFn: () =>
      apiPatch<{ asset: CryptoAsset }>(
        `/workspaces/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(asset.id)}`,
        form
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['crypto-assets'] });
      void client.invalidateQueries({ queryKey: ['crypto-report'] });
      addToast({ type: 'success', title: 'Inventory item updated', message: form.system });
      onClose();
    }
  });

  const update = <K extends keyof CryptoAssetInput>(key: K, value: CryptoAssetInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center px-4 py-8"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${asset.system}`}
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"
        aria-label="Close editor"
        onClick={onClose}
      />
      <div className="card relative max-h-[86vh] w-full max-w-2xl overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-fuchsia-200">Inventory record</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Edit {asset.system}</h2>
            <p className="text-xs text-ink-muted">
              Update metadata only. Never enter keys, secrets, credentials, or certificate private material.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost px-2" aria-label="Close editor">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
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
            />
          </label>
          <label className="label">
            Owner
            <input
              className="input mt-1"
              maxLength={120}
              value={form.owner}
              onChange={(event) => update('owner', event.target.value)}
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
            />
          </label>
          <label className="label">
            Protocol / service
            <input
              className="input mt-1"
              maxLength={120}
              value={form.protocol}
              onChange={(event) => update('protocol', event.target.value)}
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
              onChange={(event) => update('targetStandard', event.target.value as CryptoAssetInput['targetStandard'])}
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
          <label className="label sm:col-span-2">
            Notes
            <textarea
              className="input mt-1 min-h-20"
              maxLength={2000}
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
            />
          </label>

          {save.isError ? (
            <div className="sm:col-span-2">
              <ErrorNote message={(save.error as Error).message} />
            </div>
          ) : null}

          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={onClose} className="btn text-xs">
              Cancel
            </button>
            <button
              className="btn btn-primary text-xs"
              disabled={save.isPending || !form.system.trim() || !form.algorithm.trim()}
            >
              <Save className="h-4 w-4" />
              {save.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
