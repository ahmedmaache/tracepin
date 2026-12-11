import type { GetServerSideProps } from "next";
import type { Detail } from "../../model";
import { ReportDetail, Logo } from "../../dashboard";
export const getServerSideProps: GetServerSideProps = async ({
  params,
  res,
}) => {
  const key = String(params?.key);
  if (!/^[\w-]+(?:\.(?:md|json))?$/.test(key)) return { notFound: true };
  const r = await fetch(process.env.API_BASE_URL + "/share/" + key);
  if (!r.ok) return { notFound: true };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (key.includes(".")) {
    res.setHeader(
      "Content-Type",
      key.endsWith(".md") ? "text/markdown; charset=utf-8" : "application/json",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(await r.text());
    return { props: {} };
  }
  return { props: { report: await r.json(), slug: key } };
};
export default function Share({
  report,
  slug,
}: {
  report: Detail;
  slug: string;
}) {
  return (
    <>
      <header className="top">
        <Logo />
        <div className="grow" />
        Shared report
        <a className="btn" href={"/share/" + slug + ".md"}>
          Markdown
        </a>
        <a className="btn" href={"/share/" + slug + ".json"}>
          JSON
        </a>
      </header>
      <main className="shared">
        <ReportDetail report={report} />
      </main>
    </>
  );
}
