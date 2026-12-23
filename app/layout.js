import "@fontsource-variable/inter";
import "./globals.css";

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f1f1f1",
};

export const metadata = {
  title: "AI Organiser",
  description: "Summarise messy notes and organise their action items.",
};

export default function Layout({ children }) {
  // Browser extensions can add attributes to the document element before hydration.
  return <html lang="en-ZA" suppressHydrationWarning><body>{children}</body></html>;
}
