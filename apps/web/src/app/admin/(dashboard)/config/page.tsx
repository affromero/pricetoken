'use client';

import { useState, useEffect, useCallback } from 'react';
import styles from './page.module.css';

interface VerificationAgent {
  provider: string;
  model: string;
}

interface ConfigData {
  extractionProvider: string;
  extractionModel: string;
  verificationAgents: VerificationAgent[];
  arbitratorAgent: VerificationAgent | null;
  maxTextLength: number;
  enabled: boolean;
}

export default function AdminConfigPage() {
  const [providers, setProviders] = useState<Record<string, {
    displayName: string;
    models: { id: string; name: string }[];
  }>>({});
  const [config, setConfig] = useState<ConfigData | null>(null);
  const [saved, setSaved] = useState<ConfigData | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [newAgentProvider, setNewAgentProvider] = useState('');
  const [newAgentModel, setNewAgentModel] = useState('');
  const [arbProvider, setArbProvider] = useState('');
  const [arbModel, setArbModel] = useState('');

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/config');
      if (!res.ok) throw new Error('Config unavailable');
      const json = await res.json();
      setProviders(json.providers);
      setConfig(json.data);
      setSaved(json.data);
    } catch {
      setStatus({ type: 'error', message: 'Could not load model settings. Reload to retry.' });
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const changes: Partial<ConfigData> = {};
  if (config && saved) {
    if (config.enabled !== saved.enabled) changes.enabled = config.enabled;
    if (config.maxTextLength !== saved.maxTextLength) changes.maxTextLength = config.maxTextLength;
    if (config.extractionProvider !== saved.extractionProvider || config.extractionModel !== saved.extractionModel) {
      changes.extractionProvider = config.extractionProvider;
      changes.extractionModel = config.extractionModel;
    }
    if (config.verificationAgents !== saved.verificationAgents) changes.verificationAgents = config.verificationAgents;
    if (config.arbitratorAgent !== saved.arbitratorAgent) changes.arbitratorAgent = config.arbitratorAgent;
  }

  const handleSave = async () => {
    if (!config || !Object.keys(changes).length) return;
    setSaving(true);
    setStatus(null);

    try {
      const res = await fetch('/api/admin/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (res.ok) {
        setSaved(config);
        setStatus({ type: 'success', message: 'Config saved' });
      } else {
        const json = await res.json();
        setStatus({ type: 'error', message: json.error ?? 'Save failed' });
      }
    } catch {
      setStatus({ type: 'error', message: 'Could not confirm the save. Reload to verify.' });
    } finally {
      setSaving(false);
    }
  };

  if (!config) return <p>{status?.message ?? 'Loading model settings…'}</p>;

  const provider = providers[config.extractionProvider];
  const models = provider?.models ?? [];

  return (
    <>
      <h1>Fetcher Config</h1>
      <div className={styles.form}>
        <div className={styles.field}>
          <label className={styles.label}>Extraction Provider</label>
          <select
            className={styles.select}
            value={config.extractionProvider}
            onChange={(e) => {
              const newProvider = e.target.value;
              const firstModel = providers[newProvider]?.models[0]?.id ?? '';
              setConfig({ ...config, extractionProvider: newProvider, extractionModel: firstModel });
            }}
          >
            {!provider && <option disabled value={config.extractionProvider}>{config.extractionProvider} (unavailable)</option>}
            {Object.entries(providers).map(([key, p]) => (
              <option key={key} value={key} disabled={!p.models.length}>
                {p.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Model</label>
          <select
            className={styles.select}
            value={config.extractionModel}
            onChange={(e) => setConfig({ ...config, extractionModel: e.target.value })}
          >
            {!models.some((item) => item.id === config.extractionModel) && (
              <option value={config.extractionModel} disabled>{config.extractionModel} (unavailable)</option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Max Text Length</label>
          <input
            className={styles.input}
            type="number"
            value={config.maxTextLength}
            onChange={(e) => setConfig({ ...config, maxTextLength: Number(e.target.value) })}
            min={1000}
            max={100000}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Verification Agents</label>
          <div className={styles.agentList}>
            {config.verificationAgents.map((agent, i) => (
              <div key={`${agent.provider}-${agent.model}`} className={styles.agentRow}>
                <span className={styles.agentLabel}>
                  {providers[agent.provider]?.displayName ?? agent.provider} / {agent.model}
                </span>
                <button
                  className={styles.removeButton}
                  onClick={() => {
                    const next = config.verificationAgents.filter((_, idx) => idx !== i);
                    setConfig({ ...config, verificationAgents: next });
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <div className={styles.addAgentRow}>
            <select
              className={styles.select}
              value={newAgentProvider}
              onChange={(e) => {
                setNewAgentProvider(e.target.value);
                setNewAgentModel(providers[e.target.value]?.models[0]?.id ?? '');
              }}
            >
              <option value="">Provider...</option>
              {Object.entries(providers).map(([key, p]) => (
                <option key={key} value={key} disabled={!p.models.length}>{p.displayName}</option>
              ))}
            </select>
            <select
              className={styles.select}
              value={newAgentModel}
              onChange={(e) => setNewAgentModel(e.target.value)}
              disabled={!newAgentProvider}
            >
              <option value="">Model...</option>
              {(providers[newAgentProvider]?.models ?? []).map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <button
              className={styles.button}
              disabled={!newAgentProvider || !newAgentModel}
              onClick={() => {
                setConfig({
                  ...config,
                  verificationAgents: [...config.verificationAgents, { provider: newAgentProvider, model: newAgentModel }],
                });
                setNewAgentProvider('');
                setNewAgentModel('');
              }}
            >
              Add
            </button>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>General Chair (Arbitrator)</label>
          <p className={styles.hint}>Optional. Resolves models that reviewers and area chairs cannot agree on.</p>
          {config.arbitratorAgent ? (
            <div className={styles.agentRow}>
              <span className={styles.agentLabel}>
                {providers[config.arbitratorAgent.provider]?.displayName ?? config.arbitratorAgent.provider} / {config.arbitratorAgent.model}
              </span>
              <button
                className={styles.removeButton}
                onClick={() => setConfig({ ...config, arbitratorAgent: null })}
              >
                Remove
              </button>
            </div>
          ) : (
            <div className={styles.addAgentRow}>
              <select
                className={styles.select}
                value={arbProvider}
                onChange={(e) => {
                  setArbProvider(e.target.value);
                  setArbModel(providers[e.target.value]?.models[0]?.id ?? '');
                }}
              >
                <option value="">Provider...</option>
                {Object.entries(providers).map(([key, p]) => (
                  <option key={key} value={key} disabled={!p.models.length}>{p.displayName}</option>
                ))}
              </select>
              <select
                className={styles.select}
                value={arbModel}
                onChange={(e) => setArbModel(e.target.value)}
                disabled={!arbProvider}
              >
                <option value="">Model...</option>
                {(providers[arbProvider]?.models ?? []).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <button
                className={styles.button}
                disabled={!arbProvider || !arbModel}
                onClick={() => {
                  setConfig({ ...config, arbitratorAgent: { provider: arbProvider, model: arbModel } });
                  setArbProvider('');
                  setArbModel('');
                }}
              >
                Set
              </button>
            </div>
          )}
        </div>

        <div className={styles.toggle}>
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
          />
          <span className={styles.toggleLabel}>Fetcher enabled</span>
        </div>

        <button className={styles.button} onClick={handleSave} disabled={saving || !Object.keys(changes).length}>
          {saving ? 'Saving...' : 'Save'}
        </button>

        {status && (
          <div className={`${styles.status} ${status.type === 'success' ? styles.success : styles.error}`}>
            {status.message}
          </div>
        )}
      </div>
    </>
  );
}
