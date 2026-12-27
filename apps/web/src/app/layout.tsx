import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PwaRegistrar } from "../components/PwaRegistrar";
import "./globals.css";
import { StudioProvider } from "../context/StudioContext";
import { LanguageProvider } from "../context/LanguageContext";
import { AppShell } from "../components/AppShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const THEME_INIT_SCRIPT = `(function(){try{var k="arpegia-theme";var v=localStorage.getItem(k);var t=(v==="light"||v==="dark")?v:"dark";var r=document.documentElement;if(t==="dark"){r.classList.add("dark");r.classList.remove("light");r.setAttribute("data-theme","dark");r.style.colorScheme="dark";}else{r.classList.remove("dark");r.classList.add("light");r.setAttribute("data-theme","light");r.style.colorScheme="light";}var m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement("meta");m.name="theme-color";document.head.appendChild(m);}m.removeAttribute("media");m.content=t==="dark"?"#090B0E":"#F6F7F9";}catch(e){}})();`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090B0E",
};

export const metadata: Metadata = {
  applicationName: "Arpegia",
  title: {
    default: "Arpegia — Guitar Studio",
    template: "%s · Arpegia",
  },
  description:
    "Precision guitar studio for audio transcription, interactive tablature, 6-stem separation, live chord recognition, and chromatic tuning.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon.png", sizes: "64x64", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Arpegia",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
      data-theme="dark"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="h-dvh w-full max-w-full bg-canvas text-ink-primary selection:bg-emerald-500/25 selection:text-emerald-700 dark:selection:text-emerald-200 antialiased overscroll-none overflow-hidden">
        <PwaRegistrar />
        <LanguageProvider>
          <StudioProvider>
            <AppShell>{children}</AppShell>
          </StudioProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
