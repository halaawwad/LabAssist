import { normalizeCircuitInput } from "../../src/project-work/circuit-input";
const models = [
  {
    id: "board",
    version: 1,
    pins: [
      { index: 0, name: "SIGNAL" },
      { index: 1, name: "GND" },
    ],
  },
];
const tx = { $queryRaw: async () => models } as never;
const part = { id: "part", type: "board", x: 0, z: 1, rot: 0 };
const wire = {
  id: "wire",
  from: { partId: "part", pin: 0 },
  to: { partId: "part", pin: 1 },
  color: "#123456",
  type: "power",
  gauge: 22,
};
it("adds authoritative pin names without modifying the caller graph", async () => {
  const raw = {
    parts: [{ ...part, voltage: 0, resistance: 220, enabled: false }],
    wires: [{ ...wire, ctrl: [1, 2] }],
  };
  const result = (await normalizeCircuitInput(tx, raw)) as any;
  expect(result.wires[0].from.pinName).toBe("SIGNAL");
  expect(raw.wires[0]!.from).not.toHaveProperty("pinName");
});
it("accepts empty drafts and optional default connector fields", async () => {
  await expect(normalizeCircuitInput(tx, { parts: [], wires: [] })).resolves.toEqual({
    parts: [],
    wires: [],
  });
  await expect(
    normalizeCircuitInput(tx, {
      parts: [part],
      wires: [{ id: "w", from: wire.from, to: wire.to, color: "#FFFFFF" }],
    }),
  ).resolves.toBeTruthy();
});
const bad: any[] = [
  {},
  { parts: [], wires: {} },
  { parts: new Array(1001).fill(null), wires: [] },
  { parts: [], wires: new Array(5001).fill(null) },
  ...[
    null,
    { ...part, id: "" },
    { ...part, x: NaN },
    { ...part, z: Infinity },
    { ...part, x: 100001 },
    { ...part, rot: 4 },
    { ...part, type: "unknown" },
    { ...part, modelVersion: 9 },
    { ...part, enabled: "yes" },
    { ...part, resistance: -1 },
    { ...part, voltage: null },
  ].map((p) => ({ parts: [p], wires: [] })),
  { parts: [part, part], wires: [] },
  ...[
    null,
    { ...wire, id: "" },
    { ...wire, color: "red" },
    { ...wire, type: "unknown" },
    { ...wire, gauge: 99 },
    { ...wire, ctrl: [1] },
    { ...wire, ctrl: [1, NaN] },
    { ...wire, from: null },
    { ...wire, from: { partId: "part", pin: 0.5 } },
    { ...wire, from: { partId: "part", pin: -1 } },
    { ...wire, from: { partId: "missing", pin: 0 } },
    { ...wire, from: { partId: "part", pin: 9 } },
    { ...wire, from: { partId: "part", pin: 0, pinName: "GND" } },
    { ...wire, to: wire.from },
  ].map((w) => ({ parts: [part], wires: [w] })),
  { parts: [part], wires: [wire, wire] },
];
it.each(bad)("rejects invalid geometry, settings or endpoint data (%#)", async (data) => {
  await expect(normalizeCircuitInput(tx, data)).rejects.toMatchObject({ status: 400 });
});

it('reports storage outages as unavailable rather than blaming the circuit input',async()=>{const {CircuitsService}=await import('../../src/project-work/circuits.controller');const service=new CircuitsService({$transaction:async()=>{throw {code:'P1001'};}} as never);await expect(service.command({id:'actor',role:'STUDENT'} as never,{action:'create',name:'Safe'})).rejects.toMatchObject({status:503});});
it('does not expose unexpected storage exception details',async()=>{const {CircuitsService}=await import('../../src/project-work/circuits.controller');const service=new CircuitsService({$transaction:async()=>{throw new Error('sensitive internal database detail');}} as never);await expect(service.command({id:'actor',role:'STUDENT'} as never,{action:'create',name:'Safe'})).rejects.toMatchObject({status:500,message:expect.not.stringContaining('sensitive')});});
