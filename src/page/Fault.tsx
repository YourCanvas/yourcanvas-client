import { Component, type ReactNode } from "react";
import { chosenLanguage } from "./intro/language.ts";
import { BtnLabel } from "./intro/parts.tsx";
import { Mark } from "./intro/placeholders.tsx";
import { DEFAULT_WALL, Wall } from "./intro/wall.tsx";
import { WORDS } from "./intro/words.ts";
import { LOGO } from "./shell/icons.ts";
import { solidOf, useSurface } from "./shell/look.ts";

export class Fault extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <FaultCard /> : this.props.children;
  }
}

function FaultCard() {
  const w = WORDS[chosenLanguage(localStorage, navigator.languages)].fault;
  const light = solidOf(useSurface()) === "paper";
  return (
    <div className="intro yc-base" data-step="fault" data-cards={light ? "light" : undefined}>
      <Wall choice={DEFAULT_WALL} soft first={false} />
      <header className="top">
        <span className="yc-logo" role="img" aria-label="Your Canvas"><Mark svg={LOGO} /><span aria-hidden="true">Your <b>Canvas</b></span></span>
      </header>
      <main className="pair-step">
        <section className="pairing solid-card yc-trusted" role="alert" aria-labelledby="fault-title">
          <h1 id="fault-title">{w.title}</h1>
          <p className="pair-lead">{w.body}</p>
          <button type="button" className="yc-btn yc-btn--light" onClick={() => location.reload()}><BtnLabel>{w.reload}</BtnLabel></button>
        </section>
      </main>
    </div>
  );
}
