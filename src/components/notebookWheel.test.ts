import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNotebookWheel } from './notebookWheel';

afterEach(() => { vi.unstubAllGlobals(); });

function notebook() {
  let callback: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    callback = fn;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => { callback = undefined; });
  const frame = () => {
    const next = callback;
    callback = undefined;
    next?.(0);
  };
  const gesture = createNotebookWheel();
  const turn = vi.fn();
  const wheel = (deltaY: number, canScroll = false, deltaX = 0, ctrlKey = false) => {
    const preventDefault = vi.fn();
    gesture.handle({ deltaY, deltaX, ctrlKey, preventDefault }, () => canScroll, turn);
    return preventDefault;
  };
  return { frame, wheel, turn };
}

describe('notebook wheel gestures', () => {
  it('turns immediately and only once while every frame has input', () => {
    const { frame, wheel, turn } = notebook();
    wheel(0.1);
    expect(turn.mock.calls).toEqual([[1]]);
    for (let i = 0; i < 120; i++) {
      frame();
      wheel(1000);
      wheel(1);
    }
    expect(wheel(0.1, true)).toHaveBeenCalledOnce();
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('accepts a new gesture after exactly one frame with no input', () => {
    const { frame, wheel, turn } = notebook();
    wheel(1);
    frame(); // frame containing the first scroll
    frame(); // one empty frame
    wheel(1);
    expect(turn.mock.calls).toEqual([[1], [1]]);
  });

  it('resets immediately on a zero reading, even within a frame', () => {
    const { wheel, turn } = notebook();
    wheel(20);
    wheel(0);
    wheel(-0.1);
    expect(turn.mock.calls).toEqual([[1], [-1]]);
  });

  it('requires another gesture after scrolling to the edge of a long note', () => {
    const { frame, wheel, turn } = notebook();
    expect(wheel(90, true)).not.toHaveBeenCalled();
    frame();
    expect(wheel(70)).toHaveBeenCalledOnce();
    expect(turn).not.toHaveBeenCalled();
    frame();
    frame();
    wheel(1);
    expect(turn.mock.calls).toEqual([[1]]);
  });

  it('leaves pinch zoom and horizontal scrolling alone', () => {
    const { wheel, turn } = notebook();
    expect(wheel(10, false, 0, true)).not.toHaveBeenCalled();
    expect(wheel(1, false, 4)).not.toHaveBeenCalled();
    expect(turn).not.toHaveBeenCalled();
    wheel(-1);
    expect(turn.mock.calls).toEqual([[-1]]);
  });
});
