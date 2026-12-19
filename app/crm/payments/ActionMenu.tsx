"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import styles from "./Payments.module.css";

export type MenuItem =
  | { kind: "divider" }
  | { kind: "heading"; label: string }
  | {
      kind?: "action";
      label: string;
      /** Shown at the end of the row, such as how many match. */
      count?: number;
      href?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect?: () => void;
    };

/**
 * A button that opens a short list. The list is a native popover, so it sits
 * above tables, sticky headers and the drawer, and closes on Escape or a click
 * outside without any of them knowing about it.
 */
export function ActionMenu({
  label,
  items,
  className,
  disabled,
  children,
}: {
  label: string;
  items: MenuItem[];
  className?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = menu.current;
    if (!list) return;
    const close = () => list.matches(":popover-open") && list.hidePopover();
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, []);

  function open() {
    const button = trigger.current;
    const list = menu.current;
    if (!button || !list) return;
    list.showPopover();
    const at = button.getBoundingClientRect();
    const size = list.getBoundingClientRect();
    const below = at.bottom + 4 + size.height <= window.innerHeight - 8;
    list.style.top = `${Math.max(8, below ? at.bottom + 4 : at.top - size.height - 4)}px`;
    list.style.left = `${Math.min(Math.max(8, at.right - size.width), window.innerWidth - size.width - 8)}px`;
    list.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End", "Tab"].includes(event.key)) return;
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
    if (event.key === "Tab") return menu.current?.hidePopover();
    event.preventDefault();
    const at = options.indexOf(document.activeElement as HTMLElement);
    const to =
      event.key === "Home" ? 0
      : event.key === "End" ? options.length - 1
      : (at + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    options[to]?.focus();
  }

  return (
    <span className={styles.menuWrap} onClick={(event) => event.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={open}
      >
        {children}
      </button>
      <div ref={menu} popover="auto" role="menu" aria-label={label} className={styles.menu} onKeyDown={move}>
        {items.map((item, index) => {
          if (item.kind === "divider") return <hr key={index} />;
          if (item.kind === "heading") return <p key={index}>{item.label}</p>;
          const body = (
            <>
              <span>{item.label}</span>
              {item.checked ? <Check aria-hidden="true" /> : item.count != null ? <small>{item.count}</small> : null}
            </>
          );
          const shared = {
            className: `crm-plain ${item.danger ? styles.dangerItem : ""}`,
            tabIndex: -1,
            onClick: () => {
              menu.current?.hidePopover();
              item.onSelect?.();
            },
          };
          return item.href ? (
            <a key={item.label} {...shared} role="menuitem" href={item.href} {...(item.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
              {body}
            </a>
          ) : (
            <button
              key={item.label}
              {...shared}
              type="button"
              role={item.checked == null ? "menuitem" : "menuitemradio"}
              aria-checked={item.checked}
              disabled={item.disabled}
            >
              {body}
            </button>
          );
        })}
      </div>
    </span>
  );
}
