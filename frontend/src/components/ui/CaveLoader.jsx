import { useEffect, useRef } from "react";
import "./cavegamesLoaderElement.js";

export default function CaveLoader({ loading = true, progress = 0, complete = false, size = 96 }) {
  const element = useRef(null);
  useEffect(() => {
    const loader = element.current;
    if (complete) loader.setComplete();
    else if (loading) loader.setLoading(true);
    else loader.setProgress(progress);
    return () => loader.setLoading(false);
  }, [loading, progress, complete]);
  return <cavegames-loader ref={element} aria-hidden="true" style={{ "--cave-loader-size": `${size}px` }} />;
}
