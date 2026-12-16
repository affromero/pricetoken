import React from 'react';
import type { ConfidenceLevel, FreshnessInfo } from 'pricetoken';
import { computeConfidenceReason } from '@/lib/confidence';
import styles from './FreshnessIndicator.module.css';

interface FreshnessIndicatorProps {
  freshness: FreshnessInfo;
  confidenceScore: number;
  confidenceLevel: ConfidenceLevel;
  source?: string;
}

function formatAge(hours: number): string {
  if (hours < 1) return '<1h ago';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '1d ago';
  return `${days}d ago`;
}

const sourceLabels = new Map([
  ['verified', 'Verified'],
  ['admin', 'Manually updated'],
  ['seed', 'Seeded'],
  ['carried', 'Carried forward'],
  ['flagged', 'Flagged'],
  ['fetched', 'Fetched'],
]);

export function FreshnessIndicator({ freshness, confidenceScore, confidenceLevel, source }: FreshnessIndicatorProps) {
  const dotClass = confidenceLevel === 'high'
    ? styles.dotHigh
    : confidenceLevel === 'medium'
      ? styles.dotMedium
      : styles.dotLow;

  const label = sourceLabels.get(source ?? '') ?? 'Recorded';
  let title = `${label} ${formatAge(freshness.ageHours)}. Confidence ${confidenceScore}/100`;
  if (confidenceLevel !== 'high' && source) {
    title += `. ${computeConfidenceReason(source, freshness, confidenceLevel)}`;
  } else if (freshness.stale) {
    title += '. Data may be outdated';
  }

  return (
    <span className={styles.root} title={title}>
      <span className={`${styles.dot} ${dotClass}`} />
      {formatAge(freshness.ageHours)}
    </span>
  );
}
