const GESTURE_GAP_MS = 400;
type WheelInput = Pick<WheelEvent, 'timeStamp' | 'deltaX' | 'deltaY' | 'ctrlKey' | 'preventDefault'>;

export function createNotebookWheel() {
  let lastEvent = -Infinity;
  let turned = false;

  return (event: WheelInput, canScrollNote: (step: number) => boolean, turn: (step: number) => void) => {
    if (event.ctrlKey) return;
    // Every event, including sideways drift and inertia, extends the same gesture.
    const first = event.timeStamp - lastEvent > GESTURE_GAP_MS;
    const vertical = event.deltaY !== 0 && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
    if (!vertical && first) return;
    lastEvent = event.timeStamp;
    if (!vertical) return;
    if (first) turned = false;

    const step = Math.sign(event.deltaY);
    if (!turned && canScrollNote(step)) return;
    event.preventDefault();
    // Only the first event can turn a page, even if the note reaches its edge.
    if (!first) return;
    turned = true;
    turn(step);
  };
}
