"use client";

import { useEffect, useState } from "react";

// True while the patient is typing on a phone: a text field has focus and the
// on-screen keyboard is (or is about to be) up. The bottom tab bar hides then,
// so it does not ride on top of the keyboard or cover the field.
//
// Focus alone is not enough: on Android the keyboard can be closed with the
// back button while the field keeps focus. So once the keyboard has been seen
// (the visible viewport shrank) and the viewport grows back, typing mode ends
// even if the field is still focused.

const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "tel", "url", "number", "password", ""]);

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

// The keyboard takes at least this share of the screen height.
const KEYBOARD_SHARE = 0.2;

export function useTypingMode(): boolean {
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    // Only touch devices get an on-screen keyboard over the tab bar.
    if (!window.matchMedia("(pointer: coarse)").matches) return;

    const vv = window.visualViewport;
    const height = () => vv?.height ?? window.innerHeight;
    let baseline = height();
    let focused = isTextField(document.activeElement);
    let keyboardOpen = false;
    let sawKeyboard = false;

    const update = () => setTyping(focused && (keyboardOpen || !sawKeyboard));

    const onFocusIn = (e: FocusEvent) => {
      const next = isTextField(e.target as Element);
      if (next && !focused) sawKeyboard = keyboardOpen;
      focused = next;
      update();
    };
    const onFocusOut = () => {
      // Focus moving between two fields fires focusout then focusin: check on
      // the next frame where focus actually landed.
      requestAnimationFrame(() => {
        focused = isTextField(document.activeElement);
        if (!focused) sawKeyboard = false;
        update();
      });
    };
    const onResize = () => {
      const h = height();
      if (!focused && h > baseline * (1 - KEYBOARD_SHARE)) {
        // Rotation or Telegram expanding the sheet: a new full height.
        baseline = h;
      } else if (h > baseline) {
        baseline = h;
      }
      keyboardOpen = h < baseline * (1 - KEYBOARD_SHARE);
      if (keyboardOpen) sawKeyboard = true;
      update();
    };

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    (vv ?? window).addEventListener("resize", onResize);
    update();
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      (vv ?? window).removeEventListener("resize", onResize);
    };
  }, []);

  return typing;
}
