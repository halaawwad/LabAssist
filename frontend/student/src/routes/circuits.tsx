import { createFileRoute } from "@tanstack/react-router";
import { MyCircuits } from "@/components/lab/MyCircuits";
export const Route = createFileRoute("/circuits")({
  ssr: false,
  component: MyCircuits,
  head: () => ({ meta: [{ title: "My Circuits | LabAssist" }] }),
});
