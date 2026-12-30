import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { classes } from "@engine";
import { Storefront } from "./Storefront";

const root = createRoot(document.getElementById("root")!);
const render = (c: typeof classes) =>
  root.render(
    <StrictMode>
      <Storefront c={c} />
    </StrictMode>,
  );

render(classes);
// The classes come in through here, so without this a style edit reloads the page.
import.meta.hot?.accept("@engine", (engine) => engine && render(engine.classes as typeof classes));
