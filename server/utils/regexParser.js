/**
 * Zero-AI Regex MCQ Parser (supports optional Book, Unit, Chapter, Topic, and custom Tags)
 * Accepts MCQs with or without CHAPTER / UNIT / BOOK / TOPIC labels,
 * strict ===MCQ_START=== blocks, unwrapped Q:/A:/B:/C:/D:/ANS: blocks,
 * or standard numbered MCQs (with optional markdown bolding).
 */

const ALLOWED_TAGS = ['Past Paper', 'General', 'Book Question'];

const AI_GENERATION_PROMPT = `Generate 30 multiple-choice questions on the topic: "[UNIT / TOPIC NAME]".

You MUST follow this EXACT plain-text format for every question so my automated regex parser can read it without errors. Do not add numbering, markdown bolding (**), bullet points, or any intro/outro text. (CHAPTER is optional — omit it if your subject does not use chapters.)

===MCQ_START===
BOOK: [Book Name]
UNIT: [Unit Name]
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
1. BOOK, UNIT, CHAPTER, and TOPIC are optional (omit CHAPTER if not needed; defaults from Bulk Import will be used for any omitted field).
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
  return warnings;
}

function stripLabelMarkdown(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    // Strip markdown bolding around known field labels like **Q:**, **A)**, **Answer:**, **Chapter:**
    .replace(/^\s*\*\*\s*((?:BOOK|UNIT|CHAPTER|TOPIC|SUBTOPIC|TAGS?|Q(?:UESTION)?|A|B|C|D|ANS(?:WER)?|CORRECT(?:\s+ANSWER)?|EXP(?:LANATION)?|REASON)\s*[:\.\)])\s*\*\*/gim, '$1')
    // Strip markdown bolding around numbered prefixes like **1.** or **Q1:**
    .replace(/^\s*\*\*\s*((?:Q(?:uestion)?\s*)?\d+\s*[\.\):])\s*\*\*/gim, '$1');
}

function extractKeyValueBlock(body, defaults = {}) {
  const cleanBody = stripLabelMarkdown(body).trim();
  const knownKeys = 'BOOK|UNIT|CHAPTER|TOPIC|SUBTOPIC|TAGS?|Q(?:UESTION)?|A|B|C|D|ANS(?:WER)?|CORRECT(?:\\s+ANSWER)?|EXP(?:LANATION)?|REASON';

  const getField = (keyPattern) => {
    const regex = new RegExp(`^(?:${keyPattern})\\s*:\\s*([\\s\\S]*?)(?=\\n(?:${knownKeys})\\s*:|$)`, 'im');
    const m = cleanBody.match(regex);
    return m ? m[1].replace(/\s+/g, ' ').trim() : '';
  };

  const rawAns = getField('ANS|ANSWER|CORRECT(?:\\s+ANSWER)?');
  const ansMatch = rawAns.toUpperCase().match(/\b([ABCD])\b/);

  const item = {
    book: getField('BOOK') || defaults.book || '',
    unit: getField('UNIT') || defaults.unit || '',
    chapter: getField('CHAPTER') || defaults.chapter || '',
    unit_topic: getField('TOPIC|SUBTOPIC') || defaults.unit_topic || '',
    tags: normalizeTags(getField('TAGS?'), defaults.tags || ['General']),
    question_text: getField('Q|QUESTION'),
    option_a: getField('A'),
    option_b: getField('B'),
    option_c: getField('C'),
    option_d: getField('D'),
    correct_option: ansMatch ? ansMatch[1] : '',
    explanation: getField('EXP|EXPLANATION|REASON'),
  };
  item.warnings = validateMcqItem(item);
  return item;
}

function parseStrictBlocks(rawText, defaults = {}) {
  const blockRegex = /===MCQ_START===([\s\S]*?)===MCQ_END===/gi;
  const matches = [...rawText.matchAll(blockRegex)];
  if (matches.length === 0) return [];
  return matches.map((match) => extractKeyValueBlock(match[1], defaults));
}

function parseUnwrappedKeyValueBlocks(rawText, defaults = {}) {
  const cleaned = stripLabelMarkdown(rawText).trim();
  if (!cleaned) return [];
  // Split whenever a new Q: / QUESTION: block starts (or BOOK:/UNIT:/CHAPTER: header precedes Q:)
  const chunks = cleaned
    .split(/\n(?=(?:(?:BOOK|UNIT|CHAPTER|TOPIC|TAGS?)\s*:.*\n)*?(?:Q|QUESTION)\s*:)/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const results = [];
  for (const chunk of chunks) {
    if (!/(?:^|\n)(?:Q|QUESTION)\s*:/i.test(chunk)) continue;
    if (!/(?:^|\n)A\s*:/i.test(chunk) || !/(?:^|\n)B\s*:/i.test(chunk)) continue;
    const item = extractKeyValueBlock(chunk, defaults);
    if (item.question_text && item.option_a && item.option_b) {
      results.push(item);
    }
  }
  return results;
}

function parseFallbackNumbered(rawText, defaults = {}) {
  const cleaned = stripLabelMarkdown(rawText).trim();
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
      book: defaults.book || '',
      unit: defaults.unit || '',
      chapter: defaults.chapter || '',
      unit_topic: defaults.unit_topic || '',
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

  const kvItems = parseUnwrappedKeyValueBlocks(rawText, defaults);
  if (kvItems.length > 0) {
    return { parser_used: 'key_value_regex', items: flagInternalDuplicates(kvItems) };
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
