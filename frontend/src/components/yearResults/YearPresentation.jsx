import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Dice5, Image, Layers, Send, Trophy, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useRouteReady } from "../../context/contentStage";
import Button from "../ui/Button";
import Card from "../ui/Card";
import StatusBadge from "../ui/StatusBadge";
import { YearAvatar, YearAwards, YearRanking } from "./YearResultViews";
import "../../styles/components/YearPresentation.css";

const tokens = [
  [-130, -77, -33], [-108, 42, 50], [-86, -123, 73], [-64, 103, -40], [-39, -150, 22], [-14, 110, 36],
  [26, -137, -60], [45, 106, 51], [68, -110, 48], [85, 86, -30], [120, -56, 73], [134, 41, 22],
];
const momentKinds = ["attendance", "host"];

function makeScenes({ leaderboard, awards }) {
  const ranks = new Map();
  for (const row of leaderboard) {
    if (!ranks.has(row.rank)) ranks.set(row.rank, []);
    ranks.get(row.rank).push(row);
  }
  return [
    { id: "summary", title: "Unser Spieljahr" },
    ...(awards.some(({ kind }) => momentKinds.includes(kind)) ? [{ id: "moments", title: "Besondere Momente" }] : []),
    ...[...ranks].reverse().map(([rank, group]) => ({
      id: `rank-${rank}`, rank, group,
      title: rank === 1 ? (group.length > 1 ? "Geteilter Jahressieg" : "Der Jahressieg")
        : `${group.length > 1 ? "Geteilter Rang" : "Rang"} ${rank}`,
    })),
    { id: "final", title: "Der Endstand" },
  ];
}

export default function YearPresentation({ season, results, published, onFinish, onPublish, onExit,
  publishReady = true, publishFeedback, testMode = false, photoLinkState }) {
  const scenes = useMemo(() => makeScenes(results), [results]);
  const [step, setStep] = useState(0);
  const scene = scenes[step];
  const isFinal = scene.id === "final";
  const titleRef = useRef(null);
  const routeReady = useRouteReady();

  useEffect(() => {
    if (!routeReady) return;
    window.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, [step, routeReady]);

  useEffect(() => { if (isFinal && !published) onFinish(); }, [isFinal, onFinish, published]);

  useEffect(() => {
    if (!routeReady) return undefined;
    function handleKey(event) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          document.querySelector("[aria-modal='true']")) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        setStep((index) => Math.max(0, Math.min(scenes.length - 1, index + direction)));
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [scenes.length, routeReady]);

  const moments = results.awards.filter(({ kind }) => momentKinds.includes(kind));
  const finalAwards = results.awards.filter(({ kind }) => !momentKinds.includes(kind));
  const metrics = [
    { Icon: CalendarDays, value: results.counts.evenings, label: "Gewertete Abende" },
    { Icon: Users, value: results.counts.players, label: "Gewertete Spieler" },
    { Icon: Dice5, value: results.counts.games, label: "Erfasste Spiele" },
  ].filter(({ value }) => value != null);

  return <div className="yd-show">
    <header className="yd-show__top"><div><Layers size={19} aria-hidden="true" /><span>Rangverkündung</span><strong>{season}</strong>
      {testMode && <StatusBadge label="Test" tone="warning" />}</div>
      <Button iconOnly size="sm" variant="ghost" title="Verkündung verlassen" aria-label="Verkündung verlassen" onClick={onExit}><X aria-hidden="true" /></Button>
    </header>
    <main className={`yd-show__stage yd-show__stage--${isFinal ? "final" : "scene"}`}>
      <div className="yd-show__scene" key={scene.id}>
        {scene.id === "summary" && <>
          <span className="yd-show-emblem"><Dice5 aria-hidden="true" /></span>
          <h1 ref={titleRef} tabIndex={-1}>{scene.title}</h1>
          <dl className="yd-show-tiles" style={{ "--tile-count": metrics.length }}>{metrics.map((metric) => {
            const { Icon, value, label } = metric;
            return <div key={label} className="yd-metric"><Icon aria-hidden="true" /><dt>{label}</dt><dd>{value}</dd></div>;
          })}</dl>
          {results.photoEveningId && <Link className="year-result-link" to={`/abende/${results.photoEveningId}`} state={photoLinkState}>
            <Image size={18} aria-hidden="true" /> Gruppenfoto beim Spielabend
          </Link>}
        </>}
        {scene.id === "moments" && <>
          <h1 ref={titleRef} tabIndex={-1}>{scene.title}</h1>
          <Card className="yd-show-moments" padding="none"><YearAwards awards={moments} showNames linkEvenings={false} /></Card>
        </>}
        {scene.group && <RankScene scene={scene} titleRef={titleRef} />}
        {isFinal && <>
          <h1 ref={titleRef} tabIndex={-1}>{scene.title}</h1>
          {published && <StatusBadge label="Freigegeben" tone="success" />}
          <Card className="yd-show-endstand" padding="none"><YearRanking leaderboard={results.leaderboard} /></Card>
          {finalAwards.length > 0 && <Card padding="none" className="yd-show-moments">
            <YearAwards awards={finalAwards} showNames linkEvenings={false} />
          </Card>}
        </>}
      </div>
    </main>
    <footer className="yd-show__controls">
      {isFinal && publishFeedback}
      <div className="yd-show__progress" role="progressbar" aria-label="Verkündung" aria-valuemin={1}
        aria-valuemax={scenes.length} aria-valuenow={step + 1} aria-valuetext={`Schritt ${step + 1} von ${scenes.length}`}>
        {scenes.map(({ id }, index) => <span key={id} className={index <= step ? "is-complete" : undefined} />)}
      </div>
      <div className="yd-show__actions">
        <Button variant="secondary" leadingIcon={<ArrowLeft />} disabled={!step} onClick={() => setStep(step - 1)}>Zurück</Button>
        {isFinal ? (published ? <Button onClick={onExit}>Verkündung beenden</Button>
          : <Button onClick={onPublish} disabled={!publishReady} leadingIcon={<Send />}>Endstand freigeben</Button>)
          : <Button trailingIcon={<ArrowRight />} onClick={() => setStep(step + 1)}>Weiter</Button>}
      </div>
    </footer>
  </div>;
}

function RankScene({ scene: { group, rank, title }, titleRef }) {
  const champion = rank === 1;
  return <div className={`yd-reveal${champion ? " yd-reveal--champion" : ""}`}>
    {champion && <div className="yd-victory" aria-hidden="true">
      {tokens.map(([x, y, angle], index) => <i key={x} className={`yd-victory__token yd-victory__token--${index % 3}`}
        style={{ "--x": `${x}px`, "--y": `${y}px`, "--angle": `${angle}deg` }} />)}
      <span><Trophy /></span>
    </div>}
    <h1 ref={titleRef} tabIndex={-1} aria-describedby="year-rank-players">{title}</h1>
    <div className="yd-reveal__cards">
      <ul id="year-rank-players" className="yd-reveal__players">{group.map(({ userId, name, totalPoints, profileImageUrl }) => <li key={userId}>
        <YearAvatar name={name} src={profileImageUrl} />
        <strong>{name}</strong><span>{totalPoints} {totalPoints === 1 ? "Punkt" : "Punkte"}</span>
      </li>)}</ul>
      {!champion && <div className="yd-reveal__cover" aria-hidden="true"><Dice5 /></div>}
    </div>
  </div>;
}
