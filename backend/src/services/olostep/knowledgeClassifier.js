import { normalizeMarkdown } from './markdownProcessor.js';

const CATEGORY_RULES = [
  {
    category: 'RETURNS',
    headingSignals: [/\breturns?\b/i, /\brefunds?\b/i, /\bexchanges?\b/i],
    strongSignals: [
      /\breturn(?:s)? policy\b/i,
      /\brefund policy\b/i,
      /\bexchange policy\b/i,
      /\breturn(?:s)? within \d+ days?\b/i,
      /\brefund(?:s)? within \d+ days?\b/i,
      /\breturn or exchange\b/i,
    ],
    supportingSignals: [
      /\breturn(?:s|ed)?\b/i,
      /\brefund(?:s|ed)?\b/i,
      /\bexchange(?:s|d)?\b/i,
      /\boriginal packaging\b/i,
      /\bstore credit\b/i,
    ],
    reason: 'Matched return, refund, or exchange policy signals.',
  },
  {
    category: 'DELIVERY',
    headingSignals: [/\bdelivery\b/i, /\bshipping\b/i, /\bdispatch\b/i],
    strongSignals: [
      /\b(?:delivery|shipping) (?:policy|information|details|time|times|fee|fees|charge|charges|options|area|areas)\b/i,
      /\b(?:estimated|expected) delivery\b/i,
      /\bdispatch(?:ed)? within\b/i,
      /\bdelivery areas?\b/i,
    ],
    supportingSignals: [
      /\bdelivery\b/i,
      /\bshipping\b/i,
      /\bdispatch(?:ed)?\b/i,
      /\btracking\b/i,
      /\bcourier\b/i,
      /\btransit\b/i,
    ],
    reason: 'Matched delivery or shipping information signals.',
  },
  {
    category: 'PRODUCT',
    headingSignals: [
      /\bproducts?\b/i,
      /\bproduct (?:details?|description|specifications?)\b/i,
      /\bsize guide\b/i,
    ],
    strongSignals: [
      /\bproduct (?:details?|description|specifications?)\b/i,
      /\bmaterial\s*:/i,
      /\bingredients?\s*:/i,
      /\bsku\s*[:#]/i,
      /\bavailable sizes?\b/i,
    ],
    supportingSignals: [
      /\bPKR\s*[\d,]+/i,
      /\bprice\s*:/i,
      /\bmaterials?\b/i,
      /\bingredients?\b/i,
      /\bsizes?\b/i,
      /\bcolou?rs?\b/i,
      /\bfeatures?\b/i,
      /\bmodels?\b/i,
    ],
    reason: 'Matched product information signals.',
  },
];

const PAYMENT_SIGNALS = [
  /\bpayment policy\b/i,
  /\bpayment methods?\b/i,
  /\bpayment options?\b/i,
  /\bcash on delivery\b/i,
  /\bcredit cards?\b/i,
  /\bdebit cards?\b/i,
  /\bbank transfer\b/i,
  /\bpayment accepted\b/i,
];

const FAQ_HEADING = /\b(?:faqs?|frequently asked questions|common questions)\b/i;
const QUESTION_MARKER = /^\s*(?:q(?:uestion)?\s*[:.)])/i;
const ANSWER_MARKER = /^\s*(?:a(?:nswer)?\s*[:.)])/i;

function countSignals(text, signals) {
  return signals.reduce((count, signal) => count + Number(signal.test(text)), 0);
}

function scoreCategory(content, headings, rule) {
  const headingCount = countSignals(headings.join('\n'), rule.headingSignals);
  const strongCount = countSignals(content, rule.strongSignals);
  const supportingCount = countSignals(content, rule.supportingSignals);

  return {
    category: rule.category,
    score: headingCount * 5 + strongCount * 3 + supportingCount,
    confident: headingCount > 0 || strongCount > 0 || supportingCount >= 2,
    reason: rule.reason,
  };
}

function getFaqSignal(content, headings) {
  if (countSignals(headings.join('\n'), [FAQ_HEADING])) {
    return { confidence: 0.9, reason: 'Matched a FAQ heading.' };
  }

  const lines = content.split('\n');
  const questionMarkers = lines.filter((line) => QUESTION_MARKER.test(line)).length;
  const answerMarkers = lines.filter((line) => ANSWER_MARKER.test(line)).length;
  const questions = lines.filter((line) => /\?\s*$/.test(line)).length;
  if ((questionMarkers > 0 && answerMarkers > 0) || questions >= 2) {
    return { confidence: 0.8, reason: 'Matched question-and-answer content.' };
  }

  return undefined;
}

function getFallback(content, isConflicting) {
  if (isConflicting) {
    return {
      category: 'GENERAL',
      confidence: 0.2,
      reason: 'Conflicting topic signals; using the GENERAL fallback.',
    };
  }

  if (countSignals(content, PAYMENT_SIGNALS) > 0) {
    return {
      category: 'GENERAL',
      confidence: 0.4,
      reason: 'Payment content has no dedicated schema category; using GENERAL.',
    };
  }

  return {
    category: 'GENERAL',
    confidence: 0.25,
    reason: 'No specific category matched confidently; using GENERAL.',
  };
}

export function classifyKnowledgeChunk(content) {
  if (typeof content !== 'string') {
    throw new TypeError('Knowledge chunk content must be a string');
  }
  if (!content.trim()) {
    throw new TypeError('Knowledge chunk content must not be empty');
  }

  const normalizedContent = normalizeMarkdown(content);
  const headings = normalizedContent
    .split('\n')
    .filter((line) => /^ {0,3}#{1,6}[ \t]+/.test(line))
    .map((line) => line.replace(/^ {0,3}#{1,6}[ \t]+/, ''));

  const topicMatches = CATEGORY_RULES.map((rule) =>
    scoreCategory(normalizedContent, headings, rule)
  )
    .filter(({ confident }) => confident)
    .sort((left, right) => right.score - left.score);

  const strongestTopic = topicMatches[0];
  if (strongestTopic) {
    const secondTopic = topicMatches[1];
    if (secondTopic && strongestTopic.score - secondTopic.score < 2) {
      return getFallback(normalizedContent, true);
    }

    return {
      category: strongestTopic.category,
      confidence: Math.min(
        0.95,
        0.7 + Math.min(strongestTopic.score, 5) * 0.05 - (secondTopic ? 0.1 : 0)
      ),
      reason: strongestTopic.reason,
    };
  }

  const faqSignal = getFaqSignal(normalizedContent, headings);
  if (faqSignal) {
    return {
      category: 'FAQ',
      confidence: faqSignal.confidence,
      reason: faqSignal.reason,
    };
  }

  return getFallback(normalizedContent, false);
}




