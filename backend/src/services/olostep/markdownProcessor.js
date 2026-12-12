const DEFAULT_MAX_CHUNK_SIZE = 1_000;
const DEFAULT_OVERLAP_RATIO = 0.1;

export function normalizeMarkdown(markdownContent) {
  if (typeof markdownContent !== 'string') {
    throw new TypeError('Markdown content must be a string');
  }
  if (!markdownContent.trim()) {
    throw new TypeError('Markdown content must not be empty');
  }

  const normalizedLines = markdownContent
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  return normalizedLines.replace(/^\n+|\n+$/g, '');
}

function parseMarkdownSections(markdownContent) {
  const sections = [];
  const headingStack = [];
  let currentSection;
  let currentBlock = [];
  let activeFence;

  const ensureSection = () => {
    if (!currentSection) {
      const headings = headingStack.map(({ text }) => text);
      currentSection = {
        headings,
        parentHeadings: headings.slice(0, -1),
        blocks: [],
      };
    }
  };

  const flushBlock = () => {
    if (currentBlock.length > 0) {
      ensureSection();
      currentSection.blocks.push(currentBlock.join('\n'));
      currentBlock = [];
    }
  };

  const flushSection = () => {
    flushBlock();
    if (currentSection?.blocks.length) {
      sections.push(currentSection);
    }
    currentSection = undefined;
  };

  for (const line of markdownContent.split('\n')) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!activeFence) {
        activeFence = { character: marker[0], length: marker.length };
      } else if (
        marker[0] === activeFence.character &&
        marker.length >= activeFence.length &&
        /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(line)
      ) {
        activeFence = undefined;
      }
      ensureSection();
      currentBlock.push(line);
      continue;
    }

    if (activeFence) {
      ensureSection();
      currentBlock.push(line);
      continue;
    }

    if (!line) {
      flushBlock();
      continue;
    }

    const headingMatch = line.match(/^ {0,3}(#{1,6})(?:[ \t]+|$)/);
    if (headingMatch) {
      flushSection();
      const level = headingMatch[1].length;
      while (headingStack.length && headingStack.at(-1).level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text: line });
      currentSection = {
        headings: headingStack.map(({ text }) => text),
        parentHeadings: headingStack.slice(0, -1).map(({ text }) => text),
        blocks: [line],
      };
      continue;
    }

    ensureSection();
    currentBlock.push(line);
  }

  flushSection();
  return sections;
}

function findChunkEnd(markdownContent, start, capacity) {
  const end = Math.min(start + capacity, markdownContent.length);
  if (end === markdownContent.length) {
    return end;
  }

  const minimumBoundary = start + Math.floor((end - start) / 2);
  const searchWindow = markdownContent.slice(minimumBoundary, end);
  const boundaryPatterns = [/\n{2,}/g, /[.!?]+[)"']*[ \t]+/g, /\n/g, /[ \t]+/g];

  for (const pattern of boundaryPatterns) {
    let boundary = -1;
    for (const match of searchWindow.matchAll(pattern)) {
      boundary = minimumBoundary + match.index + match[0].length;
    }
    if (boundary !== -1) {
      return boundary;
    }
  }

  return end;
}

function getHeadingPrefix(headings, maxChunkSize) {
  const selectedHeadings = [];
  for (let index = headings.length - 1; index >= 0; index -= 1) {
    const candidate = [headings[index], ...selectedHeadings].join('\n\n');
    if (candidate.length + 3 > maxChunkSize) {
      break;
    }
    selectedHeadings.unshift(headings[index]);
  }
  return selectedHeadings.join('\n\n');
}

function getChunkCapacity(prefix, maxChunkSize) {
  return maxChunkSize - (prefix ? prefix.length + 2 : 0);
}

function findNextChunkStart(markdownContent, start, end, overlapSize) {
  if (overlapSize === 0) {
    return end;
  }

  const target = Math.max(start + 1, end - overlapSize);
  for (let index = target; index < end; index += 1) {
    if (/\s/.test(markdownContent[index])) {
      const boundary = index + 1;
      if (boundary < end) {
        return boundary;
      }
    }
  }

  return end;
}

function chunkSection(section, maxChunkSize, overlapSize) {
  const markdownContent = section.blocks.join('\n\n');
  const chunks = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < markdownContent.length) {
    const headings = chunkIndex === 0 ? section.parentHeadings : section.headings;
    const prefix = getHeadingPrefix(headings, maxChunkSize);
    const capacity = getChunkCapacity(prefix, maxChunkSize);
    const end = findChunkEnd(markdownContent, start, capacity);
    const content = markdownContent.slice(start, end);
    const chunkContent = prefix ? `${prefix}\n\n${content}` : content;

    if (chunkContent.trim()) {
      chunks.push({ content: chunkContent });
    }

    if (end >= markdownContent.length) {
      break;
    }

    const nextHeadings = section.headings;
    const nextPrefix = getHeadingPrefix(nextHeadings, maxChunkSize);
    const nextCapacity = getChunkCapacity(nextPrefix, maxChunkSize);
    const effectiveOverlap = Math.min(overlapSize, Math.floor(nextCapacity / 2));
    const nextStart = findNextChunkStart(
      markdownContent,
      start,
      end,
      effectiveOverlap
    );
    start = nextStart > start && nextStart < end ? nextStart : end;
    chunkIndex += 1;
  }

  return chunks;
}

export function chunkMarkdown(markdownContent, options = {}) {
  const normalizedMarkdown = normalizeMarkdown(markdownContent);
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Chunking options must be an object');
  }

  const allowedOptions = new Set(['maxChunkSize', 'overlapSize']);
  if (Object.keys(options).some((key) => !allowedOptions.has(key))) {
    throw new TypeError('Chunking options contain unsupported fields');
  }

  const maxChunkSize =
    options.maxChunkSize === undefined ? DEFAULT_MAX_CHUNK_SIZE : options.maxChunkSize;
  if (!Number.isSafeInteger(maxChunkSize) || maxChunkSize <= 0) {
    throw new RangeError('maxChunkSize must be a positive safe integer');
  }

  const overlapSize =
    options.overlapSize === undefined
      ? Math.floor(maxChunkSize * DEFAULT_OVERLAP_RATIO)
      : options.overlapSize;
  if (!Number.isSafeInteger(overlapSize) || overlapSize < 0) {
    throw new RangeError('overlapSize must be a non-negative safe integer');
  }
  if (overlapSize > Math.floor(maxChunkSize / 2)) {
    throw new RangeError('overlapSize must not exceed half of maxChunkSize');
  }

  return parseMarkdownSections(normalizedMarkdown).flatMap((section) =>
    chunkSection(section, maxChunkSize, overlapSize)
  );
}
