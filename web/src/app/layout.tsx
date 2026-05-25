import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "../styles/globals.css";
import { TopNav } from "@/components/top-nav";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "StocksRUs",
  description: "Tiered-AI paper trading. Junior triages, senior decides, robot trades.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.variable} ${mono.variable} antialiased min-h-screen`}>
        <TopNav />
        <main className="container mx-auto py-6 px-4">{children}</main>
      </body>
    </html>
  );
}
