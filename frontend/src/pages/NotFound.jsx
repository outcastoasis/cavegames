import PageProblem from "../components/ui/PageProblem";

export default function NotFound({ standalone = false }) {
  return <PageProblem status={404} standalone={standalone} />;
}
