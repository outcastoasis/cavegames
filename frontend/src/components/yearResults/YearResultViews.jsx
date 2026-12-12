import { Award, CalendarDays, ChevronRight, Flag, Sparkles, Target, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import Card from "../ui/Card";
import { formatSwissDate } from "../../utils/swissDateTime";
import "../../styles/components/YearResultViews.css";

const awardTypes = {
  champion: { title: "Cavegames-Jahressieg", Icon: Trophy, evidence: ({ value }) => `${pointsLabel(value)} im Spieljahr` },
  attendance: { title: "Fester Platz am Tisch", Icon: CalendarDays, evidence: ({ value }) => `${value} von ${value} Abenden dabei` },
  record: { title: "Punktfeuerwerk", Icon: Sparkles, evidence: ({ value, date }) => `${pointsLabel(value)} am ${day(date)}` },
  wins: { title: "Abendkrone", Icon: Award, evidence: ({ value }) => `${value} ${value === 1 ? "Abendsieg" : "Abendsiege"}` },
  host: { title: "Regie am Spieltisch", Icon: Flag, evidence: ({ value }) => `${value} ${value === 1 ? "Abend" : "Abende"} als Spielleitung` },
  close: { title: "Hauchdünn gewonnen", Icon: Target, evidence: ({ value, date }) => `${pointsLabel(value)} Vorsprung am ${day(date)}` },
};
const day = (date) => formatSwissDate(date, { day: "numeric", month: "short" });
const pointsLabel = (value) => `${value} ${value === 1 ? "Punkt" : "Punkte"}`;

export function YearAvatar({ name, src }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("de-CH");
  return <span className="year-avatar" aria-hidden="true">
    {initials}{src && <img src={src} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}
  </span>;
}

export function YearAwards({ awards, year, showNames = false, linkEvenings = true, fromProfile = false }) {
  return <ul className="year-awards">{awards.filter(({ kind }) => awardTypes[kind]).map((award) => {
    const { kind, eveningId, recipients } = award;
    const { Icon, title, evidence } = awardTypes[kind];
    const proof = award.evidence || evidence(award);
    return <li className="year-awards__item" key={`${kind}-${eveningId || "year"}`}>
      <span className={`year-awards__icon${kind === "champion" ? " year-awards__icon--champion" : ""}`}><Icon size={20} aria-hidden="true" /></span>
      <div className="year-awards__copy"><strong>{title}</strong>
        {showNames && <span>{recipients.map(({ name }) => name).join(", ")}</span>}
        {eveningId && linkEvenings ? <Link to={`/abende/${eveningId}`} state={fromProfile ? { profileAwardsYear: year } : { historyYear: year }}>
          {proof}<ChevronRight size={17} aria-hidden="true" />
        </Link> : <span>{proof}</span>}
      </div>
    </li>;
  })}</ul>;
}

export function YearRanking({ leaderboard, currentUserId, onPlayer }) {
  return <table className="year-ranking" aria-label="Jahresrangliste">
    <thead><tr><th scope="col">Rang</th><th scope="col">Spieler</th><th scope="col">Punkte</th><th scope="col">Abende</th></tr></thead>
    <tbody>{leaderboard.map((player) => {
      const { userId, rank, name, totalPoints, eveningsAttended, profileImageUrl } = player;
      const own = userId === currentUserId;
      const label = <><YearAvatar name={name} src={profileImageUrl} /><span>{name} {own && <small>Du</small>}</span></>;
      return <tr className={own ? "year-ranking__own" : undefined} key={userId}>
        <td><span className={`year-ranking__rank${rank === 1 ? " year-ranking__rank--first" : ""}`}>{rank}</span></td>
        <th scope="row">{onPlayer ? <button type="button" className="year-ranking__player" onClick={() => onPlayer(player)}>
          {label}<ChevronRight size={16} aria-hidden="true" />
        </button> : <span className="year-ranking__player">{label}</span>}</th>
        <td><strong>{totalPoints}</strong></td><td>{eveningsAttended}</td>
      </tr>;
    })}</tbody>
  </table>;
}

export function PersonalYearResult({ result, published }) {
  if (!result && !published) return null;
  const metrics = result && [
    ...(published ? [["Jahresrang", result.rank]] : []),
    ["Jahrespunkte", result.totalPoints], ["Teilnahmen", result.eveningsAttended], ["Abendsiege", result.totalWins],
  ];
  return <Card as="section" className="year-personal-result">
    <h3>{published ? "Dein Jahresergebnis" : "Deine Jahresbilanz"}</h3>
    {metrics ? <dl>{metrics.map(([label, value]) => <div key={label} className={label === "Jahresrang" ? "year-personal-result__rank" : undefined}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl>
      : <p>In diesem Spieljahr nicht gewertet.</p>}
  </Card>;
}
