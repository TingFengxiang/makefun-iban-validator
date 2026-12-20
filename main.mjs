// Bulk IBAN checksum validation.
//
// Contract: every "<id>.in" file under /input holds one IBAN per line.
// For each, write "<id>.out" under /output with one line per input line:
//   "<CC> VALID" or "<CC> INVALID"
// where <CC> is the two-letter country prefix (or "XX" when the line does
// not start with two letters). Spaces inside an IBAN are ignored and the
// comparison is case-insensitive.
//
// Validity follows the standard IBAN rules used by the bounty: total
// length 15..34, shape CC + two check digits + alphanumeric BBAN, and the
// ISO 13616 mod-97 checksum of the rearranged number equal to 1.
//
// The hot path avoids regular expressions and string rebuilding: shape is
// checked by character codes, and the checksum walks the string in
// rearranged order (body first, then the leading four characters) while
// folding each letter's two decimal digits into a running remainder.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_ROOT = '/input';
const OUTPUT_ROOT = '/output';
const MIN_LENGTH = 15;
const MAX_LENGTH = 34;
const MODULUS = 97;

const CODE_A = 65; // 'A'
const CODE_Z = 90; // 'Z'
const CODE_0 = 48; // '0'
const CODE_9 = 57; // '9'

function isUpperLetter(code) {
  return code >= CODE_A && code <= CODE_Z;
}

function isDigit(code) {
  return code >= CODE_0 && code <= CODE_9;
}

// Shape check equivalent to /^[A-Z]{2}\d{2}[A-Z0-9]+$/ plus length bounds,
// done with plain character-code comparisons.
function hasIbanShape(text) {
  const size = text.length;
  if (size < MIN_LENGTH || size > MAX_LENGTH) return false;
  if (!isUpperLetter(text.charCodeAt(0))) return false;
  if (!isUpperLetter(text.charCodeAt(1))) return false;
  if (!isDigit(text.charCodeAt(2))) return false;
  if (!isDigit(text.charCodeAt(3))) return false;
  for (let index = 4; index < size; index += 1) {
    const code = text.charCodeAt(index);
    if (!isDigit(code) && !isUpperLetter(code)) return false;
  }
  return true;
}

// Fold one character into the mod-97 remainder. Digits contribute a single
// decimal digit; letters contribute their value (A=10 .. Z=35) as two
// decimal digits, most significant first.
function foldCharacter(remainder, code) {
  if (code >= CODE_A) {
    // letterValue is in 10..35, so truncating division gives its tens digit.
    const letterValue = code - 55;
    const afterTens = (remainder * 10 + ((letterValue / 10) | 0)) % MODULUS;
    return (afterTens * 10 + (letterValue % 10)) % MODULUS;
  }
  return (remainder * 10 + (code - CODE_0)) % MODULUS;
}

// ISO 13616 checksum: move the first four characters to the end, expand
// letters to numbers, and require the whole value mod 97 to be 1. The
// two passes below visit characters in exactly that rearranged order
// without allocating a rearranged copy.
function checksumPasses(text) {
  let remainder = 0;
  for (let index = 4; index < text.length; index += 1) {
    remainder = foldCharacter(remainder, text.charCodeAt(index));
  }
  for (let index = 0; index < 4; index += 1) {
    remainder = foldCharacter(remainder, text.charCodeAt(index));
  }
  return remainder === 1;
}

function countryLabel(normalized) {
  const startsWithLetters =
    normalized.length >= 2 &&
    isUpperLetter(normalized.charCodeAt(0)) &&
    isUpperLetter(normalized.charCodeAt(1));
  return startsWithLetters ? normalized.slice(0, 2) : 'XX';
}

function classifyLine(rawLine) {
  const normalized = rawLine.replaceAll(' ', '').toUpperCase();
  const label = countryLabel(normalized);
  const ok = hasIbanShape(normalized) && checksumPasses(normalized);
  return `${label} ${ok ? 'VALID' : 'INVALID'}`;
}

function readInputLines(filePath) {
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
  // A trailing newline produces one empty final element; drop it so it is
  // not mistaken for an extra (invalid) IBAN line.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function processEntry(entryName) {
  const stem = entryName.slice(0, -'.in'.length);
  const verdicts = readInputLines(join(INPUT_ROOT, entryName)).map(classifyLine);
  const body = verdicts.length > 0 ? `${verdicts.join('\n')}\n` : '';
  writeFileSync(join(OUTPUT_ROOT, `${stem}.out`), body);
}

mkdirSync(OUTPUT_ROOT, { recursive: true });
for (const entryName of readdirSync(INPUT_ROOT)) {
  if (entryName.endsWith('.in')) processEntry(entryName);
}
