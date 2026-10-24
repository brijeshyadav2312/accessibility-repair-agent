import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Accessibility Repair Agent",
  description:
    "Reviewable, evidence-led accessibility scans powered by Playwright and axe-core.",
  openGraph: {
    title: "Accessibility Repair Agent",
    description:
      "Find barriers. Understand them. Repair with confidence. Powered by Playwright + axe-core.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Accessibility Repair Agent",
    description: "Evidence-led accessibility scans powered by Playwright and axe-core.",
  },
  robots: {
    index: false,
    follow: false,
  },
};

// Viewport is exported separately in Next.js 15+
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
