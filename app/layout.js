import "@fontsource-variable/inter";
import "./globals.css";

export const metadata = {
  title: "AI Organiser — Personal workspace",
  description: "Capture information, organise tasks and plan your day.",
};

export default function Layout({ children }) {
  return <html lang="en-ZA" suppressHydrationWarning><body>{children}</body></html>;
}
