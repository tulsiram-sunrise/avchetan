import { describe, expect, it } from 'vitest';
import { answerParts } from './answer-parts';

describe('answerParts', () => {
  it('splits an answer at its two labels', () => {
    expect(
      answerParts(
        'You wrote:\nYour knee hurt after a 7k run [1].\nIt looks like:\nLong runs strain it.',
      ),
    ).toEqual([
      { kind: 'you_wrote', text: 'Your knee hurt after a 7k run [1].' },
      { kind: 'looks_like', text: 'Long runs strain it.' },
    ]);
  });

  it('finds labels in any case, with the text on the same line', () => {
    expect(answerParts('YOU WROTE: You ran 5k [2].\nit looks like: a habit.')).toEqual([
      { kind: 'you_wrote', text: 'You ran 5k [2].' },
      { kind: 'looks_like', text: 'a habit.' },
    ]);
  });

  it('shows an answer without labels as it came', () => {
    expect(answerParts('You did 3 workouts this week [1] [2] [3].')).toEqual([
      { kind: null, text: 'You did 3 workouts this week [1] [2] [3].' },
    ]);
  });

  it('leaves out an empty "It looks like", or one that says there is none', () => {
    expect(answerParts('You wrote:\nNothing about swimming.\nIt looks like:\n')).toEqual([
      { kind: 'you_wrote', text: 'Nothing about swimming.' },
    ]);
    expect(answerParts('You wrote: You ran [1].\nIt looks like: None.')).toEqual([
      { kind: 'you_wrote', text: 'You ran [1].' },
    ]);
  });

  it('ignores a label inside a sentence, or one without its colon', () => {
    expect(
      answerParts('You wrote:\nYou said it looks like: rain [1].\nIt looks like you rested.'),
    ).toEqual([
      { kind: 'you_wrote', text: 'You said it looks like: rain [1].\nIt looks like you rested.' },
    ]);
  });

  it('keeps text the model wrote before the first label, unlabelled', () => {
    expect(answerParts('Here it is.\nYou wrote: You ran [1].')).toEqual([
      { kind: null, text: 'Here it is.' },
      { kind: 'you_wrote', text: 'You ran [1].' },
    ]);
  });

  it('accepts a label written as a list item', () => {
    expect(answerParts('- You wrote: You ran [1].\n- It looks like: weekly.')).toEqual([
      { kind: 'you_wrote', text: 'You ran [1].' },
      { kind: 'looks_like', text: 'weekly.' },
    ]);
  });

  it('works on an answer still arriving', () => {
    expect(answerParts('You wrote:\nYou ran')).toEqual([{ kind: 'you_wrote', text: 'You ran' }]);
    expect(answerParts('You wrote:\n')).toEqual([]);
    expect(answerParts('')).toEqual([]);
  });
});
