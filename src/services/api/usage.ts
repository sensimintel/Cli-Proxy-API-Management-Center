/**
 * 使用统计相关 API
 */

import { apiClient } from './client';
import { computeKeyStats, KeyStats } from '@/utils/usage';

const USAGE_TIMEOUT_MS = 60 * 1000;

export interface UsageExportPayload {
  version?: number;
  exported_at?: string;
  usage?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface UsageImportResponse {
  added?: number;
  skipped?: number;
  total_requests?: number;
  failed_requests?: number;
  [key: string]: unknown;
}

export interface UsageQueryParams {
  from?: string;
  to?: string;
  api?: string;
  model?: string;
}

export interface UsageDetailsQueryParams extends UsageQueryParams {
  source?: string;
  auth_index?: string;
  failed?: boolean;
  limit?: number;
  cursor?: string;
}

export interface UsageDetailsResponse {
  details?: unknown[];
  next_cursor?: string;
  has_more?: boolean;
  limit?: number;
  [key: string]: unknown;
}

export const usageApi = {
  /**
   * 获取使用统计摘要。后端不会在此接口返回完整请求明细。
   */
  getUsage: (params: UsageQueryParams = {}) =>
    apiClient.get<Record<string, unknown>>('/usage', { params, timeout: USAGE_TIMEOUT_MS }),

  /**
   * 分页获取请求明细。
   */
  getUsageDetails: (params: UsageDetailsQueryParams = {}) =>
    apiClient.get<UsageDetailsResponse>('/usage/details', { params, timeout: USAGE_TIMEOUT_MS }),

  /**
   * 导出使用统计快照
   */
  exportUsage: (params: UsageQueryParams = {}) =>
    apiClient.get<UsageExportPayload>('/usage/export', { params, timeout: USAGE_TIMEOUT_MS }),

  /**
   * 导入使用统计快照
   */
  importUsage: (payload: unknown) =>
    apiClient.post<UsageImportResponse>('/usage/import', payload, { timeout: USAGE_TIMEOUT_MS }),

  /**
   * 计算密钥成功/失败统计，必要时会先获取 usage 数据
   */
  async getKeyStats(usageData?: unknown): Promise<KeyStats> {
    let payload = usageData;
    if (!payload) {
      const response = await apiClient.get<Record<string, unknown>>('/usage', {
        timeout: USAGE_TIMEOUT_MS,
      });
      payload = response?.usage ?? response;
    }
    return computeKeyStats(payload);
  },
};
