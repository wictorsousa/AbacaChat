import { useEffect, useRef } from 'react';
import { subscribeRealtimeEvents } from '../api/realtime.js';

export function useRealtimeSubscription(handler) {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    return subscribeRealtimeEvents((event) => {
      handlerRef.current?.(event);
    });
  }, []);
}
