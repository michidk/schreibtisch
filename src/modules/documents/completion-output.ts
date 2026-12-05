// Ignore commentary outside the envelope, including incomplete closing tags.
export function completionText(output: string) {
  const opening = '<completion>';
  const start = output.indexOf(opening);
  if (start < 0) return '';
  const content = output.slice(start + opening.length);
  const closing = content.indexOf('<');
  return closing < 0 ? content : content.slice(0, closing);
}
