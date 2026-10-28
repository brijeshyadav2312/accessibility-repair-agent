import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Accessibility Repair Agent",
  description:
    "Run WCAG A, AA, or AAA audits with Playwright and axe-core, then review rule-grouped findings with fix guidance.",
  applicationName: "Accessibility Repair Agent",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/logo.webp", type: "image/webp" },
    ],
    shortcut: "/favicon.png",
    apple: "/apple-icon.png",
  },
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
  themeColor: "#0a1f26",
  colorScheme: "light",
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
