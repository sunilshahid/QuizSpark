const { GoogleGenAI } = require('@google/genai');
const { normalizeTags, validateMcqItem } = require('./regexParser');

/**
 * Optional Gemini Extractor for scanned PDFs and Images.
 * Only called when an admin explicitly clicks "Analyze with AI".
 */
async function extractMcqsWithAI(files, defaults = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const err = new Error(
      'GEMINI_API_KEY is not configured in .env. You can still use Bulk Text (Regex) and text-based PDF parsing with zero AI, or add GEMINI_API_KEY to enable AI scanning of images/scanned PDFs.'
    );
    err.statusCode = 400;
    throw err;
  }

  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

  const parts = files.map((file) => ({
    inlineData: {
      mimeType: file.mimetype,
      data: file.buffer.toString('base64'),
    },
  }));

  parts.push({
    text: `Extract ALL multiple-choice questions (MCQs) visible in the attached document(s) or image(s).
Return ONLY a valid JSON array (no markdown fences, no commentary) where each object has:
{
  "book": "string (infer subject/book or leave empty)",
  "unit": "string (infer unit or leave empty)",
  "unit_topic": "string (infer topic or leave empty)",
  "question_text": "string",
  "option_a": "string",
  "option_b": "string",
  "option_c": "string",
  "option_d": "string",
  "correct_option": "A" | "B" | "C" | "D" | "",
  "explanation": "string (extract if present, or write a concise 1-2 sentence explanation if answer is known)",
  "tags": ["Past Paper" | "General" | "Book Question"]
}
Strip leading labels like "A)" or "1." from option and question strings.`,
  });

  const response = await ai.models.generateContent({
    model: defaults.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen',
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
    },
  });

  const rawText = (response.text || '').trim();
  let parsed;
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch (e) {
    throw new Error('AI returned unreadable output. Please try clearer images or use the Bulk Text Regex uploader.');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('AI did not return a list of MCQs.');
  }

  return parsed.map((row, idx) => {
    const ans = String(row.correct_option || '').trim().toUpperCase();
    const item = {
      temp_id: `ai_${Date.now()}_${idx}`,
      book: String(row.book || '').trim() || defaults.book || '',
      unit: String(row.unit || '').trim() || defaults.unit || '',
      chapter: '',
      unit_topic: String(row.unit_topic || '').trim() || defaults.unit_topic || '',
      question_text: String(row.question_text || '').trim(),
      option_a: String(row.option_a || '').trim(),
      option_b: String(row.option_b || '').trim(),
      option_c: String(row.option_c || '').trim(),
      option_d: String(row.option_d || '').trim(),
      correct_option: ['A', 'B', 'C', 'D'].includes(ans) ? ans : '',
      explanation: String(row.explanation || '').trim(),
      tags: normalizeTags(row.tags, defaults.tags || ['General']),
    };
    item.warnings = validateMcqItem(item);
    return item;
  });
}

module.exports = { extractMcqsWithAI };
