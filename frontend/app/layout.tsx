import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Pathify — Opportunity Intelligence by Pathfinder Labs",
    template: "%s · Pathify",
  },
  description: "Find jobs, fellowships, hackathons and funding matched to your skills — from trusted sources, scored for you. African-first, globally connected.",
  applicationName: "Pathify",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="antialiased">
      <body className="min-h-screen flex flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        {children}
      </body>
    </html>
  );
}
