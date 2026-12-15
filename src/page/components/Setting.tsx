import { type ReactNode, useId } from "react";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

export type Tone = "ok" | "bad" | "wait";

export function IconTile({ svg, tone }: { svg: string; tone?: Tone }) {
  return <span className="s-ico" data-tone={tone} aria-hidden="true"><Mark svg={svg} /></span>;
}

export function Chip({ tone, plain, children }: { tone?: Tone; plain?: boolean; children: ReactNode }) {
  return <span className="s-chip" data-tone={tone} data-plain={plain || undefined}>{children}</span>;
}

export function Rows({ title, note, label, className, lang, bare, end, children }: { title?: string; note?: ReactNode; label?: string; className?: string; lang?: string; bare?: boolean; end?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className={["s-box", className].filter(Boolean).join(" ")} aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label} lang={lang}>
      {title && <h2 className="s-head"><span id={id}>{title}</span>{note && <small className="s-head-note">{note}</small>}</h2>}
      {end && <div className="s-head-end">{end}</div>}
      {bare ? children : <div className="s-rows">{children}</div>}
    </section>
  );
}

export function SRow({ icon, tile, tone, name, chip, sub, wrong, end, nameId, subId, className, dim }: {
  icon?: string;
  tile?: ReactNode;
  tone?: Tone; name: ReactNode; chip?: ReactNode; sub?: ReactNode; wrong?: boolean; end?: ReactNode;
  nameId?: string; subId?: string; className?: string; dim?: boolean;
}) {
  return (
    <div className={["s-row", className].filter(Boolean).join(" ")} data-dim={dim || undefined}>
      {tile ?? (icon && <IconTile svg={icon} tone={tone} />)}
      <div className="s-txt">
        <span className="s-name"><span id={nameId}>{name}</span>{chip}</span>
        {sub ? <span className={`s-sub${wrong ? " wrong" : ""}`} id={subId}>{sub}</span> : null}
      </div>
      {end !== undefined && end !== null && end !== false && <div className="s-end">{end}</div>}
    </div>
  );
}

export function OpenRow({ icon, tile, tone, name, chip, sub, wrong, end, href, newTab, onOpen, expanded, controls, nameId, dim, className }: {
  icon?: string;
  tile?: ReactNode;
  tone?: Tone; name: ReactNode; chip?: ReactNode; sub?: ReactNode; wrong?: boolean; end?: ReactNode;
  href?: string;
  newTab?: string;
  onOpen?: () => void; expanded?: boolean; controls?: string; nameId?: string; dim?: boolean; className?: string;
}) {
  const inner = <>
    {tile ?? (icon && <IconTile svg={icon} tone={tone} />)}
    <span className="s-txt">
      <span className="s-name"><span id={nameId}>{name}</span>{chip}</span>
      {sub ? <span className={`s-sub${wrong ? " wrong" : ""}`}>{sub}</span> : null}
    </span>
    {newTab && <span className="yc-sr-only"> ({newTab})</span>}
  </>;
  return (
    <div className={["s-row s-open-row", className].filter(Boolean).join(" ")} data-dim={dim || undefined}>
      {href
        ? <a className="s-open" href={href} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}>{inner}</a>
        : <button type="button" className="s-open" aria-expanded={expanded} aria-controls={controls} onClick={onOpen}>{inner}</button>}
      {end ? <div className="s-end">{end}</div> : null}
      <span className="s-chev" data-open={expanded || undefined} aria-hidden="true"><Mark svg={newTab ? UI_ICON.external : expanded === undefined ? UI_ICON.after : UI_ICON.down} /></span>
    </div>
  );
}

export function RowSwitch({ labelledBy, describedBy, label, checked, onChange, disabled }: {
  labelledBy?: string; describedBy?: string; label?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" className="yc-switch s-switch" aria-checked={checked} aria-labelledby={labelledBy} aria-label={label}
      aria-describedby={describedBy} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="yc-switch-track" aria-hidden="true"><span className="yc-switch-thumb" /></span>
    </button>
  );
}

export function StatusCard({ icon, tile, tone, title, chip, sub, end, className }: {
  icon?: string;
  tile?: ReactNode;
  tone?: Tone; title: ReactNode; chip?: ReactNode; sub?: ReactNode; end?: ReactNode; className?: string;
}) {
  return (
    <section className={["s-stat", className].filter(Boolean).join(" ")} data-tone={tone}>
      {tile ?? (icon && <IconTile svg={icon} tone={tone} />)}
      <div className="s-txt">
        <h2 className="s-stat-title"><span>{title}</span>{chip}</h2>
        {sub ? <p className="s-sub">{sub}</p> : null}
      </div>
      {end ? <div className="s-end">{end}</div> : null}
    </section>
  );
}

export function PictureChoice<V extends string>({ name, label, value, options, onPick, className }: {
  name: string; label: string; value: V | undefined; options: { value: V; label: string; picture: ReactNode }[];
  onPick: (v: V) => void; className?: string;
}) {
  return (
    <div className={["s-pics", className].filter(Boolean).join(" ")} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className="s-pic">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onPick(o.value)}
            onClick={() => value === o.value && onPick(o.value)} />
          <span className="s-pic-img" aria-hidden="true">{o.picture}</span>
          <span className="s-pic-name"><i className="s-dot" aria-hidden="true" />{o.label}</span>
        </label>
      ))}
    </div>
  );
}
