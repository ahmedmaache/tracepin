import { useEffect } from "react";
import type { AppProps } from "next/app";
import Head from "next/head";
import "@fontsource-variable/inter/index.css";
import "@rrweb/replay/dist/style.css";
import "../style.css";

function isExtensionMetaMaskError(message: string, source: string) {
  return (
    source.includes("chrome-extension://") &&
    message.includes("Failed to connect to MetaMask")
  );
}

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const source = event.filename || event.error?.stack || "";
      const message = event.message || event.error?.message || "";
      if (isExtensionMetaMaskError(message, source)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const source = typeof reason?.stack === "string" ? reason.stack : "";
      const message =
        typeof reason?.message === "string"
          ? reason.message
          : String(reason ?? "");
      if (isExtensionMetaMaskError(message, source)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection, true);
    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection, true);
    };
  }, []);

  return (
    <>
      <Head>
        <link rel="icon" href="/icon.svg" />
        <title>Tracepin · Reports</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
