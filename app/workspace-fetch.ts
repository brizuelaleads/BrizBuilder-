// All CRM requests in the demo stay in this document, including provider panels.
type Handler = (url: string, init?: RequestInit) => Promise<Response>;
let demo: Handler | undefined;

export function mountDemo(handler: Handler) {
  demo = handler;
  return () => {
    if (demo === handler) demo = undefined;
  };
}

export const workspaceFetch: Handler = (url, init) => {
  if (demo) return demo(url, init);
  if (
    typeof window !== "undefined" &&
    /\/dashboard\/demo\/?$/.test(window.location.pathname)
  )
    return Promise.reject(new Error("Demo workspace is loading."));
  return fetch(url, init);
};
