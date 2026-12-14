import { apiClient } from './client';
import type { Store } from '../types/api';

export interface StoreSettingsUpdate {
  name?: string;
  websiteUrl?: string;
  highValueThresholdPKR?: number;
  duplicateWindowHours?: number;
  maxFollowUps?: number;
  followUpIntervalMinutes?: number;
}

export async function updateStoreSettings(update: StoreSettingsUpdate): Promise<Store> {
  const { data } = await apiClient.patch<{ store: Store }>('/stores/current', update);
  return data.store;
}
