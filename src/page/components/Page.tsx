import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

export function Page({
  id,
  title,
  lead,
  back,
  side,
  className,
  lang,
  crumb,
  end,
  children,
}: {
  id?: string;
  lang?: string;
  title: string;
  lead?: ReactNode;
  back?: { readonly href: string; readonly label: string };
  crumb?: ReactNode;
  end?: ReactNode;
  side?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const surface = ref.current?.closest(".smain");
    if (surface) surface.scrollTo?.(0, 0);
    else window.scrollTo?.(0, 0);
  }, [title]);
  return (
    <div ref={ref} id={id} lang={lang} className={["yc-pg", className].filter(Boolean).join(" ")}>
      <header className="yc-pg-head" data-line={crumb || end ? "" : undefined}>
        {back ? <Back href={back.href} label={back.label} /> : crumb}
        <h1 className="yc-pg-title" tabIndex={-1}>
          {title}
          {/[.?!]$/.test(title) ? null : <span aria-hidden="true">.</span>}
        </h1>
        {end ? <div className="yc-pg-end">{end}</div> : null}
        {lead ? <p className="yc-pg-lead">{lead}</p> : null}
      </header>
      <div className="yc-pg-cols" data-side={side ? "" : undefined}>
        <div className="yc-pg-main">{children}</div>
        {side ? <div className="yc-pg-side">{side}</div> : null}
      </div>
    </div>
  );
}

export function Back({ href, label }: { href: string; label: string }) {
  return (
    <div className="s-crumb">
      <a className="s-back" href={href}><Mark svg={UI_ICON.back} />{label}</a>
    </div>
  );
}

export function Sheet({
  id,
  title,
  need = false,
  className,
  lang,
  children,
  as: Tag = "section",
}: {
  id?: string;
  title?: string;
  lang?: string;
  need?: boolean;
  className?: string;
  children: ReactNode;
  as?: "section" | "div";
}) {
  const titleId = useId();
  return (
    <Tag
      id={id}
      lang={lang}
      className={["yc-sheet", className].filter(Boolean).join(" ")}
      data-need={need || undefined}
      aria-labelledby={title && Tag === "section" ? titleId : undefined}
    >
      {title ? (
        <h2 id={titleId} className="yc-sheet-title">
          {title}
        </h2>
      ) : null}
      {children}
    </Tag>
  );
}

export function SheetRow({
  name,
  sub,
  end,
  className,
}: {
  name: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
  className?: string;
}) {
  return (
    <div className={["yc-sheet-row", className].filter(Boolean).join(" ")}>
      <div className="yc-sheet-text">
        <span className="yc-sheet-name">{name}</span>
        {sub ? <span className="yc-sheet-sub">{sub}</span> : null}
      </div>
      {end}
    </div>
  );
}
