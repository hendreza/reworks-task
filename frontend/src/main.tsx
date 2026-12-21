import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Digest from "./digest";
import "./tokens.css";
import "./app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Digest />
  </StrictMode>,
);
