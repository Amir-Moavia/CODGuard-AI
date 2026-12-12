import { apiClient } from './client';
import type { KnowledgeChunk } from '../types/api';

export type KnowledgeCategory = KnowledgeChunk['category'];

export async function searchKnowledge(
  query: string,
  category?: KnowledgeCategory
): Promise<KnowledgeChunk[]> {
  const { data } = await apiClient.get<{ results: KnowledgeChunk[] }>(
    '/stores/current/knowledge/search',
    { params: { q: query, category, limit: 20 } }
  );
  return data.results;
}
