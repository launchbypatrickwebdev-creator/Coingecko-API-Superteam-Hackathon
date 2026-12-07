import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jasnyx Market Integrity Agent",
  description: "Evidence-led Solana asset and market integrity research.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
