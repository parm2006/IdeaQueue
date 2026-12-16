import { describe, expect, it, vi } from 'vitest';
import { createNotebookWheel } from './notebookWheel';

function notebook() {
  const handle = createNotebookWheel();
  const turn = vi.fn();
  const wheel = (timeStamp: number, deltaY: number, canScroll = false, deltaX = 0) => {
    const preventDefault = vi.fn();
    handle({ timeStamp, deltaY, deltaX, ctrlKey: false, preventDefault }, () => canScroll, turn);
    return preventDefault;
  };
  return { wheel, turn };
}

describe('notebook wheel gestures', () => {
  it('turns once through a long flick, momentum and a delayed pixel tail', () => {
    const { wheel, turn } = notebook();
    wheel(0, 8);
    wheel(16, 20);
    wheel(32, 180);
    wheel(180, 95);
    expect(wheel(420, 40, true)).toHaveBeenCalledOnce();
    wheel(560, 12);
    wheel(920, 2);
    expect(turn.mock.calls).toEqual([[1]]);

    wheel(1400, -110);
    wheel(1420, -85);
    expect(turn.mock.calls).toEqual([[1], [-1]]);
  });

  it('requires another gesture after scrolling to the edge of a long note', () => {
    const { wheel, turn } = notebook();
    expect(wheel(0, 90, true)).not.toHaveBeenCalled();
    expect(wheel(40, 70)).toHaveBeenCalledOnce();
    expect(turn).not.toHaveBeenCalled();
    wheel(500, 70);
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('turns immediately for even the smallest scroll and ignores continuous input of any size', () => {
    const { wheel, turn } = notebook();
    wheel(0, -0.1);
    expect(turn.mock.calls).toEqual([[-1]]);
    for (let t = 100; t <= 5000; t += 100) wheel(t, 1000);
    wheel(5500, 0.1);
    expect(turn.mock.calls).toEqual([[-1], [1]]);
  });

  it('keeps sideways trackpad drift in the same gesture', () => {
    const { wheel, turn } = notebook();
    wheel(0, 100);
    wheel(300, 1, false, 4);
    wheel(600, 60);
    expect(turn.mock.calls).toEqual([[1]]);
  });
});
