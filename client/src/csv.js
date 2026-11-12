function csvField(value) {
  let text = String(value ?? '');
  // Keep spreadsheet applications from evaluating free-text cells as formulas.
  if (/^\s*[=+@-]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function csvBlob(rows) {
  return new Blob(['\uFEFF', rows.map(row => row.map(csvField).join(',')).join('\r\n')],
    { type: 'text/csv;charset=utf-8' });
}
