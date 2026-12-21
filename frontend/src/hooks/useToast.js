import { useCallback, useRef, useState } from "react";

export default function useToast(initialToast = null) {
  const [toast, setToast] = useState(initialToast);
  const sequence = useRef(0);
  const notify = useCallback((message, tone = "success", duration) => {
    setToast(message ? { message, tone, duration, notificationId: ++sequence.current } : null);
  }, []);
  const dismiss = useCallback(() => setToast(null), []);
  return [toast, notify, dismiss];
}
