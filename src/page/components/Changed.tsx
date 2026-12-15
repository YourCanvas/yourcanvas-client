import { type CSSProperties, type ReactNode, useRef } from "react";

export function Changed({ as: Tag = "span", value, className, style, quiet, children }: {
  as?: "span" | "b";
  quiet?: boolean;
  value: string | number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const first = useRef(value);
  const moved = useRef(false);
  if (first.current !== value) moved.current = true;
  const changed = moved.current;
  return <Tag key={value} className={[className, changed && "changed"].filter(Boolean).join(" ") || undefined} style={style} aria-hidden={quiet || undefined}>{children}</Tag>;
}
