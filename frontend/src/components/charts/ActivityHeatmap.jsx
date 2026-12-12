// src/components/charts/ActivityHeatmap.jsx

import "../../styles/components/ActivityHeatmap.css";

export default function ActivityHeatmap({ years, byYear, showYearLabel = true }) {
  if (!years?.length) return null;

  // Sortiere aufsteigend, damit Heatmap nach Jahr steigt
  const sortedYears = [...years].sort((a, b) => a - b);

  return (
    <div className="activity-heatmap">
      {sortedYears.map((year) => {
        const y = byYear[year];
        const total = y?.totalPossibleEvenings ?? 0;
        const attended = y?.eveningsAttended ?? 0;
        const knownTotal = total > 0 && total >= attended;
        const count = `${attended} ${attended === 1 ? "Teilnahme" : "Teilnahmen"}`;

        // Kacheln erzeugen: eine pro möglichem Abend
        const tiles = Array.from({ length: knownTotal ? total : 0 }).map((_, i) => {
          const isAttended = i < attended;
          return (
            <div
              key={i}
              className={`heatmap-tile ${isAttended ? "active" : "inactive"}`}
            />
          );
        });

        return (
          <div
            key={year}
            className="heatmap-year-block"
            role="img"
            aria-label={`${year}, ${knownTotal ? `${attended} von ${total} Abenden dabei` : count}`}
          >
            {showYearLabel && <div className="heatmap-year-label">{year}</div>}
            <div className="heatmap-row">{tiles}</div>
            <div className="heatmap-info">
              {knownTotal ? `${attended}/${total} Abende` : count}
            </div>
          </div>
        );
      })}
    </div>
  );
}
