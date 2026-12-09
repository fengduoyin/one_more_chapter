/** Helpers for the pywebview portable shell (custom title-bar controls). */

function getApi() {
  return window.pywebview?.api ?? null;
}

export function isDesktopShellReady() {
  return Boolean(getApi());
}

export function subscribeDesktopShellReady(onReady) {
  if (isDesktopShellReady()) {
    onReady();
    return () => {};
  }

  function handleReady() {
    onReady();
  }

  window.addEventListener("pywebviewready", handleReady);
  return () => window.removeEventListener("pywebviewready", handleReady);
}

export function subscribeWindowMaximized(onChange) {
  function handleState(event) {
    onChange(Boolean(event?.detail?.maximized));
  }

  window.addEventListener("omc-window-state", handleState);
  return () => window.removeEventListener("omc-window-state", handleState);
}

export async function readWindowMaximized() {
  const api = getApi();
  if (!api?.is_maximized) return false;
  try {
    return Boolean(await api.is_maximized());
  } catch {
    return false;
  }
}

export async function minimizeWindow() {
  const api = getApi();
  if (!api?.minimize) return;
  await api.minimize();
}

export async function toggleMaximizeWindow() {
  const api = getApi();
  if (!api?.toggle_maximize) return false;
  try {
    return Boolean(await api.toggle_maximize());
  } catch {
    return false;
  }
}

export async function closeWindow() {
  const api = getApi();
  if (!api?.close) return;
  await api.close();
}
