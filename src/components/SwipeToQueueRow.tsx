import React, { useEffect, useRef, useState } from 'react';
import { QueueIcon } from './Icons';

export const SWIPE_QUEUE_THRESHOLD = 72;
export const SWIPE_QUEUE_MAX_DRAG = 112;
const AXIS_LOCK_PX = 8;
const LONG_PRESS_DELAY_MS = 650;

export function computeSwipeQueueOffset(
  dx: number,
  threshold = SWIPE_QUEUE_THRESHOLD,
  maxDrag = SWIPE_QUEUE_MAX_DRAG,
): number {
  if (dx <= 0) return 0;
  if (dx <= threshold) return dx;
  const extra = (dx - threshold) * 0.35;
  return Math.min(maxDrag, threshold + extra);
}

interface SwipeToQueueRowProps {
  onQueue: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

export const SwipeToQueueRow: React.FC<SwipeToQueueRowProps> = ({
  onQueue,
  onLongPress,
  disabled = false,
  children,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnimatingBack, setIsAnimatingBack] = useState(false);

  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const lockedRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const armedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const longPressFiredRef = useRef(false);
  const resetTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const clearResetTimer = () => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearResetTimer();
      clearLongPressTimer();
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest('.track-context-menu, input, textarea, select')) {
      return;
    }

    clearResetTimer();
    clearLongPressTimer();
    setIsAnimatingBack(false);
    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    lockedRef.current = 'none';
    armedRef.current = false;
    longPressFiredRef.current = false;

    if (onLongPress && !target?.closest('.row-like-btn, .row-more-btn')) {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        if (pointerIdRef.current === null || lockedRef.current !== 'none') return;

        longPressFiredRef.current = true;
        pointerIdRef.current = null;
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 450);

        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(18);
          } catch {
            // Ignore unsupported vibration
          }
        }
        onLongPress();
      }, LONG_PRESS_DELAY_MS);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    if (lockedRef.current === 'vertical') return;

    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (Math.abs(dx) > AXIS_LOCK_PX || Math.abs(dy) > AXIS_LOCK_PX) {
      clearLongPressTimer();
    }

    if (lockedRef.current === 'none') {
      if (Math.abs(dy) > AXIS_LOCK_PX && Math.abs(dy) >= Math.abs(dx)) {
        lockedRef.current = 'vertical';
        pointerIdRef.current = null;
        return;
      }
      if (dx < -AXIS_LOCK_PX) {
        lockedRef.current = 'vertical';
        pointerIdRef.current = null;
        return;
      }
      if (dx > AXIS_LOCK_PX && dx > Math.abs(dy) * 1.15) {
        lockedRef.current = 'horizontal';
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture not supported or pointer released
        }
      } else {
        return;
      }
    }

    const nextOffset = computeSwipeQueueOffset(dx);
    setOffsetX(nextOffset);

    const nowArmed = nextOffset >= SWIPE_QUEUE_THRESHOLD;
    if (nowArmed && !armedRef.current) {
      armedRef.current = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(14);
        } catch {
          // Ignore unsupported vibration
        }
      }
    } else if (!nowArmed && armedRef.current) {
      armedRef.current = false;
    }
  };

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    clearLongPressTimer();
    if (pointerIdRef.current !== e.pointerId) return;

    const wasHorizontal = lockedRef.current === 'horizontal';
    const shouldTrigger = !cancelled && wasHorizontal && armedRef.current;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    pointerIdRef.current = null;
    lockedRef.current = 'none';
    armedRef.current = false;
    setIsDragging(false);

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 260);

      setIsAnimatingBack(true);
      setOffsetX(0);
      clearResetTimer();
      resetTimerRef.current = window.setTimeout(() => {
        setIsAnimatingBack(false);
        resetTimerRef.current = null;
      }, 240);

      if (shouldTrigger) {
        onQueue();
      }
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onLongPress || disabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) return;
    e.preventDefault();
    // On desktop right-click (when not triggered via touch hold), open the options sheet
    if (!longPressFiredRef.current && pointerIdRef.current === null) {
      onLongPress();
    }
  };

  const isOpen = isDragging || isAnimatingBack || offsetX > 0;
  const isArmed = offsetX >= SWIPE_QUEUE_THRESHOLD;
  const progress = Math.min(1, offsetX / SWIPE_QUEUE_THRESHOLD);

  return (
    <div
      className={`swipe-queue-wrap ${isOpen ? 'is-swiping' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishGesture(e, false)}
      onPointerCancel={(e) => finishGesture(e, true)}
      onClickCapture={handleClickCapture}
      onContextMenu={handleContextMenu}
    >
      {isOpen && (
        <div
          className={`swipe-queue-backdrop ${isArmed ? 'is-armed' : ''}`}
          aria-hidden="true"
        >
          <div
            className="swipe-queue-backdrop__content"
            style={{
              opacity: Math.max(0.25, progress),
              transform: `scale(${0.86 + 0.18 * progress})`,
            }}
          >
            <QueueIcon size={18} />
            <span>{isArmed ? 'Queue' : 'Add'}</span>
          </div>
        </div>
      )}

      <div
        className={`swipe-queue-foreground ${isOpen ? 'is-sliding' : ''} ${
          isAnimatingBack ? 'is-returning' : ''
        }`}
        style={offsetX > 0 ? { transform: `translate3d(${offsetX}px, 0, 0)` } : undefined}
      >
        {children}
      </div>
    </div>
  );
};
