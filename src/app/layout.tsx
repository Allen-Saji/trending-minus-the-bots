import type { Metadata } from "next";
import { Anton, Manrope, Geist_Mono } from "next/font/google";
import "./globals.css";

const body = Manrope({ variable: "--body", subsets: ["latin"] });
const headline = Anton({ variable: "--headline", subsets: ["latin"], weight: "400" });
const mono = Geist_Mono({ variable: "--mono-face", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Trending, minus the bots | Solana DEX analytics",
  description: "Explore how wallet activity and swap routes can help separate organic demand from bot volume in trending Solana pools.",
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
