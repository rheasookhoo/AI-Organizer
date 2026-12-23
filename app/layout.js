import "@fontsource-variable/inter";
import "./globals.css";

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  colorScheme: "light dark",
  themeColor: [
    { media:"(prefers-color-scheme: light)", color:"#f1f1f1" },
    { media:"(prefers-color-scheme: dark)", color:"#151515" },
  ],
};

export const metadata = {
  title: "AI Organiser",
  description: "Summarise messy notes and organise their action items.",
};

export default function Layout({ children }) {
  // Browser extensions can add attributes to the document element before hydration.
  return <html lang="en-ZA" suppressHydrationWarning><body>{children}</body></html>;
}
