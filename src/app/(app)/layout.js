import Sidebar from "@/components/Sidebar";
import MindsetGate from "@/components/MindsetGate";

export default function AppLayout({ children }) {
  return (
    <MindsetGate>
      <Sidebar />
      <div className="ml-[150px] md:ml-[220px]">{children}</div>
    </MindsetGate>
  );
}