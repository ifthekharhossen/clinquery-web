import { createContext, useContext, useState, ReactNode } from "react";
const Ctx = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(Ctx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState("");
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  return <Ctx.Provider value={show}>{children}{msg && <div role="status" className="fixed bottom-4 right-4 z-50 card border-cyan/60">{msg}</div>}</Ctx.Provider>;
}
