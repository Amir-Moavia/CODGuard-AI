function normalizeHttpUrl(value) {
  if (typeof value !== 'string') {
    return null;
  }
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function validateKnowledgeCitations(citations, knowledgeChunks) {
  if (!Array.isArray(citations) || citations.length === 0 || !Array.isArray(knowledgeChunks)) {
    return null;
  }

  const allowedSources = new Map();
  for (const chunk of knowledgeChunks) {
    const url = normalizeHttpUrl(chunk?.sourceUrl);
    if (url && typeof chunk.title === 'string' && typeof chunk.content === 'string') {
      allowedSources.set(url, { title: chunk.title, url, content: chunk.content });
    }
  }

  const validatedCitations = [];
  const seen = new Set();
  for (const citation of citations) {
    const normalized = normalizeHttpUrl(citation?.url);
    const source = normalized ? allowedSources.get(normalized) : null;
    if (
      !source ||
      typeof citation.evidence !== 'string' ||
      !citation.evidence.trim() ||
      !source.content.includes(citation.evidence.trim())
    ) {
      return null;
    }
    if (!seen.has(normalized)) {
      validatedCitations.push({ title: source.title, url: source.url });
      seen.add(normalized);
    }
  }

  return validatedCitations.length ? validatedCitations : null;
}
