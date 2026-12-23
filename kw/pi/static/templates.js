// Ready programs. Each is a normal wizard program: feeds and speeds stay "auto", so they follow the chosen material,
// the tools in the library and the lathe's power. The material listed is the one the template was tuned for.

export const TEMPLATES = [
  {
    id: 'shaft-thread', title: 'Stepped shaft with thread', material: 'c45', tags: ['turn', 'thread'],
    text: 'Ø24 body, M16 thread that ends in an undercut. The classic first part.',
    // Ø15.8 before the M16 thread (prepDia): inside 6g (15.682 to 15.962). The undercut follows the pitch, the thread ends in its middle.
    make: () => ({ stock: { d: 30, len: 60 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 15.8, z: 0, c: 1.5 }, { d: 15.8, z: 28 }, { d: 24, z: 28, c: 0.5 }, { d: 24, z: 48 }, { d: 30, z: 48 }] },
      { op: 'undercut', tool: 'T3', p: { d: 16, p: 2, z: 28 } },
      { op: 'thread', tool: 'T4', p: { d: 16, p: 2 } },
    ] }),
  },
  {
    id: 'bush', title: 'Bush with a bored hole', material: 'braz', tags: ['drill', 'bore', 'part off'],
    text: 'Ø30 outside, Ø20 bored through, chamfers, parted off at 25 mm.',
    make: () => ({ stock: { d: 32, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 30, z: 0, c: 0.5 }, { d: 30, z: 29 }, { d: 32, z: 29 }] },
      { op: 'centredrill', tool: 'T20', p: {} },
      { op: 'drill', tool: 'T24', p: { z: 32 } },
      { op: 'bore', tool: 'T9', p: {}, points: [{ d: 20, z: 0, c: 0.5 }, { d: 20, z: 29 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 30, z: 25 } },
    ] }),
  },
  {
    id: 'taper-centre', title: 'Shaft held by the centre', material: 'c45', tags: ['turn', 'taper', 'centre'],
    text: 'Long shaft with a taper and radii: faced, centre drilled, then held by the live centre.',
    make: () => ({ stock: { d: 35, len: 160 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'centredrill', tool: 'T20', p: {} },
      { op: 'support', tool: 'T28', p: {} },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 28, z: 0, c: 0.8 }, { d: 28, z: 40, r: 0.6 }, { d: 30, z: 40, c: 0.3 }, { d: 34, z: 100 }, { d: 34, z: 145 }, { d: 35, z: 145 }] },
    ] }),
  },
  {
    id: 'standoff', title: 'Standoff, M8 inside', material: 'pa4', tags: ['drill', 'tap', 'part off'],
    text: 'Aluminium spacer Ø16 x 30 with a tapped M8 hole.',
    make: () => ({ stock: { d: 18, len: 45 }, ops: [
      { op: 'face', tool: 'T2', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 16, z: 0, c: 0.5 }, { d: 16, z: 34 }, { d: 18, z: 34 }] },
      { op: 'centredrill', tool: 'T20', p: {} },
      { op: 'drill', tool: 'T22', p: { z: 22 } },
      { op: 'tap', tool: 'T26', p: { z: 15 } },
      { op: 'cutoff', tool: 'T3', p: { d: 16, z: 30 } },
    ] }),
  },
  {
    id: 'pin-ss', title: 'Pin, stainless', material: '304', tags: ['turn', 'part off'],
    text: 'Ø10 pin with chamfers, parted off. Steady feed: stainless must never rub.',
    make: () => ({ stock: { d: 12, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 10, z: 0, c: 0.5 }, { d: 10, z: 30 }, { d: 12, z: 30 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 12, z: 30 } },
    ] }),
  },
  {
    id: 'spacer-brass', title: 'Spacer / standoff', material: 'mosiadz', tags: ['turn', 'part off'],
    text: 'Short brass spacer with radius and chamfer. Sharp tools.',
    make: () => ({ stock: { d: 20, len: 30 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 14, z: 0, r: 1 }, { d: 14, z: 6 }, { d: 18, z: 6, c: 0.5 }, { d: 18, z: 16 }, { d: 20, z: 16 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 20, z: 16 } },
    ] }),
  },
  {
    id: 'hex-bolt', title: 'Hex head bolt M6', material: 's235', tags: ['live tool', 'thread'],
    text: 'Hexagon 10 mm across the flats from a Ø11 bar, M6 thread, parted off.',
    make: () => ({ stock: { d: 11, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 5.9, z: 0, c: 0.5 }, { d: 5.9, z: 20 }, { d: 11, z: 20 }] },
      { op: 'undercut', tool: 'T3', p: { d: 6, p: 1, z: 20 } },
      { op: 'thread', tool: 'T4', p: { d: 6, p: 1 } },
      { op: 'flats', tool: 'T8', p: { d: 11, af: 10, n: 6, z0: 20, z1: 25 } },
      { op: 'cutoff', tool: 'T3', p: { d: 11, z: 25 } },
    ] }),
    needs: 'a 6 mm end mill in the live tool (ER11 takes up to 7 mm)',
  },
  {
    id: 'flange-holes', title: 'Flange with bolt circle', material: 'pa4', tags: ['live tool'],
    text: 'Aluminium flange: Ø60 face with 4 holes on Ø44, spigot Ø30.',
    make: () => ({ stock: { d: 62, len: 25 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 30, z: 0, c: 0.5 }, { d: 30, z: 6 }, { d: 60, z: 6, c: 0.5 }, { d: 60, z: 16 }, { d: 62, z: 16 }] },
      { op: 'drillFace', tool: 'T7', p: { pcd: 44, n: 4, depth: 10 } },
    ] }),
  },
  {
    id: 'keyed-shaft', title: 'Keyed motor shaft', material: 'c45', tags: ['live tool'],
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
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 5.9, z: 0, c: 0.5 }, { d: 5.9, z: 12 }, { d: 8, z: 12 }] },
      { op: 'thread', tool: 'T4', p: { d: 6, p: 1, len: 11 } },
      { op: 'slotFace', tool: 'T6', p: { d: 6, depth: 1.2 } },
      { op: 'cutoff', tool: 'T3', p: { d: 8, z: 10 } },
    ] }),
  },
  {
    id: 'pom-knob', title: 'Knob with radii', material: 'pom', tags: ['turn'],
    text: 'POM knob with soft radii. Sharp tool, support long parts with the tailstock.',
    make: () => ({ stock: { d: 32, len: 40 }, ops: [
      { op: 'face', tool: 'T1', p: { depth: 0.5 } },
      { op: 'contour', tool: 'T2', p: {}, points: [{ d: 20, z: 0, r: 3 }, { d: 20, z: 12 }, { d: 26, z: 12, r: 1 }, { d: 26, z: 22 }, { d: 30, z: 22, r: 1 }, { d: 30, z: 30 }, { d: 32, z: 30 }] },
      { op: 'cutoff', tool: 'T3', p: { d: 32, z: 30 } },
    ] }),
  },
  {
    id: 'cast-ring', title: 'Cast iron ring, one side', material: 'zeliwo', tags: ['turn'],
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
