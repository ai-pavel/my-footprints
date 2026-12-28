/* Offline support: registers sw.js on the published site. Not on the local
   server, so edits there show up at once. */
if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("service worker:", e));
}
