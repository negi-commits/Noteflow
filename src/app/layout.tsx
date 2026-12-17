import type { Metadata, Viewport } from "next";
import "./globals.css";
import MobileShell from "@/components/MobileShell";
import DraftRecovery from "@/components/DraftRecovery";

export const metadata: Metadata = {
  title: "NoteFlow | AI Meeting Notes",
  description: "Record meetings, transcribe with AI, review points and never miss a reminder.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "NoteFlow",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#2563eb",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <MobileShell>
          <DraftRecovery />
          {children}
        </MobileShell>
      </body>
    </html>
  );
}
