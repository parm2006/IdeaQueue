import { describe, expect, it, vi } from 'vitest';
import { createNotebookWheel } from './notebookWheel';

function notebook() {
  const handle = createNotebookWheel();
  const turn = vi.fn();
  let timeStamp = 0;
  function wheel(deltaY: number, options: {
    gap?: number; canScroll?: boolean; momentum?: boolean; deltaX?: number; ctrlKey?: boolean;
  } = {}) {
    const { gap = 8, canScroll = false, momentum, deltaX = 0, ctrlKey = false } = options;
    timeStamp += gap;
    const preventDefault = vi.fn();
    handle({ timeStamp, deltaY, deltaX, ctrlKey, momentum, preventDefault }, () => canScroll, turn);
    return preventDefault;
  }
  return { wheel, turn };
}

describe('notebook wheel gestures', () => {
  it('ignores flagged momentum and immediately accepts even a tiny new swipe', () => {
    const { wheel, turn } = notebook();
    wheel(1);
    expect(wheel(90, { momentum: true, canScroll: true })).toHaveBeenCalledOnce();
    wheel(25, { momentum: true, gap: 300 });
    expect(turn.mock.calls).toEqual([[1]]);
    wheel(0.1, { momentum: false, gap: 1 });
    expect(turn.mock.calls).toEqual([[1], [1]]);
  });

  it('keeps dropped frames, zeros and a stray spike in the same unmarked flick', () => {
    const { wheel, turn } = notebook();
    for (const delta of [0.1, 5, 22, 100, 82, 50, 30, 0, 25, 26, 70, 17, 10, 6, 3, 2, 1]) {
      wheel(delta, { gap: 34 });
    }
    wheel(1, { gap: 95 });
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('detects a fresh same-direction swipe during the decaying tail', () => {
    const { wheel, turn } = notebook();
    for (const delta of [4, 28, 90, 63, 29, 15, 6, 2, 5, 13]) wheel(delta);
    expect(turn.mock.calls).toEqual([[1], [1]]);
    for (const delta of [50, 100, 15, 5, 2]) wheel(delta);
    expect(turn.mock.calls).toEqual([[1], [1]]);
  });

  it('allows an immediate reversal, repeated wheel ticks and a tiny scroll after rest', () => {
    const { wheel, turn } = notebook();
    wheel(100);
    wheel(-1);
    expect(turn.mock.calls).toEqual([[1], [-1]]);
    wheel(-100);
    wheel(-100, { gap: 70 });
    wheel(-0.1, { gap: 220 });
    expect(turn.mock.calls).toEqual([[1], [-1], [-1], [-1]]);
  });

  it('keeps long-note scrolling and its momentum on the original card', () => {
    const { wheel, turn } = notebook();
    expect(wheel(90, { canScroll: true })).not.toHaveBeenCalled();
    expect(wheel(70, { canScroll: true, momentum: true })).not.toHaveBeenCalled();
    expect(wheel(50, { momentum: true })).toHaveBeenCalledOnce();
    expect(turn).not.toHaveBeenCalled();
    wheel(5);
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('keeps unmarked momentum on a long note after reaching its edge', () => {
    const { wheel, turn } = notebook();
    expect(wheel(80, { canScroll: true })).not.toHaveBeenCalled();
    for (const delta of [40, 25, 10, 3]) expect(wheel(delta, { gap: 40 })).toHaveBeenCalledOnce();
    expect(turn).not.toHaveBeenCalled();
    wheel(9);
    wheel(20);
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('leaves pinch zoom and horizontal scrolling alone', () => {
    const { wheel, turn } = notebook();
    expect(wheel(10, { ctrlKey: true })).not.toHaveBeenCalled();
    expect(wheel(1, { deltaX: 4 })).not.toHaveBeenCalled();
    expect(turn).not.toHaveBeenCalled();
    wheel(-1);
    expect(turn.mock.calls).toEqual([[-1]]);
  });
});
