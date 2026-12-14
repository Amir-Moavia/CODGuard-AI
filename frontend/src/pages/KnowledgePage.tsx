import { BookOpenText, ExternalLink, FileSearch, Info, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { searchKnowledge, type KnowledgeCategory } from '../api/knowledge';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { PageHeader } from '../components/ui/PageHeader';
import type { KnowledgeChunk } from '../types/api';
import { errorMessage } from '../utils/errors';
import { formatDate, formatLabel } from '../utils/format';

const categories: KnowledgeCategory[] = ['DELIVERY', 'RETURNS', 'FAQ', 'PRODUCT', 'GENERAL'];

export function KnowledgePage() {
  const { store, user } = useAuth();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<KnowledgeCategory | ''>('');
  const [results, setResults] = useState<KnowledgeChunk[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      setError('Enter a phrase to search indexed store knowledge.');
      return;
    }
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      setResults(await searchKnowledge(normalizedQuery, category || undefined));
    } catch (requestError) {
      setError(errorMessage(requestError, 'Knowledge search could not be completed.'));
      setResults([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Store knowledge"
        description="Inspect crawl metadata and search the indexed content available to this store."
      />
      {user?.isDemo && (
        <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800">
          DEMO ENVIRONMENT — The search results below are from preloaded fictional store knowledge, not a live crawl.
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-5">
          <Card className="p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><BookOpenText size={19} /></span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">Knowledge source</h2>
                <p className="mt-1 text-xs text-slate-500">Store details from your authenticated account</p>
              </div>
            </div>
            <dl className="mt-5 divide-y divide-slate-100">
              <div className="py-3">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Store name</dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">{store?.name || '—'}</dd>
              </div>
              <div className="py-3">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Website</dt>
                <dd className="mt-1 break-all text-sm font-medium text-slate-800">{store?.websiteUrl || 'No website configured'}</dd>
              </div>
              <div className="py-3">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Domain</dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">{store?.domain || '—'}</dd>
              </div>
              <div className="grid grid-cols-2 gap-4 py-3">
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Crawl status</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-800">{store?.crawlStatus ? formatLabel(store.crawlStatus) : 'Not available'}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Last crawled</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-700">{store?.lastCrawledAt ? formatDate(store.lastCrawledAt) : 'Not recorded'}</dd>
                </div>
              </div>
              <div className="py-3">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Last crawl job</dt>
                <dd className="mt-1 break-all font-mono text-xs text-slate-600">{store?.lastCrawlJobId || 'No crawl job recorded'}</dd>
              </div>
              <div className="py-3">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Knowledge workflow</dt>
                <dd className="mt-1 text-xs leading-5 text-slate-600">
                  Olostep crawl → extracted pages and source URLs → store-owned indexed chunks → relevant retrieval → grounded answer with citations, or human review when evidence is insufficient.
                </dd>
              </div>
            </dl>
          </Card>

          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
            <div className="flex gap-3">
              <Info aria-hidden="true" className="mt-0.5 shrink-0 text-sky-700" size={17} />
              <div>
                <p className="text-xs font-semibold text-sky-900">Safe, read-only knowledge tools</p>
                <p className="mt-1.5 text-xs leading-5 text-sky-800">
                  Search uses existing chunks belonging to {store?.name || 'this authenticated store'} only. Matching results and their indexed timestamps are shown below; no crawl is triggered and no total-index count is inferred.
                </p>
              </div>
            </div>
          </div>
        </div>

        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><FileSearch size={17} /></span>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Search indexed knowledge</h2>
                <p className="mt-1 text-xs text-slate-500">Search is scoped to the store associated with your session.</p>
              </div>
            </div>
            <form onSubmit={submit} className="mt-5 flex flex-col gap-3 sm:flex-row">
              <label htmlFor="knowledge-query" className="sr-only">Search query</label>
              <div className="relative min-w-0 flex-1">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  id="knowledge-query"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={300}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  placeholder="Try “delivery fee” or “returns”"
                />
              </div>
              <label htmlFor="knowledge-category" className="sr-only">Knowledge category</label>
              <select id="knowledge-category" value={category} onChange={(event) => setCategory(event.target.value as KnowledgeCategory | '')} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100">
                <option value="">All categories</option>
                {categories.map((value) => <option key={value} value={value}>{formatLabel(value)}</option>)}
              </select>
              <Button type="submit" loading={loading} icon={<Search size={15} />}>Search</Button>
            </form>
          </div>

          <div aria-live="polite">
            {error ? (
              <div className="p-5"><ErrorState message={error} /></div>
            ) : loading ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-28 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : results.length ? (
              <div className="divide-y divide-slate-100">
                <div className="px-5 py-3 text-xs text-slate-500">{results.length} matching chunk{results.length === 1 ? '' : 's'} returned (maximum 20)</div>
                {results.map((chunk, index) => (
                  <article key={chunk._id || `${chunk.sourceUrl}-${index}`} className="p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <span className="rounded-full border border-indigo-100 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700">{formatLabel(chunk.category)}</span>
                        <h3 className="mt-2 text-sm font-semibold text-slate-900">{chunk.title || 'Untitled source'}</h3>
                        {chunk.scrapedAt && <p className="mt-1 text-[10px] text-slate-400">Indexed {formatDate(chunk.scrapedAt)}</p>}
                      </div>
                      <a href={chunk.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900">
                        Open source <ExternalLink size={13} />
                      </a>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3.5 text-xs leading-6 text-slate-600">{chunk.content}</p>
                  </article>
                ))}
              </div>
            ) : searched ? (
              <EmptyState title="No matching knowledge found" description="Try a different phrase or remove the category filter. The indexed knowledge search returned no matches." />
            ) : (
              <EmptyState title="Search your indexed content" description="Enter a question or phrase to retrieve matching knowledge chunks from this store." />
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
