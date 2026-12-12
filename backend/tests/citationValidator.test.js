import { describe, expect, it } from 'vitest';
import { validateKnowledgeCitations } from '../src/services/citationValidator.js';

describe('knowledge citation validation', () => {
  const chunks = [
    {
      title: 'Delivery',
      sourceUrl: 'https://shop.example/delivery',
      content: 'Delivery takes three working days.',
    },
    {
      title: 'Returns',
      sourceUrl: 'https://shop.example/returns',
      content: 'Returns are accepted within 30 days.',
    },
  ];

  it('returns citations only when exact evidence excerpts belong to retrieved sources', () => {
    expect(
      validateKnowledgeCitations(
        [
          { url: 'https://shop.example/returns', evidence: 'Returns are accepted within 30 days.' },
          { url: 'https://shop.example/delivery', evidence: 'Delivery takes three working days.' },
        ],
        chunks
      )
    ).toEqual([
      { title: 'Returns', url: 'https://shop.example/returns' },
      { title: 'Delivery', url: 'https://shop.example/delivery' },
    ]);
  });

  it('deduplicates repeated valid citations', () => {
    expect(
      validateKnowledgeCitations(
        [
          { url: 'https://shop.example/returns', evidence: 'Returns are accepted within 30 days.' },
          { url: 'https://shop.example/returns', evidence: 'Returns are accepted within 30 days.' },
        ],
        chunks
      )
    ).toEqual([{ title: 'Returns', url: 'https://shop.example/returns' }]);
  });

  it('rejects missing, fabricated, malformed, non-HTTP, or unsupported citations', () => {
    expect(validateKnowledgeCitations([], chunks)).toBeNull();
    expect(
      validateKnowledgeCitations(
        [{ url: 'https://fake.example/policy', evidence: 'A policy excerpt.' }],
        chunks
      )
    ).toBeNull();
    expect(
      validateKnowledgeCitations(
        [{ url: 'javascript:alert(1)', evidence: 'A policy excerpt.' }],
        chunks
      )
    ).toBeNull();
    expect(
      validateKnowledgeCitations(
        [{ url: 'not-a-url', evidence: 'A policy excerpt.' }],
        chunks
      )
    ).toBeNull();
    expect(
      validateKnowledgeCitations(
        [{ url: 'https://shop.example/delivery', evidence: 'International delivery is available.' }],
        chunks
      )
    ).toBeNull();
    expect(
      validateKnowledgeCitations(
        [{ url: 'https://shop.example/delivery', evidence: '' }],
        chunks
      )
    ).toBeNull();
  });
});
