// Agora's speech transcript can omit the newline between numbered Markdown steps.
export function getSupportMessageParts(text: string, acceptsOffset?: (offset: number) => boolean) {
  const normalized = text.replace(/&#x20;|&#32;/gi, ' ');
  const candidates = [...normalized.matchAll(/(?:^|(?<=[\s.:;!?\x60])|(?=\d{1,2}[.)]\s*\*\*))(\d{1,2})[.)]\s*(?=\*\*|[A-Z])/gmu)];
  const eligible = acceptsOffset ? candidates.filter(match => acceptsOffset(match.index)) : candidates;
  const start = eligible.findIndex((match, index) => Number(match[1]) === 1 && Number(eligible[index + 1]?.[1]) === 2);
  if (start < 0) return { introduction: normalized, steps: [] };
  const sequence = [eligible[start]];
  for (const match of eligible.slice(start + 1)) {
    if (Number(match[1]) === sequence.length + 1) sequence.push(match);
  }
  return {
    introduction: normalized.slice(0, sequence[0].index).trim(),
    steps: sequence.map((match, index) => normalized
      .slice(match.index + match[0].length, sequence[index + 1]?.index)
      .trim()),
  };
}

// Keep dotted identifiers and literal URLs intact while repairing compact speech.
export function normalizeProseSpacing(text: string) {
  return text.replace(/https?:\/\/[^\s<>{}]+|[!?,](?=[A-Za-z])|\.(?=[A-Z][a-z])/g, part =>
    part.length === 1 ? part + ' ' : part);
}
