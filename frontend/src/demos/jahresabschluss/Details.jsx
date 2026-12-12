import { CalendarDays, ChevronRight, CircleAlert, Dice5 } from "lucide-react";
import Button from "../../components/ui/Button";
import StatusBadge from "../../components/ui/StatusBadge";
import { missingScore, players } from "./data";
import { fullDate } from "./results";
import { Avatar, Disclosure, PanelDialog } from "./Pieces";

export function PlayerPointsDialog({ player, season, onEvening, onClose }) {
  return <PanelDialog title={players[player.userId].displayName} subtitle={`Spieljahr ${season}`} onClose={onClose}>
    <div className="yd-ledger-total"><span>Jahrespunkte</span><strong>{player.totalPoints}</strong></div>
    <h3 className="yd-dialog__section-title">Punkte pro Abend</h3>
    <ul className="yd-evening-ledger">{player.trend.map(({ date, eveningId, totalPoints, rank }) => (
      <li key={eveningId}><button type="button" onClick={() => onEvening(eveningId, player.userId)}>
        <CalendarDays aria-hidden="true" /><span><strong>{fullDate(date)}</strong><small>Abendrang {rank}</small></span>
        <strong>{totalPoints} Pkt.</strong><ChevronRight aria-hidden="true" />
      </button></li>
    ))}</ul>
  </PanelDialog>;
}

export function EveningDialog({ evening, userId, onClose, onRecord }) {
  const personal = evening.rows.find((row) => row.userId === userId);
  const missingGame = evening.id === missingScore.eveningId ? evening.games[missingScore.gameIndex] : null;
  const showRecord = onRecord && missingGame && missingGame.scores[missingScore.userId] === undefined;

  return <PanelDialog title={fullDate(evening.date)} subtitle={`Spielabend · Spieljahr ${evening.season}`} onClose={onClose}>
    <div className="yd-evening-meta">
      <span>Bei {evening.spielleiterRef.displayName}</span><StatusBadge status={evening.status} />
    </div>
    {showRecord && <div className="yd-inline-note yd-inline-note--warning">
      <CircleAlert aria-hidden="true" />
      <div><strong>{missingGame.name} · Punkte für {players[missingScore.userId].displayName} fehlen</strong><p>Der Beispiel-Spielzettel weist 0 Punkte aus.</p>
        <Button size="sm" onClick={onRecord}>0 Punkte erfassen</Button></div>
    </div>}
    {personal && <>
      <h3 className="yd-dialog__section-title">Punktebeleg · {players[userId].displayName}</h3>
      <dl className="yd-score-list">
        {evening.games.map((game) => <div key={game.name}><dt><Dice5 aria-hidden="true" />{game.name}</dt><dd>{game.scores[userId]}</dd></div>)}
        <div className="yd-score-list__total"><dt>Abendpunkte</dt><dd>{personal.totalPoints}</dd></div>
      </dl>
    </>}
    {evening.rows.length > 0 && <>
      <h3 className="yd-dialog__section-title">Abendrangliste <small>{evening.totalPoints} Punkte gesamt</small></h3>
      <table className="yd-ranking yd-ranking--evening" aria-label="Abendrangliste">
        <thead><tr><th scope="col">Rang</th><th scope="col">Spieler</th><th scope="col">Punkte</th></tr></thead>
        <tbody>{evening.rows.map(({ rank, userId: id, totalPoints }) => <tr key={id} className={id === userId ? "yd-ranking__own" : undefined}>
          <td>{rank}</td><th scope="row"><span className="yd-name"><Avatar userId={id} />{players[id].displayName}</span></th><td>{totalPoints}</td>
        </tr>)}</tbody>
      </table>
    </>}
    <Disclosure label="Alle Spielpunkte">{evening.games.map(({ name, scores }) => <section key={name}>
      <h3>{name}</h3>
      <dl className="yd-score-list">{evening.participantIds.map((id) => <div key={id}>
        <dt>{players[id].displayName}</dt><dd>{scores[id] ?? "Fehlt"}</dd>
      </div>)}</dl>
    </section>)}</Disclosure>
  </PanelDialog>;
}
