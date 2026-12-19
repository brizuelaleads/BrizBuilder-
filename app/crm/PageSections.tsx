import { useId, type ReactNode } from "react";
import frame from "./PageSections.module.css";

export { frame };

/** One part of a tab: its name, what it answers, then the cards that answer it. */
export function PageSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={frame.section} aria-labelledby={id}>
      <header className={frame.head}>
        <h2 id={id}>{title}</h2>
        <p>{description}</p>
        {action ? <div className={frame.action}>{action}</div> : null}
      </header>
      {children}
    </section>
  );
}
