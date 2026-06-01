import { create } from 'zustand';
import { usageApi } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  computeKeyStatsFromDetails,
  normalizeUsageEvents,
  type KeyStats,
  type UsageDetail,
} from '@/utils/usage';
import i18n from '@/i18n';

export const USAGE_STATS_STALE_TIME_MS = 240_000;

export type LoadUsageStatsOptions = {
  force?: boolean;
  staleTimeMs?: number;
  from?: string;
  to?: string;
  api?: string;
  model?: string;
};

type UsageStatsSnapshot = Record<string, unknown>;

type UsageStatsState = {
  usage: UsageStatsSnapshot | null;
  keyStats: KeyStats;
  usageDetails: UsageDetail[];
  usageDetailsNextCursor: string | null;
  usageDetailsHasMore: boolean;
  usageDetailsLoading: boolean;
  usageDetailsError: string | null;
  loading: boolean;
  error: string | null;
  lastRefreshedAt: number | null;
  scopeKey: string;
  loadUsageStats: (options?: LoadUsageStatsOptions) => Promise<void>;
  loadUsageDetails: (
    options?: LoadUsageStatsOptions & { cursor?: string; append?: boolean; limit?: number }
  ) => Promise<void>;
  clearUsageStats: () => void;
};

const createEmptyKeyStats = (): KeyStats => ({ bySource: {}, byAuthIndex: {} });

let usageRequestToken = 0;
let usageDetailsRequestToken = 0;
let inFlightUsageRequest: { id: number; scopeKey: string; promise: Promise<void> } | null = null;

const buildUsageScopeKey = (
  apiBase: string,
  managementKey: string,
  options: LoadUsageStatsOptions = {}
) =>
  `${apiBase}::${managementKey}::${JSON.stringify({
    from: options.from || '',
    to: options.to || '',
    api: options.api || '',
    model: options.model || '',
  })}`;

const getErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : i18n.t('usage_stats.loading_error');

export const useUsageStatsStore = create<UsageStatsState>((set, get) => ({
  usage: null,
  keyStats: createEmptyKeyStats(),
  usageDetails: [],
  usageDetailsNextCursor: null,
  usageDetailsHasMore: false,
  usageDetailsLoading: false,
  usageDetailsError: null,
  loading: false,
  error: null,
  lastRefreshedAt: null,
  scopeKey: '',

  loadUsageStats: async (options = {}) => {
    const force = options.force === true;
    const staleTimeMs = options.staleTimeMs ?? USAGE_STATS_STALE_TIME_MS;
    const { apiBase = '', managementKey = '' } = useAuthStore.getState();
    const scopeKey = buildUsageScopeKey(apiBase, managementKey, options);
    const state = get();
    const scopeChanged = state.scopeKey !== scopeKey;

    // 先复用同源 in-flight 请求，避免多个页面同时发起重复 /usage。
    if (inFlightUsageRequest && inFlightUsageRequest.scopeKey === scopeKey) {
      await inFlightUsageRequest.promise;
      return;
    }

    // 连接目标变化时，旧请求结果必须失效。
    if (inFlightUsageRequest && inFlightUsageRequest.scopeKey !== scopeKey) {
      usageRequestToken += 1;
      inFlightUsageRequest = null;
    }

    const fresh =
      !scopeChanged &&
      state.lastRefreshedAt !== null &&
      Date.now() - state.lastRefreshedAt < staleTimeMs;

    if (!force && fresh) {
      return;
    }

    if (scopeChanged) {
      set({
        usage: null,
        keyStats: createEmptyKeyStats(),
        usageDetails: [],
        usageDetailsNextCursor: null,
        usageDetailsHasMore: false,
        usageDetailsLoading: false,
        usageDetailsError: null,
        error: null,
        lastRefreshedAt: null,
        scopeKey,
      });
    }

    const requestId = (usageRequestToken += 1);
    set({ loading: true, error: null, scopeKey });

    const requestPromise = (async () => {
      try {
        const usageResponse = await usageApi.getUsage({
          from: options.from,
          to: options.to,
          api: options.api,
          model: options.model,
        });
        const rawUsage = usageResponse?.usage ?? usageResponse;
        const usage =
          rawUsage && typeof rawUsage === 'object' ? (rawUsage as UsageStatsSnapshot) : null;

        if (requestId !== usageRequestToken) return;

        set({
          usage,
          loading: false,
          error: null,
          lastRefreshedAt: Date.now(),
          scopeKey,
        });
      } catch (error: unknown) {
        if (requestId !== usageRequestToken) return;
        const message = getErrorMessage(error);
        set({
          loading: false,
          error: message,
          scopeKey,
        });
        throw new Error(message);
      } finally {
        if (inFlightUsageRequest?.id === requestId) {
          inFlightUsageRequest = null;
        }
      }
    })();

    inFlightUsageRequest = { id: requestId, scopeKey, promise: requestPromise };
    await requestPromise;
  },

  loadUsageDetails: async (options = {}) => {
    const { apiBase = '', managementKey = '' } = useAuthStore.getState();
    const scopeKey = buildUsageScopeKey(apiBase, managementKey, options);
    const requestId = (usageDetailsRequestToken += 1);
    const append = options.append === true;

    set((state) => ({
      usageDetailsLoading: true,
      usageDetailsError: null,
      usageDetails: append ? state.usageDetails : [],
      usageDetailsNextCursor: append ? state.usageDetailsNextCursor : null,
      usageDetailsHasMore: append ? state.usageDetailsHasMore : false,
      scopeKey,
    }));

    try {
      const response = await usageApi.getUsageDetails({
        from: options.from,
        to: options.to,
        api: options.api,
        model: options.model,
        limit: options.limit ?? 500,
        cursor: options.cursor,
      });
      if (requestId !== usageDetailsRequestToken) return;

      const nextDetails = normalizeUsageEvents(
        Array.isArray(response.details) ? response.details : []
      );
      set((state) => {
        const details = append ? [...state.usageDetails, ...nextDetails] : nextDetails;
        return {
          usageDetails: details,
          keyStats: computeKeyStatsFromDetails(details),
          usageDetailsNextCursor:
            typeof response.next_cursor === 'string' && response.next_cursor
              ? response.next_cursor
              : null,
          usageDetailsHasMore: response.has_more === true,
          usageDetailsLoading: false,
          usageDetailsError: null,
          scopeKey,
        };
      });
    } catch (error: unknown) {
      if (requestId !== usageDetailsRequestToken) return;
      const message = getErrorMessage(error);
      set({
        usageDetailsLoading: false,
        usageDetailsError: message,
        scopeKey,
      });
      throw new Error(message);
    }
  },

  clearUsageStats: () => {
    usageRequestToken += 1;
    usageDetailsRequestToken += 1;
    inFlightUsageRequest = null;
    set({
      usage: null,
      keyStats: createEmptyKeyStats(),
      usageDetails: [],
      usageDetailsNextCursor: null,
      usageDetailsHasMore: false,
      usageDetailsLoading: false,
      usageDetailsError: null,
      loading: false,
      error: null,
      lastRefreshedAt: null,
      scopeKey: '',
    });
  },
}));
