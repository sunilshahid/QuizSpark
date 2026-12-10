/**
 * Zero-AI Regex MCQ Parser (supports Book, Unit, Chapter, Topic, and custom Tags)
 */

const ALLOWED_TAGS = ['Past Paper', 'General', 'Book Question'];

const AI_GENERATION_PROMPT = `Generate 30 multiple-choice questions on the topic: "[CHAPTER / TOPIC NAME]".

You MUST follow this EXACT plain-text format for every question so my automated regex parser can read it without errors. Do not add numbering, markdown bolding (**), bullet points, or any intro/outro text.

===MCQ_START===
BOOK: [Book Name]
UNIT: [Unit Name]
CHAPTER: [Exact Chapter Name]
TOPIC: [Specific Topic Name]
TAGS: [Comma-separated tags, e.g., Past Paper, Book Question, General]
Q: [Write the full question text here on one line]
A: [Option A text]
B: [Option B text]
C: [Option C text]
D: [Option D text]
ANS: [Single uppercase letter ONLY: A, B, C, or D]
EXP: [Clear 1-3 sentence explanation of why the correct option is right]
===MCQ_END===

Strict Rules:
1. Every question MUST include all fields cleanly.
2. Never put "A)", "B." or bullets inside the option text—just the text after "A: ".
3. ANS must be a single letter (A, B, C, or D) with nothing else on that line.
4. Keep each field on a single line.
5. Output ONLY the formatted blocks from ===MCQ_START=== to ===MCQ_END===.`;

function normalizeTags(rawTags, defaultTags = ['General']) {
  if (!rawTags) return [...defaultTags];
  const list = Array.isArray(rawTags)
    ? rawTags
    : String(rawTags)
        .split(/[,;|]/)
        .map((t) => t.trim())
        .filter(Boolean);

  const normalized = [];
  for (const tag of list) {
    const lower = tag.toLowerCase();
    if (lower === 'past paper' || lower === 'past papers') normalized.push('Past Paper');
    else if (lower === 'book question' || lower === 'book questions') normalized.push('Book Question');
    else if (lower === 'general') normalized.push('General');
    else if (tag.length > 0 && tag.length <= 50) normalized.push(tag);
  }
  const unique = [...new Set(normalized)];
  return unique.length > 0 ? unique : [...defaultTags];
}

function validateMcqItem(item) {
  const warnings = [];
  if (!item.question_text || item.question_text.length < 5) warnings.push('Question text looks too short or missing');
  if (!item.option_a) warnings.push('Missing Option A');
  if (!item.option_b) warnings.push('Missing Option B');
  if (!item.option_c) warnings.push('Missing Option C');
  if (!item.option_d) warnings.push('Missing Option D');
  if (!['A', 'B', 'C', 'D'].includes(item.correct_option)) warnings.push('Invalid or missing correct answer (must be A/B/C/D)');
  if (!item.explanation) warnings.push('No explanation provided');
  if (!item.chapter) warnings.push('Chapter not specified (will use default)');
  return warnings;
}

function parseStrictBlocks(rawText, defaults = {}) {
  const blockRegex = /===MCQ_START===([\s\S]*?)===MCQ_END===/gi;
  const matches = [...rawText.matchAll(blockRegex)];
  if (matches.length === 0) return [];

  const results = [];
  for (const match of matches) {
    const body = match[1].replace(/\r\n/g, '\n').trim();
    const getField = (key) => {
      const regex = new RegExp(`^${key}\\s*:\\s*(.+)$`, 'im');
      const m = body.match(regex);
      return m ? m[1].trim() : '';
    };

    const rawAns = getField('ANS') || getField('ANSWER');
    const ansMatch = rawAns.toUpperCase().match(/\b([ABCD])\b/);

    const item = {
      book: getField('BOOK') || defaults.book || 'General Book',
      unit: getField('UNIT') || defaults.unit || 'General Unit',
      chapter: getField('CHAPTER') || defaults.chapter || 'General',
      unit_topic: getField('TOPIC') || getField('SUBTOPIC') || defaults.unit_topic || 'General',
      tags: normalizeTags(getField('TAGS'), defaults.tags || ['General']),
      question_text: getField('Q') || getField('QUESTION'),
      option_a: getField('A'),
      option_b: getField('B'),
      option_c: getField('C'),
      option_d: getField('D'),
      correct_option: ansMatch ? ansMatch[1] : '',
      explanation: getField('EXP') || getField('EXPLANATION'),
    };
    item.warnings = validateMcqItem(item);
    results.push(item);
  }
  return results;
}

function parseFallbackNumbered(rawText, defaults = {}) {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const chunks = cleaned
    .split(/\n(?=(?:Q(?:uestion)?\s*)?\d+\s*[\.\):]\s+)/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const results = [];
  for (const chunk of chunks) {
    const optAMatch = chunk.match(/(?:^|\n)\s*\(?A[\)\.\:]\s*(.+)/i);
    const optBMatch = chunk.match(/(?:^|\n)\s*\(?B[\)\.\:]\s*(.+)/i);
    if (!optAMatch || !optBMatch) continue;

    const optCMatch = chunk.match(/(?:^|\n)\s*\(?C[\)\.\:]\s*(.+)/i);
    const optDMatch = chunk.match(/(?:^|\n)\s*\(?D[\)\.\:]\s*(.+)/i);
    const ansMatch = chunk.match(/(?:^|\n)\s*(?:Ans(?:wer)?|Correct(?:\s*Answer)?)\s*[:\-]\s*\(?([ABCD])\)?/i);
    const expMatch = chunk.match(/(?:^|\n)\s*(?:Exp(?:lanation)?|Reason)\s*[:\-]\s*([\s\S]+)$/i);

    const optAIndex = chunk.search(/(?:^|\n)\s*\(?A[\)\.\:]\s*/i);
    const rawQuestion = chunk
      .slice(0, optAIndex)
      .replace(/^(?:Q(?:uestion)?\s*)?\d+\s*[\.\):]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    const item = {
      book: defaults.book || 'General Book',
      unit: defaults.unit || 'General Unit',
      chapter: defaults.chapter || 'General',
      unit_topic: defaults.unit_topic || 'General',
      tags: normalizeTags(defaults.tags, ['General']),
      question_text: rawQuestion,
      option_a: optAMatch[1].trim(),
      option_b: optBMatch[1].trim(),
      option_c: optCMatch ? optCMatch[1].trim() : '',
      option_d: optDMatch ? optDMatch[1].trim() : '',
      correct_option: ansMatch ? ansMatch[1].toUpperCase() : '',
      explanation: expMatch ? expMatch[1].replace(/\s+/g, ' ').trim() : '',
    };
    item.warnings = validateMcqItem(item);
    results.push(item);
  }
  return results;
}

function parseMcqText(rawText, defaults = {}) {
  if (!rawText || typeof rawText !== 'string') {
    return { parser_used: 'none', items: [] };
  }

  const strictItems = parseStrictBlocks(rawText, defaults);
  if (strictItems.length > 0) {
    return { parser_used: 'strict_regex', items: flagInternalDuplicates(strictItems) };
  }

  const fallbackItems = parseFallbackNumbered(rawText, defaults);
  return { parser_used: 'fallback_numbered_regex', items: flagInternalDuplicates(fallbackItems) };
}

function flagInternalDuplicates(items) {
  const seen = new Set();
  return items.map((item, idx) => {
    const key = (item.question_text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const warnings = [...(item.warnings || [])];
    if (key && seen.has(key)) {
      warnings.push('Duplicate question in this upload batch');
    } else if (key) {
      seen.add(key);
    }
    return {
      temp_id: `item_${Date.now()}_${idx}`,
      ...item,
      warnings,
    };
  });
}

module.exports = {
  ALLOWED_TAGS,
  AI_GENERATION_PROMPT,
  normalizeTags,
  validateMcqItem,
  parseMcqText,
};
