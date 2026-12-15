import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../../chrome";
import { PoolSearch } from "../../pool-search";
import { LiveReport } from "./live-report";
import "./report.css";

export const metadata: Metadata = {
  title: "Pool report | Trending, minus the bots",
  description: "Who is trading this Solana pool, and how much of its volume looks real.",
};

async function Report({ params }: Pick<PageProps<"/pool/[address]">, "params">) {
  const { address } = await params;
  return <LiveReport key={address} address={address}/>;
}

export default function PoolPage({ params }: PageProps<"/pool/[address]">) {
  return (
    <>
      <SiteHeader/>
      <main className="wrap report">
        <PoolSearch/>
        <Suspense><Report params={params}/></Suspense>
      </main>
      <SiteFooter/>
    </>
  );
}
