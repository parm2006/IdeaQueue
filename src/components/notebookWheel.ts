type WheelInput = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'ctrlKey' | 'preventDefault'>;

export function createNotebookWheel() {
  let frame: number | undefined;
  let moved = false;
  let turned = false;

  function reset() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    moved = false;
    turned = false;
  }

  function checkFrame() {
    // Wheel events usually stop arriving instead of reporting a final zero.
    if (!moved) return reset();
    moved = false;
    frame = requestAnimationFrame(checkFrame);
  }

  function handle(event: WheelInput, canScrollNote: (step: number) => boolean, turn: (step: number) => void) {
    if (event.ctrlKey) return;
    if (event.deltaY === 0) return reset();
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const first = frame === undefined;
    moved = true;
    if (first) frame = requestAnimationFrame(checkFrame);

    const step = Math.sign(event.deltaY);
    if (!turned && canScrollNote(step)) return;
    event.preventDefault();
    // Only the first event can turn a page, even if the note reaches its edge.
    if (!first) return;
    turned = true;
    turn(step);
  }

  return { handle, reset };
}
