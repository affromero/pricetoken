'use client';

import React, { useState, useCallback } from 'react';
import type { ModelPricing } from 'pricetoken';
import { ProviderFilterChips, PROVIDER_COLORS } from '@/components/ProviderFilterChips/ProviderFilterChips';
import { CurrencySelector } from '@/components/CurrencySelector/CurrencySelector';
import { StatusBadge } from '@/components/StatusBadge/StatusBadge';
import { FreshnessIndicator } from '@/components/FreshnessIndicator/FreshnessIndicator';
import styles from './PricingTable.module.css';

interface PricingTableProps {
  pricing: ModelPricing[];
}

type SortKey = 'provider' | 'displayName' | 'inputPerMTok' | 'outputPerMTok' | 'confidenceScore' | 'launchDate';

export function hasPeakPricing(model: Pick<ModelPricing, 'provider' | 'modelId'>) {
  return model.provider === 'deepseek' &&
    (model.modelId === 'deepseek-flash' || model.modelId === 'deepseek-v4-pro');
}

export function TierPrice({ value, format }: { value: number; format: (rate: number) => string }) {
  return <>Peak {format(value)}<br />Off-peak {format(value / 2)}</>;
}

export function PricingTable({ pricing: initialPricing }: PricingTableProps) {
  const [pricing, setPricing] = useState(initialPricing);
  const [sortKey, setSortKey] = useState<SortKey>('inputPerMTok');
  const [sortAsc, setSortAsc] = useState(true);
  const [filter, setFilter] = useState<string>('');
  const [currency, setCurrency] = useState('USD');
  const [hideDeprecated, setHideDeprecated] = useState(true);

  const providers = [...new Set(pricing.map((m) => m.provider))];

  const handleCurrencyChange = useCallback(async (code: string) => {
    setCurrency(code);
    if (code === 'USD') {
      setPricing(initialPricing);
      return;
    }
    try {
      const res = await fetch(`/api/v1/text?currency=${code}`);
      if (res.ok) {
        const json = await res.json();
        setPricing(json.data);
      }
    } catch {
      // Fall back to initial pricing
    }
  }, [initialPricing]);

  let filtered = filter ? pricing.filter((m) => m.provider === filter) : pricing;
  if (hideDeprecated) {
    filtered = filtered.filter((m) => m.status !== 'deprecated');
  }

  const sorted = [...filtered].sort((a, b) => {
    if (sortKey === 'launchDate') {
      const aDate = a.launchDate ?? '';
      const bDate = b.launchDate ?? '';
      if (!aDate && !bDate) return 0;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return sortAsc ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
    }
    const aVal = a[sortKey];
    const bVal = b[sortKey];
    if (typeof aVal === 'number' && typeof bVal === 'number') {
      return sortAsc ? aVal - bVal : bVal - aVal;
    }
    return sortAsc
      ? String(aVal).localeCompare(String(bVal))
      : String(bVal).localeCompare(String(aVal));
  });

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  function formatLaunchDate(iso: string): string {
    const [year, month] = iso.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[parseInt(month!, 10) - 1]} ${year}`;
  }

  function formatPrice(price: number): string {
    if (price < 0.01) return `${price.toFixed(3)}`;
    if (price < 1) return `${price.toFixed(3)}`;
    return `${price.toFixed(2)}`;
  }

  const currencySymbol = currency === 'USD' ? '$' : `${currency} `;
  const money = (rate: number) => currencySymbol + formatPrice(rate);

  return (
    <div className={styles.root}>
      <div className={styles.filters}>
        <ProviderFilterChips providers={providers} selected={filter} onSelect={setFilter} />
        <label className={styles.toggleLabel}>
          <input
            type="checkbox"
            checked={hideDeprecated}
            onChange={(e) => setHideDeprecated(e.target.checked)}
            className={styles.toggleCheckbox}
          />
          Hide deprecated
        </label>
        <CurrencySelector onChange={handleCurrencyChange} />
      </div>

      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th onClick={() => handleSort('provider')} className={styles.sortable}>
                Provider {sortKey === 'provider' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
              <th onClick={() => handleSort('displayName')} className={styles.sortable}>
                Model {sortKey === 'displayName' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
              <th onClick={() => handleSort('inputPerMTok')} className={styles.sortable}>
                Input/MTok {sortKey === 'inputPerMTok' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
              <th onClick={() => handleSort('outputPerMTok')} className={styles.sortable}>
                Output/MTok {sortKey === 'outputPerMTok' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
              <th>Context</th>
              <th onClick={() => handleSort('confidenceScore')} className={styles.sortable}>
                Freshness {sortKey === 'confidenceScore' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
              <th onClick={() => handleSort('launchDate')} className={styles.sortable}>
                Launched {sortKey === 'launchDate' ? (sortAsc ? '↑' : '↓') : ''}
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((model) => (
              <tr key={model.modelId}>
                <td>
                  <span
                    className={styles.providerDot}
                    style={{ background: PROVIDER_COLORS[model.provider] ?? 'var(--pt-accent)' }}
                  />
                  {model.provider}
                </td>
                <td className={styles.modelName}>
                  {hasPeakPricing(model) ? model.displayName.replace(/ \(peak\)$/, '') : model.displayName}
                  <StatusBadge status={model.status} confidence={model.confidence} source={model.source} freshness={model.freshness} />
                </td>
                {(['inputPerMTok', 'outputPerMTok'] as const).map((key) => (
                  <td className={styles.price} key={key}>
                    {hasPeakPricing(model)
                      ? <TierPrice value={model[key]} format={money} />
                      : money(model[key])}
                  </td>
                ))}
                <td className={styles.context}>
                  {model.contextWindow ? `${(model.contextWindow / 1000).toFixed(0)}K` : '—'}
                </td>
                <td className={styles.freshness}>
                  <FreshnessIndicator
                    freshness={model.freshness}
                    confidenceScore={model.confidenceScore}
                    confidenceLevel={model.confidenceLevel}
                    source={model.source}
                  />
                </td>
                <td className={styles.date}>
                  {model.launchDate ? formatLaunchDate(model.launchDate) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.some(hasPeakPricing) && (
        <p className={styles.schedule}>
          <a href="https://api-docs.deepseek.com/quick_start/pricing">DeepSeek peak hours</a>
          {' '}are Monday through Friday, 01:00 to 04:00 and 06:00 to 10:00 UTC.
          All other hours, weekends and Chinese public holidays are off-peak.
          Input prices assume a cache miss. Sorting and estimates use peak rates.
        </p>
      )}
    </div>
  );
}
