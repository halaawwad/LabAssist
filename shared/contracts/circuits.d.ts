export type ArchiveData = {
  parts: {
    id: string;
    type: string;
    x: number;
    z: number;
    rot: number;
    voltage?: number;
    resistance?: number;
    potentiometerPosition?: number; // 0 at END2, 1 at END1; unspecified remains unknown
    electricalVariant?: string;
  moduleSettings?: { regulatorEnabled?: boolean; relaySupplyJumper?: boolean };
  enabled?: boolean;
    modelVersion?: number;
  }[];
  wires: {
    id: string;
    from: { partId: string; pin: number; pinName?: string };
    to: { partId: string; pin: number; pinName?: string };
    color: string;
    type?: "jumper-mm" | "jumper-mf" | "jumper-fm" | "jumper-ff" | "power";
    gauge?: 18 | 20 | 22;
    ctrl?: [number, number] | undefined;
  }[];
};
export type ArchiveCircuit = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  termName: string;
  readOnly: true;
  demonstration: boolean;
  updated: number;
  data: ArchiveData;
  versions: { id: string; label: string; date: number; data: ArchiveData }[];
};
export type CircuitRecord = {
  id: string;
  name: string;
  ownerId: string;
  ownerName?: string;
  origin?: { versionId: string; title: string; ownerName: string } | null;
  termId?: string | null;
  projectId: string | null;
  projectName: string;
  termName: string | null;
  teamShared: boolean;
  readOnly: boolean;
  demonstration: boolean;
  revision: number;
  headVersion: string;
  retiredAt?: string | null;
  updated: number;
  data: ArchiveData;
  versions: { id: string; label: string; date: number; data: ArchiveData }[];
};
export type CircuitPublication = {
  id: string;
  title: string;
  versionId: string;
  copyMode: "VIEW" | "COPY";
  ownerId: string;
  ownerName: string;
  projectName: string | null;
  revision: number;
  active: boolean;
  archived: boolean;
  data: ArchiveData;
};
export type CircuitRequest = {
  id: string;
  publicationId: string;
  studentId: string;
  studentName: string;
  ownerId: string;
  title: string;
  status: "PENDING" | "APPROVED" | "DENIED";
  revision: number;
};
export type CircuitWorkspace = {
  actorId: string;
  circuits: CircuitRecord[];
  projects: { id: string; name: string; status: string; termName: string }[];
  publications: CircuitPublication[];
  requests: CircuitRequest[];
};
export type CircuitModel = {
  id: string;
  version: number;
  name: string;
  definition: Record<string, unknown>;
  pins: {
    name: string;
    index: number;
    kind: string;
    direction: string;
    connector: string;
    voltage: number | null;
  }[];
};
