"use client";

import { useEffect, useState } from "react";
import styles from "@/app/(site)/page.module.css";

// Order follows the page, so "the last section whose top has passed the
// header" is always the one being read.
const LINKS = [
  { id: "compliance", label: "Комплаенс" },
  { id: "motivation", label: "Мотивация" },
  { id: "treatment", label: "Лечение" },
  { id: "doctor", label: "Врачу" },
  { id: "faq", label: "Вопросы" },
];

// Header is 64px; a section counts as current once its top is a bit below it.
const OFFSET = 120;

export default function NavLinks() {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      for (const { id } of LINKS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= OFFSET) current = id;
      }
      // At the very bottom the last section may never reach the offset.
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) current = LINKS[LINKS.length - 1].id;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav className={styles.navLinks}>
      {LINKS.map(({ id, label }) => (
        <a
          key={id}
          href={`#${id}`}
          className={active === id ? styles.navLinkActive : undefined}
          aria-current={active === id ? "location" : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
