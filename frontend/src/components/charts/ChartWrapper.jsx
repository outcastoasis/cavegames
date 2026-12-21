import ContentStage from "../ui/ContentStage";
import Card from "../ui/Card";
import ChartPlaceholder from "./ChartPlaceholder";
import "../../styles/components/ChartWrapper.css";

export default function ChartWrapper({ title, children }) {
  return (
    <Card as="section" className="chart-card" padding="md">
      {title && <h3 className="chart-title">{title}</h3>}
      <div className="chart-inner">
        <ContentStage mode="region" initialOnly={false} fallback={<ChartPlaceholder text="Diagramm wird geladen …" />}>
          {children}
        </ContentStage>
      </div>
    </Card>
  );
}
