import { useLayoutEffect, useRef, useState } from 'react';

const seekKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

// The player clock can re-render the range many times during a single drag.
// Keep the interaction in a ref, and send only its final position to the room.
export function seekHandlers(gesture, setPreview, playbackId, duration, onSeek) {
  function begin(source) {
    if (!gesture.current && playbackId != null) gesture.current = { source, playbackId };
  }
  function cancel() {
    gesture.current = null;
    setPreview(null);
  }
  function finish(source) {
    const draft = gesture.current;
    if (draft?.source !== source) return;
    cancel();
    if (draft.playbackId === playbackId && draft.seconds != null) onSeek(draft.seconds);
  }
  return {
    onPointerDown(event) {
      if (!event.isPrimary || event.button !== 0) return;
      begin(event.pointerId);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerUp: event => finish(event.pointerId),
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onBlur: cancel,
    onKeyDown(event) {
      if (seekKeys.has(event.key)) begin('keyboard');
      if (event.key === 'Escape') cancel();
    },
    onKeyUp(event) {
      if (seekKeys.has(event.key)) finish('keyboard');
    },
    onChange(event) {
      if (playbackId == null) return;
      const seconds = Math.min(100, Math.max(0, Number(event.target.value))) * duration / 100;
      if (!Number.isFinite(seconds)) return;
      // A screen reader can change the range without a pointer or key event.
      if (!gesture.current) return onSeek(seconds);
      if (gesture.current.playbackId !== playbackId) return;
      gesture.current.seconds = seconds;
      setPreview({ playbackId, seconds });
    },
  };
}

export default function useSeekBar({ playbackId, currentTime, duration, onSeek }) {
  const [preview, setPreview] = useState(null);
  const gesture = useRef(null);
  const enabled = playbackId != null && Number.isFinite(duration) && duration > 0 && !!onSeek;
  const id = enabled ? playbackId : null;
  useLayoutEffect(() => {
    gesture.current = null;
    setPreview(null);
  }, [id]);
  const seconds = preview?.playbackId === id ? preview.seconds : currentTime;
  const progress = duration > 0 ? Math.min(100, Math.max(0, (seconds || 0) * 100 / duration)) : 0;
  return {
    seconds, progress,
    input: {
      type: 'range', min: 0, max: 100, step: 0.1, value: progress, disabled: !enabled,
      ...seekHandlers(gesture, setPreview, id, duration, onSeek),
    },
  };
}
