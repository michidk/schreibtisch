export type TypingSample = { time: number; characters: number };
const speedWindow = 15_000;

// Recent keystrokes carry more weight. A steady rate retains its conventional
// five-characters-per-word WPM, while a pause starts reducing it immediately.
export function currentWpm(samples: TypingSample[], now: number) {
  const weightedCharacters = samples.reduce((total, sample) => {
    const age = now - sample.time;
    return age >= 0 && age < speedWindow
      ? total + sample.characters * (1 - age / speedWindow)
      : total;
  }, 0);
  return Math.round((weightedCharacters / 5) * (60_000 / (speedWindow / 2)));
}

export function typingHistogram(samples: TypingSample[], now: number) {
  const bins = Array.from({ length: 30 }, () => 0);
  const end = (Math.floor(now / 2000) + 1) * 2000;
  const start = end - 60_000;
  for (const sample of samples) {
    if (sample.time < start || sample.time > now) continue;
    const index = Math.floor((sample.time - start) / 2000);
    bins[index] = (bins[index] ?? 0) + sample.characters;
  }
  return bins;
}
