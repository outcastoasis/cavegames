import { useMemo } from "react";
import YearPresentation from "../../components/yearResults/YearPresentation";
import { players } from "./data";

export default function Presentation({ results, ...props }) {
  const presentation = useMemo(() => ({
    counts: results.counts,
    leaderboard: results.leaderboard.map((row) => ({
      ...row, name: players[row.userId].displayName, eveningsAttended: row.attendance,
    })),
    awards: results.awards.map((award) => ({
      ...award, recipients: award.userIds.map((userId) => ({ name: players[userId].displayName })),
    })),
  }), [results]);
  return <YearPresentation results={presentation} {...props} />;
}
