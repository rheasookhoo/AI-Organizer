import "@fontsource-variable/inter";
import "@fontsource/instrument-serif/latin-400.css";
import "./globals.css";

export const metadata = {
  title: "AI Organiser",
  description: "Summarise messy notes and organise their action items.",
};

export default function Layout({ children }) {
  // Browser extensions can add attributes to the document element before hydration.
  return <html lang="en-ZA" suppressHydrationWarning><body>{children}</body></html>;
}
