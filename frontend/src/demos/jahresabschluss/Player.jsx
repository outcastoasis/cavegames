import { CalendarDays, ChevronRight, CircleCheck, Coins, LockKeyhole, Medal, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import Card from "../../components/ui/Card";
import EveningCard from "../../components/evenings/EveningCard";
import { players, seasons } from "./data";
import { fullDate } from "./results";
import { Avatar, AwardList, Disclosure, EmptyResult, Metrics, RankingTable, WinnerCard } from "./Pieces";

const decimal = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });

function PersonalResult({ row, published, title, onEvening, profile = false }) {
  const items = row && [
    ...(published ? [{ Icon: Medal, value: row.rank, label: "Jahresrang" }] : []),
    { Icon: Coins, value: row.totalPoints, label: "Jahrespunkte" },
    { Icon: CalendarDays, value: row.attendance, label: "Teilnahmen" },
    { Icon: Trophy, value: row.wins, label: "Abendsiege" },
  ];
  return <Card as="section" className="yd-personal">
    <h2>{title}</h2>
    {row ? <>
      <Metrics items={items} />
      {profile && <Disclosure label="Weitere Statistik">
        <dl className="yd-score-list"><div><dt>Ø Abendplatz</dt><dd>{decimal.format(row.averagePlace)}</dd></div></dl>
        {row.bestEvening.totalPoints > 0 && <button type="button" className="yd-proof" onClick={() => onEvening(row.bestEvening.eveningId)}>
          Bester Abend · {row.bestEvening.totalPoints} Punkte <ChevronRight size={16} aria-hidden="true" />
        </button>}
      </Disclosure>}
    </> : <EmptyResult />}
  </Card>;
}

export function History({ results, progress, currentUser, onPlayer, onEvening }) {
  const published = Boolean(progress.publishedAt);
  const row = results.leaderboard.find(({ userId }) => userId === currentUser);

  return <>
    {published ? <WinnerCard winner={results.winner} /> : <Card as="section" className="yd-embargo" variant="muted">
      <span className="yd-icon-tile"><LockKeyhole aria-hidden="true" /></span>
      <div><h2>{progress.closedAt ? "Jahr geschlossen" : "Spieljahr läuft"}</h2><p>Die Jahresrangliste erscheint nach der Freigabe.</p></div>
    </Card>}
    {published && progress.change && <p className="yd-change-note"><CircleCheck aria-hidden="true" /> Korrigiert am {fullDate(progress.change.at)}</p>}
    <div className="yd-history-grid">
      <PersonalResult row={row} published={published} title={published ? "Dein Jahresergebnis" : "Deine bisherige Bilanz"} />
      {published && <Card as="section" className="yd-ranking-card" padding="none">
        <div className="yd-ranking-card__heading"><h2>Jahresrangliste</h2><p>Wähle einen Namen für den Punktebeleg.</p></div>
        <RankingTable leaderboard={results.leaderboard} currentUser={currentUser} onPlayer={onPlayer} />
        <Disclosure label="Wie wird gewertet?"><p>Die Cavegames-Punkte aller gewerteten Abende zählen. Gleiche Punkte ergeben denselben Rang. Der nächste Rang entspricht der Position in der Liste.</p></Disclosure>
      </Card>}
    </div>
    {published && results.awards.length > 0 && <Card padding="none" className="yd-fold-card">
      <Disclosure label="Auszeichnungen des Spieljahrs"><AwardList awards={results.awards} showNames onEvening={onEvening} /></Disclosure>
    </Card>}
    <section className="yd-evenings">
      <h2>Spielabende</h2>
      <div>{results.evenings.map((evening) => <EveningCard key={evening.id} evening={evening} currentUserId={currentUser}
        showResult onOpen={() => onEvening(evening.id)} />)}</div>
    </section>
  </>;
}

export function Profile({ year, years, currentUser, onUserChange, onEvening }) {
  const published = Boolean(year?.progress.publishedAt);
  const row = year?.results.leaderboard.find(({ userId }) => userId === currentUser);
  const collection = seasons.map((season) => ({
    season,
    awards: years[season].progress.publishedAt
      ? years[season].results.awards.filter((award) => award.userIds.includes(currentUser)) : [],
  })).filter(({ awards }) => awards.length);

  return <>
    <div className="yd-profile-grid">
      <Card as="section" className="yd-profile-card">
        <Avatar userId={currentUser} />
        <div><label htmlFor="yd-player">Demo-Spieler</label>
          <select id="yd-player" className="yd-player-select" value={currentUser} onChange={(event) => onUserChange(event.target.value)}>
            {Object.values(players).map(({ _id, displayName }) => <option key={_id} value={_id}>{displayName}</option>)}
          </select></div>
      </Card>
      {year ? <div className="yd-stack">
        <PersonalResult row={row} published={published} title={`Jahresstatistik ${year.season}`} profile
          onEvening={(id) => onEvening(id, year.season)} />
        {published ? <Link className="yd-text-link" to={`/historie/${year.season}`}>Zur Jahresrangliste <ChevronRight size={17} aria-hidden="true" /></Link>
          : <p className="yd-quiet-note"><LockKeyhole size={17} aria-hidden="true" /> Jahresrang folgt nach der Freigabe.</p>}
      </div> : <AcrossYears years={years} currentUser={currentUser} />}
    </div>
    <section className="yd-collection" aria-label={`Auszeichnungen von ${players[currentUser].displayName}`}>
      <h2>Auszeichnungen</h2>
      {collection.length > 0 ? <div className="yd-collection__years">{collection.map(({ season, awards }) => <Card as="section" key={season}>
        <h3>Spieljahr {season}</h3>
        <AwardList awards={awards} onEvening={(id) => onEvening(id, season)} />
      </Card>)}</div> : <Card><p>Hier erscheinen deine Auszeichnungen aus freigegebenen Spieljahren.</p></Card>}
    </section>
  </>;
}

function AcrossYears({ years, currentUser }) {
  const rows = seasons.map((season) => ({
    season,
    row: years[season].results.leaderboard.find(({ userId }) => userId === currentUser),
    published: Boolean(years[season].progress.publishedAt),
  }));
  return <Card as="section" className="yd-across">
    <h2>Alle Spieljahre</h2>
    <Metrics items={[
      { Icon: Coins, value: rows.reduce((sum, { row }) => sum + (row?.totalPoints ?? 0), 0), label: "Punkte insgesamt" },
      { Icon: CalendarDays, value: rows.reduce((sum, { row }) => sum + (row?.attendance ?? 0), 0), label: "Teilnahmen" },
    ]} />
    <ul className="yd-years-ledger">{rows.map(({ season, row, published }) => <li key={season}>
      <Link to={`/profil/${season}`}><strong>{season}</strong>
        <span>{row ? `${row.totalPoints} Punkte · ${published ? `Rang ${row.rank}` : "Unveröffentlicht"}` : "Nicht gewertet"}</span>
        <ChevronRight size={17} aria-hidden="true" />
      </Link>
    </li>)}</ul>
  </Card>;
}
