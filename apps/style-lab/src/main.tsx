import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { classes } from "@engine";
import { Storefront } from "./Storefront";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Storefront c={classes} />
  </StrictMode>,
);
