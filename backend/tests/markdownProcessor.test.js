import { describe, expect, it } from 'vitest';
import {
  chunkMarkdown,
  normalizeMarkdown,
} from '../src/services/olostep/markdownProcessor.js';

describe('normalizeMarkdown', () => {
  it('returns valid Markdown unchanged when it is already normalized', () => {
    const markdown = '# Product\n\nA useful description.';

    expect(normalizeMarkdown(markdown)).toBe(markdown);
  });

  it('normalizes Windows line endings', () => {
    expect(normalizeMarkdown('# Heading\r\n\r\nParagraph.')).toBe('# Heading\n\nParagraph.');
  });

  it('preserves Unix line endings', () => {
    expect(normalizeMarkdown('# Heading\n\nParagraph.')).toBe('# Heading\n\nParagraph.');
  });

  it('reduces excessive consecutive blank lines to one blank line', () => {
    expect(normalizeMarkdown('First paragraph.\n\n\n\nSecond paragraph.')).toBe(
      'First paragraph.\n\nSecond paragraph.'
    );
  });

  it('removes trailing spaces and tabs from lines', () => {
    expect(normalizeMarkdown('Heading  \nParagraph.\t\n')).toBe('Heading\nParagraph.');
  });

  it('preserves headings and paragraph separation', () => {
    expect(normalizeMarkdown('## Returns\n\nItems can be returned within 14 days.')).toBe(
      '## Returns\n\nItems can be returned within 14 days.'
    );
  });

  it('preserves links and list structure', () => {
    const markdown = [
      'Visit [our help page](https://shop.example/help).',
      '',
      '- Free delivery',
      '- [Return policy](https://shop.example/returns)',
    ].join('\n');

    expect(normalizeMarkdown(markdown)).toBe(markdown);
  });

  it('preserves Markdown tables', () => {
    const markdown = [
      '| Product | Price |',
      '| --- | ---: |',
      '| Shirt | PKR 1,500 |',
    ].join('\n');

    expect(normalizeMarkdown(markdown)).toBe(markdown);
  });

  it('rejects an empty string', () => {
    expect(() => normalizeMarkdown('')).toThrow('Markdown content must not be empty');
  });

  it('rejects whitespace-only content', () => {
    expect(() => normalizeMarkdown(' \t\r\n  ')).toThrow('Markdown content must not be empty');
  });

  it('rejects non-string input', () => {
    expect(() => normalizeMarkdown(null)).toThrow('Markdown content must be a string');
    expect(() => normalizeMarkdown(42)).toThrow('Markdown content must be a string');
    expect(() => normalizeMarkdown({ content: '# Heading' })).toThrow(
      'Markdown content must be a string'
    );
  });

  it('does not modify the original input', () => {
    const markdown = '# Product  \r\n\r\n\nDescription.';

    normalizeMarkdown(markdown);

    expect(markdown).toBe('# Product  \r\n\r\n\nDescription.');
  });
});

describe('chunkMarkdown', () => {
  it('returns short content as one model-compatible content chunk', () => {
    expect(chunkMarkdown('# Product\n\nPKR 1,500')).toEqual([
      { content: '# Product\n\nPKR 1,500' },
    ]);
  });

  it('splits long content into multiple chunks', () => {
    const chunks = chunkMarkdown('Delivery is available across Pakistan. '.repeat(60));

    expect(chunks.length).toBeGreaterThan(1);
  });

  it('keeps every chunk within the configured maximum size', () => {
    const chunks = chunkMarkdown('Shipping takes three to five business days. '.repeat(20), {
      maxChunkSize: 64,
      overlapSize: 8,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(({ content }) => content.length <= 64)).toBe(true);
  });

  it('includes bounded overlap between consecutive chunks', () => {
    const chunks = chunkMarkdown(
      'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty.',
      { maxChunkSize: 30, overlapSize: 5 }
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1].content).toContain('six');
    expect(chunks[2].content).toContain('ten');
    expect(chunks.some(({ content }) => content.startsWith('teen'))).toBe(false);
    expect(chunks.every(({ content }) => content.length <= 30)).toBe(true);
  });

  it('preserves heading context when a section spans multiple chunks', () => {
    const chunks = chunkMarkdown(
      `## Delivery Policy\n\n${'Delivery takes three to five business days. '.repeat(8)}`,
      { maxChunkSize: 70, overlapSize: 5 }
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(({ content }) => content.includes('## Delivery Policy'))).toBe(true);
  });

  it('prefers paragraph boundaries when splitting content', () => {
    const firstParagraph = 'The first paragraph explains standard shipping.';
    const secondParagraph = 'The second paragraph explains express delivery.';
    const chunks = chunkMarkdown(`${firstParagraph}\n\n${secondParagraph}`, {
      maxChunkSize: 60,
      overlapSize: 0,
    });

    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toContain(firstParagraph);
    expect(chunks[1].content).toContain(secondParagraph);
  });

  it('preserves list syntax and Markdown formatting', () => {
    const markdown = [
      '# Product details',
      '',
      '- Material: cotton',
      '- Price: **PKR 1,500**',
      '- [Size guide](https://shop.example/sizes)',
    ].join('\n');

    expect(chunkMarkdown(markdown)).toEqual([{ content: markdown }]);
  });

  it('safely splits a very long paragraph and unbroken text', () => {
    const chunks = chunkMarkdown('x'.repeat(250), { maxChunkSize: 40, overlapSize: 4 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(({ content }) => content.length <= 40)).toBe(true);
    expect(chunks.every(({ content }) => content.length > 0)).toBe(true);
  });

  it('rejects empty or invalid Markdown input', () => {
    expect(() => chunkMarkdown('')).toThrow('Markdown content must not be empty');
    expect(() => chunkMarkdown(' \n\t ')).toThrow('Markdown content must not be empty');
    expect(() => chunkMarkdown(null)).toThrow('Markdown content must be a string');
  });

  it('rejects invalid chunk-size and overlap options', () => {
    expect(() => chunkMarkdown('content', { maxChunkSize: 0 })).toThrow(
      'maxChunkSize must be a positive safe integer'
    );
    expect(() => chunkMarkdown('content', { maxChunkSize: 2.5 })).toThrow(
      'maxChunkSize must be a positive safe integer'
    );
    expect(() => chunkMarkdown('content', { overlapSize: -1 })).toThrow(
      'overlapSize must be a non-negative safe integer'
    );
    expect(() => chunkMarkdown('content', { maxChunkSize: 10, overlapSize: 6 })).toThrow(
      'overlapSize must not exceed half of maxChunkSize'
    );
    expect(() => chunkMarkdown('content', { chunkSize: 10 })).toThrow(
      'Chunking options contain unsupported fields'
    );
    expect(() => chunkMarkdown('content', null)).toThrow('Chunking options must be an object');
  });

  it('does not produce empty chunks', () => {
    const chunks = chunkMarkdown('# Heading\n\nParagraph.\n\n## Next\n\nMore details.', {
      maxChunkSize: 20,
      overlapSize: 0,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(({ content }) => content.trim().length > 0)).toBe(true);
  });

  it('produces deterministic output for identical input and options', () => {
    const markdown = '# Shipping\n\n' + 'Orders arrive in three to five business days. '.repeat(10);
    const options = { maxChunkSize: 80, overlapSize: 8 };

    expect(chunkMarkdown(markdown, options)).toEqual(chunkMarkdown(markdown, options));
  });
});
