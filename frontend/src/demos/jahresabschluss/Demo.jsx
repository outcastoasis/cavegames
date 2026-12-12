import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, History as HistoryIcon, LockKeyhole, Send, Settings2, UserRound } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import SegmentedControl from "../../components/ui/SegmentedControl";
import { Admin, CorrectionDialog, ReviewDialog } from "./Admin";
import { EveningDialog, PlayerPointsDialog } from "./Details";
import { History, Profile } from "./Player";
import Presentation from "./Presentation";
import { correction, currentSeason, initialProgress, previousProgress, seasons, yearEvenings } from "./data";
import { calculateYear } from "./results";

const storageKey = "cavegames.jahresabschluss-demo.v1";
const pages = [
  { id: "verwaltung", label: "Verwaltung", title: "Jahresabschluss", Icon: Settings2 },
  { id: "historie", label: "Historie", title: "Jahresrückblick", Icon: HistoryIcon },
  { id: "profil", label: "Profil", title: "Profil", Icon: UserRound },
];
const yearOptions = seasons.map((year) => ({ value: String(year), label: String(year) }));

function loadProgress() {
  try {
    return { ...initialProgress, ...JSON.parse(localStorage.getItem(storageKey)) };
  } catch {
    return initialProgress;
  }
}

export default function Demo() {
  const params = useParams();
  const navigate = useNavigate();
  const page = pages.find(({ id }) => id === params.view) || pages[0];
  const { id: view, title } = page;
  const season = seasons.includes(Number(params.selection)) ? Number(params.selection) : currentSeason;
  const allYears = view === "profil" && params.selection === "alle";
  const scope = `${view}/${params.selection || season}`;
  const headingRef = useRef(null);
  const [progress, setProgress] = useState(loadProgress);
  const [player, setPlayer] = useState("jascha");
  const [show, setShow] = useState(null);
  const [panel, setPanel] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [evening, setEvening] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const activeShow = show === scope;
  const activePanel = panel?.scope === scope && panel;
  const activeConfirm = confirm?.scope === scope && confirm.type;
  const activeEvening = evening?.scope === scope && evening;

  const years = useMemo(() => Object.fromEntries(seasons.map((year) => [year, {
    season: year,
    progress: year === currentSeason ? progress : previousProgress,
    results: calculateYear(yearEvenings(year, progress)),
  }])), [progress]);
  const year = years[season];
  const openPanel = (type, userId) => setPanel({ scope, type, userId });
  const openConfirm = (type) => setConfirm({ scope, type });
  const openEvening = (id, yearNumber, userId = player) => setEvening({ scope, id, yearNumber, userId });
  const closeConfirm = () => setConfirm(null);
  const closePanel = () => setPanel(null);
  const closeEvening = () => setEvening(null);
  const message = (text) => setFeedback({ scope, text });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress));
    } catch {
      // The demo can still run in memory if browser storage is unavailable.
    }
  }, [progress]);

  useEffect(() => {
    if (!activeShow) {
      window.scrollTo(0, 0);
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [scope, activeShow]);

  const finishReveal = useCallback(() => {
    if (season !== currentSeason) return;
    setProgress((current) => current.revealedAt ? current : { ...current, revealedAt: new Date().toISOString() });
  }, [season]);

  function closeYear() {
    if (!year.results.canClose || season !== currentSeason || progress.closedAt) return;
    setProgress((current) => ({ ...current, closedAt: new Date().toISOString() }));
    closeConfirm();
    closePanel();
  }

  function publishYear() {
    if (season !== currentSeason || !progress.revealedAt || progress.publishedAt) return;
    setProgress((current) => ({ ...current, publishedAt: new Date().toISOString() }));
    closeConfirm();
    setShow(null);
    message("Der Jahresrückblick ist freigegeben.");
  }

  function saveCorrection(reason) {
    const target = year.results.evenings.find(({ id }) => id === correction.eveningId);
    if (!target || !progress.closedAt || progress.change) return;
    const game = target.games[correction.gameIndex];
    setProgress((current) => ({ ...current, change: {
      at: new Date().toISOString(), eveningDate: target.date, reason,
      game: game.name, before: game.scores[correction.userId], after: correction.points,
    } }));
    closePanel();
    message("Die Korrektur wurde übernommen.");
  }

  function reset() {
    setProgress(initialProgress);
    setPlayer("jascha");
    closeConfirm();
    setFeedback(null);
    navigate(`/verwaltung/${currentSeason}`);
  }

  const selectedEvening = activeEvening && years[activeEvening.yearNumber].results.evenings.find(({ id }) => id === activeEvening.id);
  const selectedPlayer = activePanel?.type === "player" && year.results.leaderboard.find(({ userId }) => userId === activePanel.userId);
  const confirmation = {
    close: { title: `Spieljahr ${season} abschliessen?`, label: "Jahr abschliessen", text: "Die Abendresultate werden gesperrt. Die Rangverkündung kannst du später starten.", icon: <LockKeyhole />, action: closeYear },
    publish: { title: "Endstand freigeben?", label: "Endstand freigeben", text: "Alle Spieler sehen danach den Jahresrückblick und ihre Auszeichnungen.", icon: <Send />, action: publishYear },
    reset: { title: "Demo zurücksetzen?", label: "Zurücksetzen", text: "Die Demo beginnt mit den ursprünglichen Beispieldaten.", action: reset },
  }[activeConfirm];

  return <>
    {activeShow ? <Presentation season={season} results={year.results} published={Boolean(year.progress.publishedAt)}
      onFinish={finishReveal} onExit={() => setShow(null)} onPublish={() => openConfirm("publish")} /> : <div className="yd-shell">
      <header className="yd-header"><div className="yd-header__inner">
        <div className="yd-brand"><img src="/icons/favicon.png" alt="" width="32" height="32" /><strong>Cavegames</strong></div>
        <nav className="yd-nav" aria-label="Demo-Perspektiven">{pages.map((item) => {
          const { id, label, Icon } = item;
          return <Link key={id} to={`/${id}/${season}`} aria-current={view === id ? "page" : undefined}
            onClick={() => { closePanel(); closeEvening(); closeConfirm(); setFeedback(null); setShow(null); }}>
            <Icon aria-hidden="true" /><span>{label}</span></Link>;
        })}</nav>
        <span className="yd-demo-label">Demo<span> · Beispieldaten</span></span>
      </div></header>
      <main className="yd-main">
        <div className="yd-page-heading">
          <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
          <SegmentedControl className="yd-year-selector" ariaLabel="Spieljahr" value={allYears ? "alle" : String(season)}
            options={view === "profil" ? [...yearOptions, { value: "alle", label: "Alle Jahre" }] : yearOptions}
            onChange={(selection) => { setFeedback(null); navigate(`/${view}/${selection}`); }} />
        </div>
        {feedback?.scope === scope && <p className="yd-feedback" role="status"><Check aria-hidden="true" />{feedback.text}</p>}
        {view === "verwaltung" && <Admin {...year} onReview={() => openPanel("review")} onPresentation={() => { setFeedback(null); setShow(scope); }}
          onPublish={() => openConfirm("publish")} onCorrection={season === currentSeason ? () => openPanel("correction") : undefined}
          onReset={season === currentSeason && progress.zeroRecorded ? () => openConfirm("reset") : undefined} />}
        {view === "historie" && <History results={year.results} progress={year.progress} currentUser={player}
          onPlayer={(userId) => openPanel("player", userId)} onEvening={(id, userId) => openEvening(id, season, userId)} />}
        {view === "profil" && <Profile year={allYears ? null : year} years={years} currentUser={player}
          onUserChange={setPlayer} onEvening={openEvening} />}
      </main>
    </div>}
    {activePanel?.type === "review" && <ReviewDialog results={year.results} season={season} onClose={closePanel}
      onEvening={(id, userId) => openEvening(id, season, userId)} onConfirm={() => openConfirm("close")} />}
    {activePanel?.type === "correction" && <CorrectionDialog onClose={closePanel} onSave={saveCorrection}
      evening={year.results.evenings.find(({ id }) => id === correction.eveningId)} />}
    {selectedPlayer && <PlayerPointsDialog player={selectedPlayer} season={season} onClose={closePanel}
      onEvening={(id, userId) => openEvening(id, season, userId)} />}
    {selectedEvening && <EveningDialog evening={selectedEvening} userId={activeEvening.userId} onClose={closeEvening}
      onRecord={view === "verwaltung" && !progress.closedAt ? () => {
        setProgress((current) => ({ ...current, zeroRecorded: true }));
        closeEvening();
      } : undefined} />}
    {confirmation && <ConfirmDialog open title={confirmation.title} confirmLabel={confirmation.label} icon={confirmation.icon}
      onCancel={closeConfirm} onConfirm={confirmation.action}>{confirmation.text}</ConfirmDialog>}
  </>;
}
