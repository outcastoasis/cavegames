import { useId, useRef } from "react";
import {
  Award, CalendarDays, ChevronDown, ChevronRight, Dice5, Flag, Medal, Sparkles,
  Target, Trophy, Users, X,
} from "lucide-react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Dialog from "../../components/ui/Dialog";
import StatusBadge from "../../components/ui/StatusBadge";
import { players } from "./data";

export function GroupMetrics({ counts, className }) {
  return <Metrics className={className} items={[
    { Icon: CalendarDays, value: counts.evenings, label: "Gewertete Abende" },
    { Icon: Users, value: counts.players, label: "Gewertete Spieler" },
    { Icon: Dice5, value: counts.games, label: "Erfasste Spiele" },
  ]} />;
}

const awardTypes = {
  champion: { title: "Cavegames-Jahressieg", Icon: Trophy },
  attendance: { title: "Fester Platz am Tisch", Icon: CalendarDays },
  record: { title: "Punktfeuerwerk", Icon: Sparkles },
  wins: { title: "Abendkrone", Icon: Award },
  host: { title: "Regie am Spieltisch", Icon: Flag },
  close: { title: "Hauchdünn gewonnen", Icon: Target },
};

export function YearStatus({ progress }) {
  if (progress.publishedAt) return <StatusBadge label="Freigegeben" tone="success" />;
  if (progress.closedAt) return <StatusBadge label="Geschlossen · unveröffentlicht" tone="warning" />;
  return <StatusBadge label="Aktiv" tone="primary" />;
}

export function Avatar({ userId, className = "" }) {
  const { initials, color } = players[userId];
  return <span className={`yd-avatar yd-avatar--${color} ${className}`} aria-hidden="true">{initials}</span>;
}

export function BoardArt() {
  return <div className="yd-board-art" aria-hidden="true">
    <div className="yd-board-art__grid" />
    <div className="yd-board-art__card yd-board-art__card--back"><Dice5 /></div>
    <div className="yd-board-art__card yd-board-art__card--front"><Trophy /></div>
    <div className="yd-board-art__die"><Dice5 /></div>
    <div className="yd-board-art__token" />
  </div>;
}

export function Metrics({ items, className = "" }) {
  return <dl className={`yd-metrics ${className}`}>{items.map(({ Icon, value, label }) => (
    <div key={label} className="yd-metric">
      {Icon && <Icon aria-hidden="true" />}
      <dt>{label}</dt><dd>{value}</dd>
    </div>
  ))}</dl>;
}

export function WinnerCard({ winner }) {
  const { leaders, points } = winner;
  if (!leaders.length) return null;
  return <Card as="section" className="yd-winner">
    <span className="yd-icon-tile yd-icon-tile--gold"><Trophy aria-hidden="true" /></span>
    <div>
      <h2>{leaders.length > 1 ? "Geteilter Jahressieg" : "Jahressieg"}</h2>
      <ul>{leaders.map(({ userId }) => <li key={userId}>{players[userId].displayName}</li>)}</ul>
    </div>
    <p className="yd-winner__points"><strong>{points}</strong> Punkte{leaders.length > 1 && " je Person"}</p>
  </Card>;
}

export function RankingTable({ leaderboard, currentUser, onPlayer }) {
  return <table className="yd-ranking" aria-label="Jahresrangliste">
    <thead><tr><th scope="col">Rang</th><th scope="col">Spieler</th><th scope="col">Punkte</th><th scope="col">Abende</th></tr></thead>
    <tbody>{leaderboard.map(({ userId, rank, totalPoints, attendance }) => (
      <tr key={userId} className={userId === currentUser ? "yd-ranking__own" : undefined}>
        <td><span className={`yd-rank${rank === 1 ? " yd-rank--first" : ""}`}>{rank}</span></td>
        <th scope="row">
          {onPlayer ? <button type="button" className="yd-name" onClick={() => onPlayer(userId)}>
            <Avatar userId={userId} />
            <span>{players[userId].displayName} {userId === currentUser && <small>Du</small>}</span>
            <ChevronRight aria-hidden="true" />
          </button> : <span className="yd-name"><Avatar userId={userId} /><span>{players[userId].displayName}</span></span>}
        </th>
        <td><strong>{totalPoints}</strong></td><td>{attendance}</td>
      </tr>
    ))}</tbody>
  </table>;
}

export function Disclosure({ label, children }) {
  return <details className="yd-disclosure">
    <summary>{label}<ChevronDown size={17} aria-hidden="true" /></summary>
    <div className="yd-disclosure__body">{children}</div>
  </details>;
}

export function AwardList({ awards, showNames, onEvening }) {
  return <ul className="yd-awards">{awards.map(({ id, kind, evidence, userIds, eveningId }) => {
    const { title, Icon } = awardTypes[kind];
    return <li key={id} className="yd-award">
      <span className={`yd-icon-tile${kind === "champion" ? " yd-icon-tile--gold" : ""}`}><Icon aria-hidden="true" /></span>
      <div>
        <strong>{title}</strong>
        {showNames && <span className="yd-award__names">{userIds.map((userId) => players[userId].displayName).join(", ")}</span>}
        {eveningId && onEvening ? <button type="button" className="yd-proof" onClick={() => onEvening(eveningId, userIds[0])}>
          {evidence}<ChevronRight size={16} aria-hidden="true" />
        </button> : <span className="yd-award__proof">{evidence}</span>}
      </div>
    </li>;
  })}</ul>;
}

export function PanelDialog({ title, subtitle, children, onClose, className = "", focusTitle = true }) {
  const titleId = useId();
  const titleRef = useRef(null);
  return <Dialog className={`yd-dialog ${className}`} aria-labelledby={titleId} onClose={onClose}
    initialFocusRef={focusTitle ? titleRef : undefined}>
    <header className="yd-dialog__header">
      <div>
        {subtitle && <p className="yd-eyebrow">{subtitle}</p>}
        <h2 id={titleId} ref={titleRef} tabIndex={-1}>{title}</h2>
      </div>
      <Button size="sm" variant="ghost" iconOnly title="Schliessen" aria-label="Schliessen" onClick={onClose}>
        <X aria-hidden="true" />
      </Button>
    </header>
    {children}
  </Dialog>;
}

export function EmptyResult() {
  return <div className="yd-inline-note"><Medal aria-hidden="true" /><p>In diesem Spieljahr nicht gewertet</p></div>;
}
