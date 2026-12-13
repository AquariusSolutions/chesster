import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import type { PropsWithChildren } from "react";

/**
 * Registers the service worker, then hands it the files this page loaded
 * before the worker was in control, so the app shell is cached on the first visit.
 * Only in production builds (`expo export`), so `expo start --web` never
 * serves stale bundles from the cache.
 */
const registerServiceWorker = `
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").then(function () {
      return navigator.serviceWorker.ready;
    }).then(function (registration) {
      var urls = [location.pathname].concat(
        performance.getEntriesByType("resource").map(function (entry) { return entry.name; })
      );
      if (registration.active) registration.active.postMessage({ type: "CACHE_URLS", urls: urls });
    }).catch(function (error) {
      console.warn("Service worker registration failed", error);
    });
  });
}
`;

/**
 * Web only: the root HTML document for every statically rendered page.
 * `headNodes` / `bodyNodes` carry the app's CSS and JS bundles; leaving them
 * out exports pages that never boot (a blank screen).
 */
export default function Root({ children }: PropsWithChildren) {
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta
          name="description"
          content="Play chess against the computer or friends online, review your games and climb the scoreboard."
        />
        <meta name="theme-color" content="#0b0c0f" />
        <meta property="og:title" content="Chesster" />
        <meta property="og:description" content="Play chess online with friends, by Aquarius Solutions." />
        {/* PWA: installable app (public/manifest.json) with an offline app shell (public/sw.js). */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Chesster" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black" />
        {process.env.NODE_ENV === "production" && (
          <script dangerouslySetInnerHTML={{ __html: registerServiceWorker }} />
        )}
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
