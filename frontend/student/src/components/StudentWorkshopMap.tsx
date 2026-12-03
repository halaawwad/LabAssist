import { useEffect, useState } from "react";
import { WorkshopMapViewer } from "../../../../shared/web/WorkshopMapViewer";

export function StudentWorkshopMap() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("labassist:workshop-map", show);
    return () => window.removeEventListener("labassist:workshop-map", show);
  }, []);
  return open ? <WorkshopMapViewer env={import.meta.env} onClose={() => setOpen(false)} /> : null;
}
