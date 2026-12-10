const assert = require('assert');
const { parseMcqText } = require('../utils/regexParser');

// 1. Test strict delimiter format
const strictSample = `
===MCQ_START===
CHAPTER: Chapter 1: World Geography
UNIT: Rivers
TAGS: Past Paper, Book Question
Q: Which river has the largest water discharge in the world?
A: Nile
B: Amazon
C: Danube
D: Indus
ANS: B
EXP: The Amazon carries roughly 20% of all river freshwater entering the oceans.
===MCQ_END===

===MCQ_START===
CHAPTER: Chapter 1: World Geography
UNIT: Rivers
TAGS: General
Q: Which river has the largest water discharge in the world?
A: Nile
B: Amazon
C: Danube
D: Indus
ANS: B
EXP: Duplicate test.
===MCQ_END===
`;

const strictRes = parseMcqText(strictSample);
assert.strictEqual(strictRes.parser_used, 'strict_regex');
assert.strictEqual(strictRes.items.length, 2);
assert.strictEqual(strictRes.items[0].correct_option, 'B');
assert.deepStrictEqual(strictRes.items[0].tags, ['Past Paper', 'Book Question']);
assert.strictEqual(strictRes.items[0].warnings.length, 0);
assert.ok(
  strictRes.items[1].warnings.some((w) => w.includes('Duplicate')),
  'Should flag duplicate question in batch'
);

// 2. Test fallback numbered format (common in text PDFs)
const fallbackSample = `
1. What is the SI unit of force?
A) Joule
B) Watt
C) Newton
D) Pascal
Answer: C
Explanation: Force is measured in Newtons (kg*m/s^2).

2. Which protocol translates domain names to IP addresses?
A) HTTP
B) DNS
C) FTP
D) SSH
Ans: B
`;

const fallbackRes = parseMcqText(fallbackSample, { chapter: 'Chapter 2: Physics', tags: ['Past Paper'] });
assert.strictEqual(fallbackRes.parser_used, 'fallback_numbered_regex');
assert.strictEqual(fallbackRes.items.length, 2);
assert.strictEqual(fallbackRes.items[0].correct_option, 'C');
assert.strictEqual(fallbackRes.items[0].chapter, 'Chapter 2: Physics');
assert.strictEqual(fallbackRes.items[1].correct_option, 'B');
assert.ok(
  fallbackRes.items[1].warnings.some((w) => w.includes('No explanation')),
  'Should warn when explanation is missing'
);

console.log('ALL REGEX PARSER TESTS PASSED!');
