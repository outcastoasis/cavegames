// frontend/src/index.jsx

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/foundations/tokens.css";
import "./styles/foundations/base.css";
import "./styles/components/Form.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
