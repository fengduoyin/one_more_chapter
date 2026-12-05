import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet } from "../api.js";

const DEBOUNCE_MS = 180;

export default function SuggestInput({
  field,
  value,
  onChange,
  className = "input",
  required = false,
  placeholder,
  disabled = false
}) {
  const listId = useId();
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const requestIdRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState(null);

  useEffect(() => {
    const query = value.trim();
    if (!query) {
      setSuggestions([]);
      setOpen(false);
      setActiveIndex(-1);
      return undefined;
    }

    const requestId = ++requestIdRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ field, q: query });
        const rows = await apiGet(`/api/books/suggest?${params}`);
        if (requestId !== requestIdRef.current) return;
        const next = Array.isArray(rows)
          ? rows.filter((item) => typeof item === "string" && item && item !== value)
          : [];
        setSuggestions(next);
        setActiveIndex(next.length ? 0 : -1);
        setOpen(next.length > 0 && document.activeElement === inputRef.current);
      } catch {
        if (requestId !== requestIdRef.current) return;
        setSuggestions([]);
        setOpen(false);
        setActiveIndex(-1);
      }
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [field, value]);

  useLayoutEffect(() => {
    if (!open || !rootRef.current || suggestions.length === 0) {
      setMenuStyle(null);
      return undefined;
    }

    function updatePosition() {
      const rect = rootRef.current.getBoundingClientRect();
      setMenuStyle({
        top: rect.bottom + 6,
        left: rect.left,
        width: rect.width
      });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, suggestions.length, value]);

  useEffect(() => {
    if (!open) return undefined;

    function onDocumentClick(event) {
      if (!rootRef.current?.contains(event.target) && !event.target.closest(".suggestMenuListPortal")) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onDocumentClick);
    return () => document.removeEventListener("mousedown", onDocumentClick);
  }, [open]);

  function pick(suggestion) {
    onChange(suggestion);
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function onKeyDown(event) {
    if (!open || suggestions.length === 0) {
      if (event.key === "Escape") setOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % suggestions.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current <= 0 ? suggestions.length - 1 : current - 1));
      return;
    }
    if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      pick(suggestions[activeIndex]);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  const menu =
    open && menuStyle && suggestions.length > 0 ? (
      <ul
        className="selectMenuList selectMenuListPortal suggestMenuListPortal"
        id={listId}
        role="listbox"
        style={menuStyle}
      >
        {suggestions.map((suggestion, index) => {
          const isActive = index === activeIndex;
          return (
            <li key={suggestion} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={isActive}
                className={["selectMenuOption", isActive ? "selectMenuOption--active" : ""]
                  .filter(Boolean)
                  .join(" ")}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(suggestion);
                }}
              >
                {suggestion}
              </button>
            </li>
          );
        })}
      </ul>
    ) : null;

  return (
    <div ref={rootRef} className="suggestInput">
      <input
        ref={inputRef}
        className={className}
        value={value}
        required={required}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {menu ? createPortal(menu, document.body) : null}
    </div>
  );
}
