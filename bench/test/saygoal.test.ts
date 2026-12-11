import { describe, expect, it } from 'vitest';
import { keyboardWithCompletionCost } from '@halfnod/engine';
import { STOPWORDS, VOICE_GOAL, buildVocab, sayGoal, shortGoal, typedGoalParts, voiceGoalParts, words } from '../src/saygoal';
import { total } from '../src/methods';

describe('short goal', () => {
  it('uses the 179 NLTK stopwords', () => {
    expect(STOPWORDS.size).toBe(179);
    for (const w of ['the', 'from', 'to', 'not', "don't", 's', 'wouldn']) expect(STOPWORDS.has(w)).toBe(true);
  });

  it('keeps numbers, times, zip codes and price ranges whole', () => {
    expect(shortGoal('Find a store near 08817 that opens at 2:30, with prices of $25-60.')).toBe('find store near 08817 opens 2:30 prices $25-60');
    expect(shortGoal('Book a table for 2 on 4/15/2023 (7:00pm).')).toBe('book table 2 4/15/2023 7:00pm');
  });

  it('lowercases, drops other punctuation and stopwords, and keeps word order', () => {
    expect(shortGoal('Find Italian restaurants in New York City near Central Park.')).toBe('find italian restaurants new york city near central park');
    expect(shortGoal("Show me New York's top-rated cafés, don't sort them")).toBe('show new york top rated cafes sort');
  });

  it('splits words the same way for the vocabulary, stopwords kept', () => {
    expect(words('Search for "red dress" under $25-60!')).toEqual(['search', 'for', 'red', 'dress', 'under', '$25-60']);
  });
});

describe('vocabulary', () => {
  it('orders words by frequency, ties by first appearance', () => {
    expect(buildVocab(['find a car', 'find a hotel', 'rent a car'])).toEqual(['a', 'find', 'car', 'hotel', 'rent']);
  });
});

describe('goal entry cost', () => {
  const vocab = buildVocab(['find cheap flights', 'find hotels in paris']);

  it('types the short goal on the predictive keyboard, once', () => {
    const g = sayGoal('Find cheap flights to Paris', vocab);
    expect(g.text).toBe('find cheap flights paris');
    expect(g.words).toBe(4);
    expect(g.typed).toEqual(keyboardWithCompletionCost('find cheap flights paris', vocab, 3));
    expect(g.typed.steps).toBeLessThan(g.typedPlain.steps);
    expect(total(typedGoalParts(g))).toEqual(g.typed);
  });

  it('dictates it with two presses', () => {
    const g = sayGoal('Find cheap flights to Paris', vocab);
    expect(g.voice).toEqual(VOICE_GOAL);
    expect(total(voiceGoalParts(g))).toEqual({ steps: 2, presses: 2 });
  });
});
