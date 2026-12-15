import type { Metadata } from "next";
import { Anton, Manrope, Geist_Mono } from "next/font/google";
import "./globals.css";

const body = Manrope({ variable: "--body", subsets: ["latin"] });
const headline = Anton({ variable: "--headline", subsets: ["latin"], weight: "400" });
const mono = Geist_Mono({ variable: "--mono-face", subsets: ["latin"] });

const title = "Trending, minus the bots | Solana DEX analytics";
const description = "Paste any Solana pool to see who is trading it, how, and how much of its volume looks real.";

export const metadata: Metadata = {
  metadataBase: new URL("https://trending-minus-the-bots.vercel.app"),
  title,
  description,
  openGraph: { type: "website", siteName: "Trending, minus the bots", title, description },
  twitter: { card: "summary_large_image" },
};

// Apply the saved palette before first paint, including when storage is blocked.
const initTheme = `(() => {
  let theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    const saved = localStorage.getItem("trending-theme");
    if (saved === "dark" || saved === "light") theme = saved;
  } catch {}
  document.documentElement.dataset.theme = theme;
})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning
      className={`${body.variable} ${headline.variable} ${mono.variable} antialiased`}>
      <head><script dangerouslySetInnerHTML={{ __html: initTheme }}/></head>
      <body>{children}</body>
    </html>
  );
}
