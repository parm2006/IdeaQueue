// Some platforms label inertial wheel events. Others only report a stream of deltas.
type WheelInput = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'ctrlKey' | 'timeStamp' | 'preventDefault'> & {
  momentum?: boolean;
};

export function createNotebookWheel() {
  let direction = 0;
  let lastTime = -Infinity;
  let peak = 0;
  let previous = 0;
  let beforePrevious = 0;
  let fading = false;
  let turned = false;

  return function handle(event: WheelInput, canScrollNote: (step: number) => boolean, turn: (step: number) => void) {
    if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const step = Math.sign(event.deltaY);

    if (event.momentum) {
      // Allow native inertia within a long note, never onto the next card.
      if (turned || !canScrollNote(step)) event.preventDefault();
      direction = 0; // The very next physical input is a new gesture.
      return;
    }

    const gap = event.timeStamp - lastTime;
    const size = Math.abs(event.deltaY);
    // During a fading swipe, require two rising samples to reject isolated spikes.
    const accelerating = fading && previous >= beforePrevious * 1.2 &&
      size >= previous && size >= Math.max(beforePrevious * 1.6, beforePrevious + 3);
    // A brief pause followed by a strong restart also covers discrete wheel ticks.
    const restart = gap >= 60 && size >= Math.max(previous, 4);
    const first = step !== direction || gap >= 180 || restart || accelerating;

    lastTime = event.timeStamp;
    direction = step;
    fading = !first && (fading || (size <= peak / 2 && size <= previous));
    peak = first ? size : Math.max(peak, size);
    beforePrevious = first ? size : previous;
    previous = size;

    // A gesture that began inside a scrollable note stays there even at its edge.
    if (first) turned = false;
    if (!turned && canScrollNote(step)) return;
    event.preventDefault();
    if (!first) return;
    turned = true;
    turn(step);
  };
}
