import type { AppProps } from "next/app";
import Head from "next/head";
import "@fontsource-variable/inter/index.css";
import "@rrweb/replay/dist/style.css";
import "../style.css";
export default function App({ Component, pageProps }: AppProps) {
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
