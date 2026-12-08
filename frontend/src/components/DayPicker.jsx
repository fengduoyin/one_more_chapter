import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isoDate } from "../api.js";
import { daysInMonth, getMonthNames, parseIsoDate } from "../calendarUtils.js";
import { formatCalendarDayLabel, getWeekdayLabels } from "../i18n/format.js";
import { useLocale } from "../i18n/LocaleContext.jsx";

function weekdayMon0(year, month, day) {
  const js = new Date(year, month - 1, day).getDay();
  return (js + 6) % 7;
}

function shiftMonth(year, month, delta) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export default function DayPicker({ value, onChange, disabled = false }) {
  const { locale, t } = useLocale();
  const todayIso = useMemo(() => isoDate(new Date()), []);
  const selectedIso = value || todayIso;
  const selectedDate = useMemo(() => parseIsoDate(selectedIso), [selectedIso]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDate.getMonth() + 1);
  const [panelStyle, setPanelStyle] = useState(null);
  const rootRef = useRef(null);

  const monthNames = useMemo(() => getMonthNames(locale, "full"), [locale]);
  const weekLabels = useMemo(() => getWeekdayLabels(locale, "short"), [locale]);

  const cells = useMemo(() => {
    const dim = daysInMonth(viewYear, viewMonth);
    const offset = weekdayMon0(viewYear, viewMonth, 1);
    const out = [];
    for (let i = 0; i < 42; i++) {
      const day = i - offset + 1;
      if (day < 1 || day > dim) out.push(null);
      else out.push(day);
    }
    return out;
  }, [viewYear, viewMonth]);

  useLayoutEffect(() => {
    if (!open || !rootRef.current) {
      setPanelStyle(null);
      return;
    }

    function updatePosition() {
      const rect = rootRef.current.getBoundingClientRect();
      const panelWidth = 280;
      const gap = 8;
      let left = rect.left;
      let top = rect.bottom + gap;

      if (left + panelWidth > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - panelWidth - 12);
      }
      if (top + 320 > window.innerHeight - 12) {
        top = Math.max(12, rect.top - gap - 320);
      }

      setPanelStyle({ top, left });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    function onDocumentClick(event) {
      if (!rootRef.current?.contains(event.target) && !event.target.closest(".dayPickerPortal")) {
        setOpen(false);
      }
    }

    function onKeyDown(event) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onDocumentClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocumentClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setViewYear(selectedDate.getFullYear());
    setViewMonth(selectedDate.getMonth() + 1);
  }, [open, selectedDate]);

  function selectDay(day) {
    const iso = `${viewYear}-${String(viewMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    onChange?.(iso);
    setOpen(false);
  }

  function goMonth(delta) {
    const next = shiftMonth(viewYear, viewMonth, delta);
    setViewYear(next.year);
    setViewMonth(next.month);
  }

  const isTodaySelected = selectedIso === todayIso;
  const triggerText = isTodaySelected
    ? t("bookDetail.chooseDate")
    : formatCalendarDayLabel(selectedIso, locale, t);

  const panel =
    open && panelStyle ? (
      <div className="dayPickerPortal" style={panelStyle}>
        <div className="dayPickerPanel" role="dialog" aria-label={t("bookDetail.chooseDate")}>
          <div className="dayPickerMonthNav">
            <button
              type="button"
              className="dayPickerNavBtn"
              onClick={() => goMonth(-1)}
              aria-label={t("calendar.prevMonth")}
            >
              ‹
            </button>
            <div className="dayPickerMonthLabel">
              {monthNames[viewMonth - 1]} {viewYear}
            </div>
            <button
              type="button"
              className="dayPickerNavBtn"
              onClick={() => goMonth(1)}
              aria-label={t("calendar.nextMonth")}
            >
              ›
            </button>
          </div>

          <div className="dayPickerWeek">
            {weekLabels.map((label) => (
              <div key={label} className="dayPickerWeekday">
                {label}
              </div>
            ))}
          </div>

          <div className="dayPickerGrid">
            {cells.map((day, idx) => {
              if (!day) return <div key={idx} className="dayPickerCell dayPickerEmpty" />;
              const iso = `${viewYear}-${String(viewMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const isSelected = iso === selectedIso;
              const isToday = iso === todayIso;
              return (
                <button
                  key={idx}
                  type="button"
                  className={[
                    "dayPickerCell",
                    isToday ? "dayPickerToday" : "",
                    isSelected ? "dayPickerSelected" : ""
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => selectDay(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="dayPickerFooter">
            <button
              type="button"
              className="dayPickerTodayBtn"
              onClick={() => {
                onChange?.(todayIso);
                setOpen(false);
              }}
            >
              {t("calendar.today")}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div
      ref={rootRef}
      className={["dayPicker", open ? "dayPickerOpen" : ""].filter(Boolean).join(" ")}
    >
      <button
        type="button"
        className={
          isTodaySelected ? "btnSecondary dayPickerTrigger" : "btnSecondary dayPickerTrigger dayPickerTriggerActive"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        title={formatCalendarDayLabel(selectedIso, locale, t)}
      >
        {triggerText}
      </button>
      {panel ? createPortal(panel, document.body) : null}
    </div>
  );
}
