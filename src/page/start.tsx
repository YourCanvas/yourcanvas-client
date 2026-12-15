import { createRoot } from "react-dom/client";
import type { Place } from "../lib/connect.ts";
import { App } from "./App.tsx";
import { back } from "./back.ts";
import { Fault } from "./Fault.tsx";
import { startAppLinks } from "./mcp/app-link.ts";
import { followNoticeTaps } from "./notices.ts";
import "./styles/fonts.css";
import "./styles/shell.css";
import "./styles/page.css";
import "./styles/base.css";
import "./styles/motion.css";
import "./styles/intro.css";
import "@yourcanvas/protocol/view.css";
import "./styles/canvas.css";
import "./styles/ideas.css";
import "./styles/builder.css";
import "./styles/asked.css";
import "./styles/settings.css";
import "./styles/security.css";
import "./styles/sources.css";
import "./styles/screens.css";
import "./styles/flat.css";
import "./styles/open.css";
import "./styles/connect.css";
import "./styles/looks.css";
import "./styles/feedback.css";

// A WebKit before @starting-style (iOS before 17.5) gets the sheet's and the note's entrance as keyframes (motion.css).
if (!("CSSStartingStyleRule" in window)) document.documentElement.classList.add("m-no-starting-style");

startAppLinks();
followNoticeTaps();

(window as { ycBack?: () => boolean }).ycBack = back;

export const start = (place: Place) => createRoot(document.getElementById("root")!).render(<Fault><App place={place} /></Fault>);
