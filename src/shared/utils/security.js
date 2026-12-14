export function csvCell(value) {
  let text = String(value ?? '');
  // eslint-disable-next-line no-control-regex -- Spreadsheet formulas can have control-character prefixes.
  if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function safeAttachmentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
