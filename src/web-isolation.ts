// GitHub Pages does not send the isolation headers. Reload once after our scoped worker takes control.
export async function prepareIsolation() {
  const url = new URL(location.href);
  const reloadMarker = "_mudsh_isolation";
  if (url.searchParams.has(reloadMarker)) {
    url.searchParams.delete(reloadMarker);
    history.replaceState(history.state,"",url.href);
    return false;
  }
  if (crossOriginIsolated || !isSecureContext || window.top !== window || !navigator.serviceWorker) return false;

  const worker = navigator.serviceWorker;
  const script = new URL("./isolation-worker.js",import.meta.url);
  const controlled = await new Promise<boolean>(resolve => {
    const timeout = window.setTimeout(() => finish(false),4000);
    function finish(ready: boolean) {
      clearTimeout(timeout);
      worker.removeEventListener("controllerchange",checkController);
      resolve(ready);
    }
    function checkController() {
      if (worker.controller?.scriptURL === script.href) finish(true);
    }
    worker.addEventListener("controllerchange",checkController);
    void worker.register(script,{updateViaCache:"none"}).then(checkController,() => finish(false));
    checkController();
  });
  if (!controlled) return false;
  url.searchParams.set(reloadMarker,"1");
  location.replace(url.href);
  return true;
}
