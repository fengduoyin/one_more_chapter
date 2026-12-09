import React, { useEffect, useState } from "react";
import {
  closeWindow,
  minimizeWindow,
  readWindowMaximized,
  subscribeDesktopShellReady,
  subscribeWindowMaximized,
  toggleMaximizeWindow
} from "../desktopWindow.js";
import { useLocale } from "../i18n/LocaleContext.jsx";

function MinimizeIcon() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M2 6h8" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function MaximizeIcon() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <rect
        x="2.25"
        y="2.25"
        width="7.5"
        height="7.5"
        rx="0.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path
        d="M4 3.25h4.5A.75.75 0 0 1 9.25 4v4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <rect
        x="2.25"
        y="4.25"
        width="5.5"
        height="5.5"
        rx="0.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path
        d="M3 3l6 6M9 3L3 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function DesktopTitleBar() {
  const { t } = useLocale();
  const [visible, setVisible] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const unsubscribeReady = subscribeDesktopShellReady(() => {
      document.documentElement.classList.add("is-desktop-shell");
      setVisible(true);
      readWindowMaximized().then(setMaximized).catch(() => {});
    });
    const unsubscribeState = subscribeWindowMaximized(setMaximized);
    return () => {
      document.documentElement.classList.remove("is-desktop-shell");
      unsubscribeReady();
      unsubscribeState();
    };
  }, []);

  if (!visible) return null;

  return (
    <div className="desktopTitleBar">
      <div
        className="desktopTitleBarDrag pywebview-drag-region"
        onDoubleClick={() => {
          toggleMaximizeWindow()
            .then(setMaximized)
            .catch(() => {});
        }}
      />
      <div className="windowControls" role="group" aria-label={t("window.controls")}>
        <button
          type="button"
          className="windowControlBtn"
          onClick={() => {
            minimizeWindow().catch(() => {});
          }}
          aria-label={t("window.minimize")}
          title={t("window.minimize")}
        >
          <MinimizeIcon />
        </button>
        <button
          type="button"
          className="windowControlBtn"
          onClick={() => {
            toggleMaximizeWindow()
              .then(setMaximized)
              .catch(() => {});
          }}
          aria-label={maximized ? t("window.restore") : t("window.maximize")}
          title={maximized ? t("window.restore") : t("window.maximize")}
        >
          {maximized ? <RestoreIcon /> : <MaximizeIcon />}
        </button>
        <button
          type="button"
          className="windowControlBtn windowControlBtnClose"
          onClick={() => {
            closeWindow().catch(() => {});
          }}
          aria-label={t("window.close")}
          title={t("window.close")}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
