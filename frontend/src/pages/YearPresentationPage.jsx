import { useRouteLoading } from "../context/contentStage";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import YearPresentation from "../components/yearResults/YearPresentation";
import PublishRecapDialog from "../components/yearResults/PublishRecapDialog";
import Button from "../components/ui/Button";
import Feedback from "../components/ui/Feedback";
import PageLoader from "../components/ui/PageLoader";
import useDataRequest from "../hooks/useDataRequest";
import { useTestMode } from "../context/testMode";
import API from "../services/api";
import { requestMessage, saveMessage } from "../services/requestState";

export default function YearPresentationPage() {
  const { year } = useParams();
  const { testMode } = useTestMode();
  const navigate = useNavigate();
  const startRequest = useDataRequest();
  const scope = `${year}/${testMode}`;
  const [loadedResult, setLoadedResult] = useState(null);
  const result = loadedResult?.scope === scope ? loadedResult.data : null;
  const [loadError, setLoadError] = useState("");
  useRouteLoading(!result && !loadError);
  const [revealError, setRevealError] = useState("");
  const [publishReady, setPublishReady] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [published, setPublished] = useState(false);
  const revealRequest = useRef(null);
  const back = `/admin/years/${year}`;

  const load = useCallback(async () => {
    setLoadedResult(null);
    setLoadError("");
    setRevealError("");
    setConfirmPublish(false);
    setPublishReady(false);
    revealRequest.current = null;
    const request = startRequest();
    try {
      const { data } = await API.get(`/years/${year}/recap/presentation`, { signal: request.signal });
      if (!request.isCurrent()) return;
      setLoadedResult({ data, scope });
      setPublished(data.published);
    } catch (error) {
      if (request.isCurrent()) setLoadError(requestMessage(error, "Verkündung konnte nicht geladen werden."));
    } finally { request.finish(); }
  }, [scope, startRequest, year]);

  useEffect(() => { load(); }, [load]);

  const finishReveal = useCallback(async () => {
    if (!result || revealRequest.current) return;
    const pending = { result };
    revealRequest.current = pending;
    setRevealError("");
    try {
      await API.post(`/years/${year}/recap/reveal`, { expectedRevision: result.revision });
      if (revealRequest.current === pending) setPublishReady(true);
    } catch (error) {
      if (revealRequest.current !== pending) return;
      revealRequest.current = null;
      setRevealError(saveMessage(error, "Der Endstand konnte nicht bestätigt werden."));
    }
  }, [result, year]);

  const exit = () => navigate(back);
  if (!result) return <main className="page-shell page-shell--compact">
    <Button variant="ghost" onClick={exit}>Zur Jahresverwaltung</Button>
    {loadError ? <Feedback message={loadError} onRetry={load} /> : <PageLoader title="Verkündung wird geladen" />}
  </main>;

  return <>
    <YearPresentation season={year} results={result} published={published} testMode={testMode}
      onFinish={finishReveal} onExit={exit} onPublish={() => setConfirmPublish(true)} publishReady={publishReady}
      publishFeedback={revealError && <Feedback message={revealError} onRetry={load} />}
      photoLinkState={{ returnToYearPresentation: Number(year) }} />
    {confirmPublish && <PublishRecapDialog year={year} revision={result.revision} onCancel={() => setConfirmPublish(false)}
      onReload={load} onPublished={() => { setPublished(true); setConfirmPublish(false); }} />}
  </>;
}
