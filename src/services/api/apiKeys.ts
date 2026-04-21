/**
 * API 密钥管理
 */

import { apiClient } from './client';
import type { AccessApiKey } from '@/types';

const normalizeAccessApiKey = (item: unknown): AccessApiKey | null => {
  if (typeof item === 'string') {
    const key = item.trim();
    return key ? { key } : null;
  }

  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return null;
  }

  const record = item as Record<string, unknown>;
  const key = String(record.key ?? record.Key ?? record['api-key'] ?? record.apiKey ?? '').trim();
  if (!key) return null;

  const name = String(record.name ?? record.Name ?? record['api-key-name'] ?? record.apiKeyName ?? '').trim();
  return name ? { name, key } : { key };
};

export const apiKeysApi = {
  async list(): Promise<AccessApiKey[]> {
    const data = await apiClient.get<Record<string, unknown>>('/api-keys');
    const keys = data['api-keys'] ?? data.apiKeys;
    return Array.isArray(keys) ? keys.map(normalizeAccessApiKey).filter(Boolean) as AccessApiKey[] : [];
  },

  replace: (keys: AccessApiKey[]) => apiClient.put('/api-keys', keys),

  update: (index: number, value: AccessApiKey) => apiClient.patch('/api-keys', { index, value }),

  delete: (index: number) => apiClient.delete(`/api-keys?index=${index}`)
};
