const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s]+/giu;

/**
 * Normalize presentation-only whitespace without changing a URL token.
 *
 * The source corpus contains both intentional blank lines and hard-wrapped
 * prose. Blank lines become paragraph separators; single line endings become
 * ordinary spaces. The returned string uses two LF characters between
 * paragraphs so the rendering component can emit semantic paragraph elements.
 *
 * @param {string} source
 * @returns {string}
 */
export function normalizeTranscriptText(source) {
  const normalizedLineEndings = source.replace(/\r\n?/g, "\n").trim();
  if (normalizedLineEndings.length === 0) return "";

  return normalizedLineEndings
    .split(/\n(?:[ \t]*\n)+/)
    .map(normalizeParagraph)
    .filter((paragraph) => paragraph.length > 0)
    .join("\n\n");
}

/**
 * @param {string} paragraph
 * @returns {string}
 */
function normalizeParagraph(paragraph) {
  let result = "";
  let cursor = 0;

  for (const match of paragraph.matchAll(URL_PATTERN)) {
    const index = match.index ?? cursor;
    result += normalizeProseWhitespace(paragraph.slice(cursor, index));
    result += match[0];
    cursor = index + match[0].length;
  }

  result += normalizeProseWhitespace(paragraph.slice(cursor));
  return result.trim();
}

/**
 * @param {string} value
 * @returns {string}
 */
function normalizeProseWhitespace(value) {
  return value
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, " ")
    .replace(/ {2,}/g, " ")
    .replace(/ +([,.;:!?])/g, "$1");
}
