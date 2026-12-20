import "@fontsource-variable/inter";
import "./globals.css";

export const metadata = {
  title: "AI Organiser",
  description: "Summarise messy notes and organise their action items.",
};

export default function Layout({ children }) {
  return <html lang="en-ZA"><body>{children}</body></html>;
}
