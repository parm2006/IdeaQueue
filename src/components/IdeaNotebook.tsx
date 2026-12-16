import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronsUp } from 'lucide-react';
import type { BucketColor } from '../lib/queue';
import { createNotebookWheel } from './notebookWheel';
import './IdeaNotebook.css';

export function IdeaNotebook({ index, count, nextColors, disabled, onPageChange, children }: {
  index: number; count: number; nextColors: BucketColor[]; disabled: boolean; onPageChange: (index: number) => void; children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState<{ content: ReactNode; direction: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const currentPage = useRef(index);
  const touchStartPoint = useRef<{ x: number; y: number; scrolling: boolean } | null>(null);
  const [wheelGesture] = useState(createNotebookWheel);

  function turn(step: number | 'home') {
    if (disabled || count < 2) return;
    // Two separate inputs can arrive before React paints the new card.
    const page = step === 'home' ? 0 : (currentPage.current + step + count) % count;
    if (page === currentPage.current) return;
    currentPage.current = page;
    setLeaving({ content: children, direction: step !== 'home' && step > 0 ? 'forward' : 'back' });
    onPageChange(page);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLeaving(null), 180);
  }

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    wheelGesture.reset();
  }, [wheelGesture]);
  useLayoutEffect(() => {
    currentPage.current = index;
    const node = viewport.current;
    if (!node) return;
    const canTurn = () => !disabled && count > 1;
    const canScrollNote = (step: number) => {
      const note = node.querySelector<HTMLElement>('.notebook-current .focus-note');
      return !!note && (step > 0 ? note.scrollTop + note.clientHeight < note.scrollHeight - 2 : note.scrollTop > 2);
    };
    const wheel = (event: WheelEvent) => {
      if (canTurn()) wheelGesture.handle(event, canScrollNote, turn);
    };
    const touchStart = (event: TouchEvent) => {
      touchStartPoint.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, scrolling: false } : null;
    };
    const touchMove = (event: TouchEvent) => {
      const touch = touchStartPoint.current;
      if (!touch || event.touches.length !== 1) { touchStartPoint.current = null; return; }
      const dy = touch.y - event.touches[0].clientY;
      if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(touch.x - event.touches[0].clientX)) return;
      if (canScrollNote(Math.sign(dy))) touch.scrolling = true;
      if (!touch.scrolling && canTurn() && event.cancelable) event.preventDefault();
    };
    const touchEnd = (event: TouchEvent) => {
      const touch = touchStartPoint.current;
      touchStartPoint.current = null;
      if (touch && !touch.scrolling && event.changedTouches.length) {
        const dy = touch.y - event.changedTouches[0].clientY;
        const dx = touch.x - event.changedTouches[0].clientX;
        if (canTurn() && Math.abs(dy) >= 16 && Math.abs(dy) > Math.abs(dx) * 1.3) {
          if (event.cancelable) event.preventDefault();
          turn(Math.sign(dy));
        }
      }
    };
    const touchCancel = () => { touchStartPoint.current = null; };
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]')) return;
      if ((event.target as HTMLElement).closest('input, textarea, select, [role="menu"], [contenteditable]:not([contenteditable="false"])')) return;
      const next = event.key === 'ArrowDown' || event.key === 'PageDown' ? 1
        : event.key === 'ArrowUp' || event.key === 'PageUp' ? -1 : event.key === 'Home' ? 'home'
        : event.target === node && (event.key === 'Enter' || event.key === ' ') ? 1 : null;
      if (next !== null && canTurn()) { event.preventDefault(); turn(next); }
    };
    window.addEventListener('keydown', keyDown);
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('touchstart', touchStart, { passive: true });
    node.addEventListener('touchmove', touchMove, { passive: false });
    node.addEventListener('touchend', touchEnd, { passive: false });
    node.addEventListener('touchcancel', touchCancel);
    return () => {
      window.removeEventListener('keydown', keyDown);
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('touchstart', touchStart);
      node.removeEventListener('touchmove', touchMove);
      node.removeEventListener('touchend', touchEnd);
      node.removeEventListener('touchcancel', touchCancel);
    };
  });

  return <div className="idea-notebook">
    <div className="notebook-binding" aria-hidden="true">{Array.from({ length: 11 }, (_, i) => <svg key={i} viewBox="0 0 28 54">
      <defs><linearGradient id={`wire-${i}`} x1="0" x2="1" y1="0" y2="0"><stop stopColor="#514b35"/><stop offset=".3" stopColor="#efead4"/><stop offset=".55" stopColor="#b9ac79"/><stop offset=".8" stopColor="#fcf8e8"/><stop offset="1" stopColor="#746b49"/></linearGradient></defs>
      <rect x="4" y="37" width="20" height="10" rx="3" fill="#5e563d" opacity=".6"/>
      <path d="M8 43C2 42 3 7 7 4C14-2 16 13 15 25L14 42M17 43C11 42 12 7 16 4C23-2 25 13 24 25L23 42" fill="none" stroke="#655d41" strokeWidth="4.2" strokeLinecap="round"/>
      <path d="M8 43C2 42 3 7 7 4C14-2 16 13 15 25L14 42M17 43C11 42 12 7 16 4C23-2 25 13 24 25L23 42" fill="none" stroke={`url(#wire-${i})`} strokeWidth="2.7" strokeLinecap="round"/>
    </svg>)}</div>
    <div className="notebook-viewport" ref={viewport} tabIndex={0} role="group" aria-label="Idea notebook" onClick={event => {
      if ((event.target as HTMLElement).closest('button, a, input, textarea, select') || window.getSelection()?.toString()) return;
      turn(1);
    }}>
      <div className="notebook-preview-pages" aria-hidden="true">{nextColors.map((color, i) => <div key={i} className={`notebook-preview note-${color}`}/>)}</div>
      <div className="notebook-sheet notebook-current" key={index}>{children}</div>
      {leaving && <div key={`leaving-${index}`} className={`notebook-sheet notebook-leaving notebook-${leaving.direction}`} aria-hidden="true" inert>{leaving.content}</div>}
    </div>
    <div className="notebook-return">{index > 0 && <button disabled={disabled} onClick={() => turn('home')}><ChevronsUp size={14}/> Back to top</button>}</div>
  </div>;
}
