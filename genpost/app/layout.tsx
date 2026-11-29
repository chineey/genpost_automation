import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: {
    default: "Genpost — AI X Post Scheduler & Reply Growth Engine",
    template: "%s | Genpost",
  },
  description:
    "Generate and schedule X posts in your voice, plus discover high-engagement posts in your niche to reply and grow impressions.",
  keywords: ["X scheduler", "Twitter scheduler", "AI post generator", "X reply generator", "impression farming", "social media automation", "X automation"],
  authors: [{ name: "Genpost" }],
  openGraph: {
    title: "Genpost — AI X Post Scheduler & Reply Growth Engine",
    description: "Generate and schedule X posts in your voice, plus find high-engagement posts to reply and grow impressions.",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Genpost — AI X Post Scheduler & Reply Growth Engine",
    description: "Generate and schedule X posts in your voice, plus find high-engagement posts to reply and grow impressions.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Figtree:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
