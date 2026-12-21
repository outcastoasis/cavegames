import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Route, Routes } from "react-router-dom";
import Demo from "./Demo";
import "../../styles/foundations/tokens.css";
import "../../styles/foundations/base.css";
import "../../styles/components/Form.css";
import "./demo.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/:view?/:selection?" element={<Demo />} />
        <Route path="*" element={<Demo />} />
      </Routes>
    </HashRouter>
  </StrictMode>,
);
