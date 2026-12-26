import React, { useEffect, useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import { CloseIcon } from './Icons';
import { computeSwipeQueueOffset, SWIPE_QUEUE_THRESHOLD } from './SwipeToQueueRow';
import { Track } from '../types';

const AXIS_LOCK_PX = 8;
const HOLD_TO_DRAG_MS = 420;

interface ReorderableQueueListProps {
  trackIds: string[];
  getTrack: (id: string) => Track | undefined;
  onPlayQueued: (trackId: string, queueIndex: number) => void;
  onRemove: (queueIndex: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

export const ReorderableQueueList: React.FC<ReorderableQueueListProps> = ({
  trackIds,
  getTrack,
  onPlayQueued,
  onRemove,
  onReorder,
}) => {
  // Reorder state
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [rowStepPx, setRowStepPx] = useState<number>(58);

  // Swipe-right-to-left remove state
  const [swipeIdx, setSwipeIdx] = useState<number | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState<number>(0);
  const [swipeReturningIdx, setSwipeReturningIdx] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLDivElement | null>(null);
  const activeIdxRef = useRef<number | null>(null);
  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const modeRef = useRef<'idle' | 'scroll' | 'swipe-remove' | 'reorder'>('idle');
  const swipeArmedRef = useRef<boolean>(false);
  const suppressClickRef = useRef<boolean>(false);

  const rowStepRef = useRef<number>(58);
  const draggingIdxRef = useRef<number | null>(null);
  const overIdxRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const swipeResetTimerRef = useRef<number | null>(null);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const clearSwipeResetTimer = () => {
    if (swipeResetTimerRef.current !== null) {
      window.clearTimeout(swipeResetTimerRef.current);
      swipeResetTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
      clearSwipeResetTimer();
    };
  }, []);

  // Prevent mobile scroll container from hijacking vertical touch drag once reorder mode is active
  useEffect(() => {
    if (draggingIdx === null) return;
    const preventTouchScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
    return () => {
      window.removeEventListener('touchmove', preventTouchScroll);
    };
  }, [draggingIdx]);

  const measureRowStep = (): number => {
    const container = containerRef.current;
    if (!container) return 58;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-queue-idx]'));
    if (rows.length >= 2) {
      const diff = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
      if (diff > 20) return diff;
    }
    if (rows.length >= 1) {
      const h = rows[0].getBoundingClientRect().height;
      if (h > 20) return h;
    }
    return 58;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, idx: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    clearHoldTimer();
    clearSwipeResetTimer();
    setSwipeReturningIdx(null);

    pointerIdRef.current = e.pointerId;
    activeElRef.current = e.currentTarget;
    activeIdxRef.current = idx;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    modeRef.current = 'idle';
    swipeArmedRef.current = false;

    if (trackIds.length > 1) {
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        if (pointerIdRef.current === null || modeRef.current !== 'idle') return;

        const step = measureRowStep();
        rowStepRef.current = step;
        setRowStepPx(step);

        modeRef.current = 'reorder';
        draggingIdxRef.current = idx;
        overIdxRef.current = idx;
        setDraggingIdx(idx);
        setOverIdx(idx);
        setDragOffsetY(0);

        if (activeElRef.current && pointerIdRef.current !== null) {
          try {
            activeElRef.current.setPointerCapture(pointerIdRef.current);
          } catch {
            // Ignore unsupported pointer capture
          }
        }

        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(16);
          } catch {
            // Ignore
          }
        }
      }, HOLD_TO_DRAG_MS);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    if (modeRef.current === 'scroll') return;

    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (modeRef.current === 'idle') {
      if (Math.abs(dx) > AXIS_LOCK_PX || Math.abs(dy) > AXIS_LOCK_PX) {
        clearHoldTimer();
        if (dx < -AXIS_LOCK_PX && Math.abs(dx) > Math.abs(dy) * 1.15) {
          modeRef.current = 'swipe-remove';
          setSwipeIdx(activeIdxRef.current);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        } else {
          modeRef.current = 'scroll';
          pointerIdRef.current = null;
          return;
        }
      } else {
        return;
      }
    }

    if (modeRef.current === 'reorder' && draggingIdxRef.current !== null) {
      e.preventDefault();
      const from = draggingIdxRef.current;
      const step = rowStepRef.current;
      const minDy = -from * step - 10;
      const maxDy = (trackIds.length - 1 - from) * step + 10;
      const clampedDy = Math.max(minDy, Math.min(maxDy, dy));
      setDragOffsetY(clampedDy);

      const deltaSlots = Math.round(clampedDy / step);
      const nextOver = Math.max(0, Math.min(trackIds.length - 1, from + deltaSlots));
      if (nextOver !== overIdxRef.current) {
        overIdxRef.current = nextOver;
        setOverIdx(nextOver);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(8);
          } catch {
            // Ignore
          }
        }
      }
      return;
    }

    if (modeRef.current === 'swipe-remove') {
      const pullLeft = computeSwipeQueueOffset(-dx);
      setSwipeOffsetX(-pullLeft);

      const nowArmed = pullLeft >= SWIPE_QUEUE_THRESHOLD;
      if (nowArmed && !swipeArmedRef.current) {
        swipeArmedRef.current = true;
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(14);
          } catch {
            // Ignore
          }
        }
      } else if (!nowArmed && swipeArmedRef.current) {
        swipeArmedRef.current = false;
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    clearHoldTimer();
    if (pointerIdRef.current !== e.pointerId) return;

    const currentMode = modeRef.current;
    const from = draggingIdxRef.current;
    const to = overIdxRef.current;
    const idx = activeIdxRef.current;
    const shouldRemove = !cancelled && currentMode === 'swipe-remove' && swipeArmedRef.current;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    pointerIdRef.current = null;
    activeElRef.current = null;
    activeIdxRef.current = null;
    modeRef.current = 'idle';
    swipeArmedRef.current = false;

    if (currentMode === 'reorder') {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 320);

      draggingIdxRef.current = null;
      overIdxRef.current = null;
      setDraggingIdx(null);
      setOverIdx(null);
      setDragOffsetY(0);

      if (!cancelled && from !== null && to !== null && from !== to) {
        onReorder(from, to);
      }
      return;
    }

    if (currentMode === 'swipe-remove') {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 260);

      if (shouldRemove && idx !== null) {
        setSwipeIdx(null);
        setSwipeOffsetX(0);
        setSwipeReturningIdx(null);
        onRemove(idx);
        return;
      }

      setSwipeReturningIdx(idx);
      setSwipeOffsetX(0);
      clearSwipeResetTimer();
      swipeResetTimerRef.current = window.setTimeout(() => {
        setSwipeIdx(null);
        setSwipeReturningIdx(null);
        swipeResetTimerRef.current = null;
      }, 240);
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  return (
    <div ref={containerRef} className="queue-reorder-list">
      {trackIds.map((tid, idx) => {
        const trk = getTrack(tid);
        if (!trk) return null;

        const isDragging = draggingIdx === idx;
        const isListActive = draggingIdx !== null;
        let shiftY = 0;
        if (isListActive && !isDragging && overIdx !== null) {
          if (overIdx > draggingIdx && idx > draggingIdx && idx <= overIdx) {
            shiftY = -rowStepPx;
          } else if (overIdx < draggingIdx && idx >= overIdx && idx < draggingIdx) {
            shiftY = rowStepPx;
          }
        }

        const slotStyle: React.CSSProperties | undefined = isDragging
          ? { transform: `translate3d(0, ${dragOffsetY}px, 0) scale(1.02)` }
          : isListActive
            ? { transform: `translate3d(0, ${shiftY}px, 0)` }
            : undefined;

        const isThisSwiping = swipeIdx === idx;
        const isThisReturning = swipeReturningIdx === idx;
        const rowSwipeX = isThisSwiping ? swipeOffsetX : 0;
        const pullDist = Math.abs(rowSwipeX);
        const swipeOpen = isThisSwiping || isThisReturning || pullDist > 0;
        const swipeArmed = pullDist >= SWIPE_QUEUE_THRESHOLD;
        const swipeProgress = Math.min(1, pullDist / SWIPE_QUEUE_THRESHOLD);

        return (
          <div
            key={`${tid}-${idx}`}
            data-queue-idx={idx}
            className={`queue-row-slot ${
              isDragging ? 'is-dragging' : isListActive ? 'is-shifting' : ''
            }`}
            style={slotStyle}
            onPointerDown={(e) => handlePointerDown(e, idx)}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishPointer(e, false)}
            onPointerCancel={(e) => finishPointer(e, true)}
            onClickCapture={handleClickCapture}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className={`swipe-queue-wrap ${swipeOpen ? 'is-swiping' : ''}`}>
              {swipeOpen && (
                <div
                  className={`swipe-remove-backdrop ${swipeArmed ? 'is-armed' : ''}`}
                  aria-hidden="true"
                >
                  <div
                    className="swipe-remove-backdrop__content"
                    style={{
                      opacity: Math.max(0.25, swipeProgress),
                      transform: `scale(${0.86 + 0.18 * swipeProgress})`,
                    }}
                  >
                    <span>Remove</span>
                    <CloseIcon size={15} />
                  </div>
                </div>
              )}

              <div
                className={`swipe-queue-foreground swipe-remove-foreground ${
                  swipeOpen ? 'is-sliding' : ''
                } ${isThisReturning ? 'is-returning' : ''}`}
                style={
                  rowSwipeX < 0
                    ? { transform: `translate3d(${rowSwipeX}px, 0, 0)` }
                    : undefined
                }
              >
                <div className="queue-row">
                  <button
                    type="button"
                    className="queue-row__play-area"
                    onClick={() => onPlayQueued(trk.id, idx)}
                  >
                    <CoverArt
                      variant={trk.isLocalFile ? 'local' : 'default'}
                      imageUrl={trk.coverUrl}
                      color={trk.color}
                      secondaryColor={trk.secondaryColor}
                      seed={trk.bpm}
                      size={42}
                      rounded="sm"
                    />
                    <div className="queue-row__meta">
                      <span className="queue-row__title">{trk.title}</span>
                      <span className="queue-row__artist">{trk.artistName}</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
