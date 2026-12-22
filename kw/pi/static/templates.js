// Ready programs. Each is a normal wizard program: feeds and speeds stay "auto", so they follow the chosen material,
// the tools in the library and the lathe's power. The material listed is the one the template was tuned for.

export const TEMPLATES = [
  {
    id: 'shaft-thread', title: 'Stepped shaft with thread', material: 'c45', tags: ['turning', 'thread'],
    text: 'Ø16 journal with an M16 thread, Ø24 body, relief groove. The classic first part.',
    make: () => ({ stock: { d: 30, len: 60 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 16, z: 0, c: 1 }, { d: 16, z: 22 }, { d: 24, z: 22, c: 0.5 }, { d: 24, z: 48 }, { d: 30, z: 48 }] },
      { op: 'groove', tool: 'T3', p: { d: 16, dg: 13.4, z: 22, w: 2 } },
      { op: 'thread', tool: 'T4', p: { d: 16, p: 2, len: 19 } },
    ] }),
  },
  {
    id: 'pin-ss', title: 'Dowel pin, stainless', material: '304', tags: ['turning', 'part off'],
    text: 'Ø10 pin with chamfers, parted off. Steady feed: stainless must never rub.',
    make: () => ({ stock: { d: 12, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 10, z: 0, c: 0.5 }, { d: 10, z: 30 }, { d: 12, z: 30 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 12, z: 32 } },
    ] }),
  },
  {
    id: 'spacer-brass', title: 'Spacer / standoff', material: 'mosiadz', tags: ['turning', 'part off'],
    text: 'Short brass spacer with radius and chamfer. Zero-rake tools for brass.',
    make: () => ({ stock: { d: 20, len: 30 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 14, z: 0, r: 1 }, { d: 14, z: 6 }, { d: 18, z: 6, c: 0.5 }, { d: 18, z: 16 }, { d: 20, z: 16 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 20, z: 18 } },
    ] }),
  },
  {
    id: 'hex-bolt', title: 'Hex head bolt M6', material: 's235', tags: ['live tool', 'C axis', 'thread'],
    text: 'Hex AF10 milled with the live tool on Ø11 stock (corners stay slightly round), M6 thread, parted off.',
    make: () => ({ stock: { d: 11, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 6, z: 0, c: 0.5 }, { d: 6, z: 20 }, { d: 11, z: 20 }] },
      { op: 'thread', tool: 'T4', p: { d: 6, p: 1, len: 16 } },
      { op: 'flats', tool: 'T8', p: { d: 11, af: 10, n: 6, z0: 20, z1: 25 } },
      { op: 'cutoff', tool: 'T3', p: { d: 11, z: 27 } },
    ] }),
    needs: 'a 6 mm end mill in the live tool (ER11 takes up to 7 mm)',
  },
  {
    id: 'flange-holes', title: 'Flange with bolt circle', material: 'pa4', tags: ['live tool', 'C axis'],
    text: 'Aluminium flange: Ø60 face with 4 holes on Ø44, spigot Ø30.',
    make: () => ({ stock: { d: 62, len: 25 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 30, z: 0, c: 0.5 }, { d: 30, z: 6 }, { d: 60, z: 6, c: 0.5 }, { d: 60, z: 16 }, { d: 62, z: 16 }] },
      { op: 'drillFace', tool: 'T7', p: { pcd: 44, n: 4, depth: 10 } },
    ] }),
  },
  {
    id: 'keyed-shaft', title: 'Keyed motor shaft', material: 'c45', tags: ['live tool', 'C axis'],
    text: 'Ø20 shaft end with a closed 6 mm keyway, cut with a 6 mm end mill.',
    make: () => ({ stock: { d: 25, len: 60 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 20, z: 0, c: 0.8 }, { d: 20, z: 40 }, { d: 25, z: 40 }] },
      { op: 'keyway', tool: 'T8', p: { d: 20, z0: 6, z1: 30, t: 3.5 } },
    ] }),
    needs: 'an end mill as wide as the key',
  },
  {
    id: 'set-screw', title: 'Slotted set screw M6', material: 'mosiadz', tags: ['live tool', 'thread'],
    text: 'Brass grub screw: M6 thread, screwdriver slot milled across the face, chamfer, parted off.',
    make: () => ({ stock: { d: 8, len: 30 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 6, z: 0, c: 0.5 }, { d: 6, z: 12 }, { d: 8, z: 12 }] },
      { op: 'thread', tool: 'T4', p: { d: 6, p: 1, len: 11 } },
      { op: 'slotFace', tool: 'T6', p: { d: 6, depth: 1.2 } },
      { op: 'cutoff', tool: 'T3', p: { d: 8, z: 10 } },
    ] }),
  },
  {
    id: 'pom-knob', title: 'Knob with radii', material: 'pom', tags: ['turning'],
    text: 'POM knob with soft radii. Sharp tool, support long parts with the tailstock.',
    make: () => ({ stock: { d: 32, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 20, z: 0, r: 3 }, { d: 20, z: 12 }, { d: 26, z: 12, r: 1 }, { d: 26, z: 22 }, { d: 30, z: 22, r: 1 }, { d: 30, z: 30 }, { d: 32, z: 30 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 32, z: 32 } },
    ] }),
  },
  {
    id: 'cast-ring', title: 'Cast iron ring face-up', material: 'zeliwo', tags: ['turning'],
    text: 'Facing and OD clean-up of a cast iron blank. Dry, vacuum the dust.',
    make: () => ({ stock: { d: 80, len: 20 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1.5 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 76, z: 0, c: 1 }, { d: 76, z: 14 }, { d: 80, z: 14 }] },
    ] }),
  },
];

export function fromTemplate(t, materialId) {
  const p = t.make();
  return { name: t.id, title: t.title, material: materialId || t.material, kind: 'wizard', template: t.id, ...p };
}
