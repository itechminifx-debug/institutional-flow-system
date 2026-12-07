import "./globals.css";
import Sidebar from "@/components/Sidebar";
import MindsetGate from "@/components/MindsetGate";

export const metadata = {
  title: "Institutional Flow System",
  description: "Trade with institutional intent",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );

  export default function AppLayout({ children }) {
  return (
    <MindsetGate>
      <Sidebar />
      <div className="ml-[150px] md:ml-[220px]">{children}</div>
    </MindsetGate>
  );

}