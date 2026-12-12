import { describe, expect, it } from 'vitest';
import { classifyKnowledgeChunk } from '../src/services/olostep/knowledgeClassifier.js';

describe('classifyKnowledgeChunk', () => {
  it('classifies delivery policy content', () => {
    const result = classifyKnowledgeChunk(
      '## Delivery Policy\n\nOrders are dispatched within two business days. Delivery takes three to five days.'
    );

    expect(result).toMatchObject({
      category: 'DELIVERY',
      reason: 'Matched delivery or shipping information signals.',
    });
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('classifies return and refund policy content', () => {
    const result = classifyKnowledgeChunk(
      '## Returns & Refunds\n\nItems may be returned within 14 days for a refund or exchange if unused.'
    );

    expect(result.category).toBe('RETURNS');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('uses GENERAL with low confidence for payment content absent from the taxonomy', () => {
    const result = classifyKnowledgeChunk(
      '## Payment Policy\n\nWe accept Visa, Mastercard, bank transfer, and cash on delivery.'
    );

    expect(result).toEqual({
      category: 'GENERAL',
      confidence: 0.4,
      reason: 'Payment content has no dedicated schema category; using GENERAL.',
    });
  });

  it('classifies product information', () => {
    const result = classifyKnowledgeChunk(
      '## Product Details\n\nSKU: JKT-12\nMaterial: cotton\nPrice: PKR 2,500\nAvailable sizes: S, M, L.'
    );

    expect(result.category).toBe('PRODUCT');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('classifies FAQ headings and question-answer content', () => {
    const result = classifyKnowledgeChunk(
      '## Frequently Asked Questions\n\nQ: How can I contact support?\nA: Email support@example.com.'
    );

    expect(result).toMatchObject({ category: 'FAQ', confidence: 0.9 });
  });

  it('uses GENERAL with low confidence for ambiguous content', () => {
    const result = classifyKnowledgeChunk(
      'Please return to the homepage if you need more information.'
    );

    expect(result).toMatchObject({ category: 'GENERAL', confidence: 0.25 });
  });

  it('rejects empty or whitespace-only content', () => {
    expect(() => classifyKnowledgeChunk('')).toThrow('Knowledge chunk content must not be empty');
    expect(() => classifyKnowledgeChunk(' \n\t ')).toThrow(
      'Knowledge chunk content must not be empty'
    );
  });

  it('uses GENERAL when distinct topic signals conflict', () => {
    const result = classifyKnowledgeChunk(
      '## Delivery Policy\n\nOrders ship within three days.\n\n## Refund Policy\n\nRefunds are available within 14 days.'
    );

    expect(result).toEqual({
      category: 'GENERAL',
      confidence: 0.2,
      reason: 'Conflicting topic signals; using the GENERAL fallback.',
    });
  });

  it('uses heading context to classify otherwise generic content', () => {
    const result = classifyKnowledgeChunk('## Shipping Information\n\nOrders arrive in 3-5 days.');

    expect(result.category).toBe('DELIVERY');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('returns deterministic results for repeated classification', () => {
    const content = '## Returns Policy\n\nItems may be returned within 14 days.';

    expect(classifyKnowledgeChunk(content)).toEqual(classifyKnowledgeChunk(content));
  });

  it('rejects non-string input', () => {
    expect(() => classifyKnowledgeChunk(null)).toThrow('Knowledge chunk content must be a string');
    expect(() => classifyKnowledgeChunk(42)).toThrow('Knowledge chunk content must be a string');
    expect(() => classifyKnowledgeChunk({ content: 'Shipping details' })).toThrow(
      'Knowledge chunk content must be a string'
    );
  });
});
