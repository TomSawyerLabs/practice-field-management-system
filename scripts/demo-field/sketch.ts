/**
 * The picture film.ts films: a pencil sketch of a field, plainly a stand-in
 * for a real camera. It must never pass for a render of where robots are,
 * since pFMS doesn't track them: no team numbers, and wobbly on purpose.
 *
 * Runs in a browser page, so it can use nothing from outside itself. Returns
 * `draw(t)`, which draws second `t` and gives it as base64 JPEG.
 */
export function sketch() {
  const W = 1280;
  const H = 720;
  const PAPER = '#f4f0e6';
  const PENCIL = '#3f4247';
  const RED = '#c8373c';
  const BLUE = '#2f62c4';
  const YELLOW = '#d79a10';
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d')!;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  type Point = [x: number, y: number];
  type P = [x: number, y: number, z: number];

  // ── The pencil ──
  // Every line wobbles its own way, and is redrawn a few times a second, like
  // a flip book.
  let redraw = 0;
  let line = 0;
  const noise = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7 + redraw * 74.7) * 43758.5453;
    return (n - Math.floor(n)) * 2 - 1;
  };
  const stroke = (points: Point[], color = PENCIL, width = 2.2, wobble = 1.7, passes = 2) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    for (let pass = 0; pass < passes; pass++) {
      line++;
      g.globalAlpha = pass ? 0.45 : 0.9;
      const path: Point[] = [];
      points.slice(1).forEach(([x1, y1], i) => {
        const [x0, y0] = points[i];
        const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 34));
        for (let k = i ? 1 : 0; k <= steps; k++)
          path.push([x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps]);
      });
      const at = path.map(([x, y], k): Point => [x + noise(line, k) * wobble, y + noise(line + 0.5, k) * wobble]);
      g.beginPath();
      g.moveTo(...at[0]);
      for (let k = 1; k < at.length - 1; k++)
        g.quadraticCurveTo(...at[k], (at[k][0] + at[k + 1][0]) / 2, (at[k][1] + at[k + 1][1]) / 2);
      g.lineTo(...at[at.length - 1]);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  /** An outline that hides what is behind it, scribbled in when it has a color. */
  const shape = (points: Point[], color = PENCIL, scribble = 0) => {
    const path = new Path2D();
    points.forEach((p, i) => (i ? path.lineTo(...p) : path.moveTo(...p)));
    path.closePath();
    g.fillStyle = PAPER;
    g.fill(path);
    if (scribble) {
      const xs = points.map(p => p[0]);
      const ys = points.map(p => p[1]);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const tall = bottom - top;
      g.save();
      g.clip(path);
      for (let x = left - tall * 0.6; x < right; x += scribble)
        stroke(
          [
            [x, bottom],
            [x + tall * 0.6, top],
          ],
          color,
          1.5,
          1.6,
          1,
        );
      g.restore();
    }
    // Each side is a line of its own, a little too long, as drawn by hand.
    points.forEach(([x0, y0], i) => {
      const [x1, y1] = points[(i + 1) % points.length];
      const over = 3 / (Math.hypot(x1 - x0, y1 - y0) || 1);
      stroke(
        [
          [x0 - (x1 - x0) * over, y0 - (y1 - y0) * over],
          [x1 + (x1 - x0) * over, y1 + (y1 - y0) * over],
        ],
        color,
      );
    });
  };

  // ── The words ──
  // Each letter as pen strokes, on a line at y = 0 with small letters 1 tall.
  const oval = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Point[] =>
    Array.from({ length: 13 }, (_, i) => {
      const a = ((from + ((to - from) * i) / 12) * Math.PI) / 180;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    });
  const LETTERS: Record<string, { wide: number; pen: Point[][] }> = {
    a: { wide: 0.9, pen: [oval(0.38, -0.48, 0.36, 0.46, -40, -400), [[0.74, -0.95], [0.72, -0.2], [0.86, 0]]] }, // prettier-ignore
    c: { wide: 0.78, pen: [oval(0.42, -0.48, 0.38, 0.47, -45, -315)] },
    d: { wide: 0.92, pen: [oval(0.38, -0.46, 0.36, 0.45, -40, -400), [[0.78, -1.75], [0.75, -0.2], [0.86, 0]]] }, // prettier-ignore
    e: { wide: 0.82, pen: [[[0.06, -0.48], [0.74, -0.56], ...oval(0.4, -0.5, 0.36, 0.47, -10, -318)]] }, // prettier-ignore
    f: { wide: 0.66, pen: [[...oval(0.5, -1.35, 0.26, 0.36, -30, -180), [0.25, 0.04]], [[0, -0.88], [0.56, -0.94]]] }, // prettier-ignore
    h: { wide: 0.86, pen: [[[0.1, -1.75], [0.08, 0]], [[0.09, -0.5], ...oval(0.4, -0.6, 0.29, 0.36, -160, 0), [0.71, 0]]] }, // prettier-ignore
    i: { wide: 0.36, pen: [[[0.15, -0.93], [0.17, 0]], [[0.16, -1.34], [0.19, -1.29]]] }, // prettier-ignore
    l: { wide: 0.38, pen: [[[0.14, -1.75], [0.13, -0.15], [0.26, 0]]] }, // prettier-ignore
    m: { wide: 1.28, pen: [[[0.1, -0.95], [0.08, 0]], [[0.09, -0.5], ...oval(0.34, -0.6, 0.24, 0.35, -160, 0), [0.58, 0]], [[0.58, -0.5], ...oval(0.84, -0.6, 0.25, 0.35, -160, 0), [1.1, 0]]] }, // prettier-ignore
    o: { wide: 0.88, pen: [oval(0.41, -0.48, 0.38, 0.47, -80, -450)] },
    r: { wide: 0.66, pen: [[[0.1, -0.95], [0.1, 0]], [[0.1, -0.5], ...oval(0.42, -0.52, 0.3, 0.42, -165, -50)]] }, // prettier-ignore
    u: { wide: 0.9, pen: [[[0.08, -0.95], ...oval(0.38, -0.36, 0.3, 0.37, 180, 30), [0.72, -0.95]], [[0.72, -0.95], [0.75, 0]]] }, // prettier-ignore
    y: { wide: 0.84, pen: [[[0.06, -0.95], [0.4, -0.08]], [[0.76, -0.97], [0.4, -0.08], [0.12, 0.6]]] }, // prettier-ignore
  };
  const words = (text: string, y: number, size: number) => {
    const gap = size * 0.13;
    const width = (c: string) => (c === ' ' ? 0.55 : LETTERS[c].wide) * size + gap;
    let x = (W - [...text].reduce((sum, c) => sum + width(c), -gap)) / 2;
    for (const c of text) {
      for (const pen of LETTERS[c]?.pen ?? [])
        stroke(
          pen.map(([px, py]) => [x + px * size, y + py * size]),
          PENCIL,
          size * 0.1,
          0.8,
        );
      x += width(c);
    }
  };

  // ── The field ──
  // Meters: x along it (0–16.5), y away from the viewer (0–8.1), z up.
  const eye: P = [8.25, -8.6, 8.2];
  const pitch = -0.6;
  const focal = 830;
  const see = ([x, y, z]: P): Point => {
    const dy = y - eye[1];
    const dz = z - eye[2];
    const depth = dy * Math.cos(pitch) + dz * Math.sin(pitch);
    const up = -dy * Math.sin(pitch) + dz * Math.cos(pitch);
    return [W / 2 + ((x - eye[0]) / depth) * focal, H / 2 + 80 - (up / depth) * focal];
  };
  const inField = (points: P[], color?: string, scribble?: number) => shape(points.map(see), color, scribble);
  /** An upright box from its footprint: only the sides the viewer sees. */
  const box = (base: Point[], z0: number, z1: number, color?: string, scribble?: number) => {
    base
      .map((a, i) => ({ a, b: base[(i + 1) % base.length] }))
      .sort((p, q) => q.a[1] + q.b[1] - (p.a[1] + p.b[1]))
      .slice(Math.floor(base.length / 2))
      .forEach(({ a, b }) => inField([[...a, z0], [...b, z0], [...b, z1], [...a, z1]], color, scribble)); // prettier-ignore
    inField(
      base.map(([x, y]): P => [x, y, z1]),
      color,
    );
  };
  const GOALS: Point[] = [
    [4.6, 4.05],
    [11.9, 4.05],
  ];
  /** Where doodle `i` is: each one loops around a patch of floor of its own. */
  const PATCHES: Point[] = [
    [2, 2],
    [2.2, 6.2],
    [7, 2.3],
    [14.4, 2.2],
    [14.3, 6.1],
    [9.6, 5.7],
  ];
  const wander = (i: number, t: number): Point => {
    const w = 0.42 + i * 0.031;
    return [PATCHES[i][0] + Math.sin(t * w + i * 2.1), PATCHES[i][1] + Math.sin(t * w * 1.62 + i * 1.3) * 1.1];
  };
  const robot = (i: number, t: number) => {
    const [x, y] = wander(i, t);
    const [nx, ny] = wander(i, t + 0.15);
    const h = Math.atan2(ny - y, nx - x);
    const turned = (a: number, b: number): Point => [
      x + a * Math.cos(h) - b * Math.sin(h),
      y + a * Math.sin(h) + b * Math.cos(h),
    ];
    const square = (r: number) => [turned(-r, -r), turned(r, -r), turned(r, r), turned(-r, r)];
    box(square(0.55), 0, 0.42, i < 3 ? RED : BLUE, 9);
    // An arm, so it is a robot and not a crate.
    const joint = see([...turned(-0.2, 0), 0.42]);
    const elbow = see([...turned(-0.3, 0), 1.25]);
    stroke([joint, elbow, see([...turned(0.45, 0), 1.45])], PENCIL, 3.2);
  };
  // Fixed pseudo-random numbers, so every film shows the same field.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const balls = Array.from({ length: 26 }, () => ({
    x: 6.7 + (random() + random()) * 1.55,
    y: 0.6 + random() * 6.9,
    gone: random() * 240,
  }));

  return (t: number): string => {
    redraw = Math.floor(t * 5) % 97;
    line = 0;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);

    inField([[0, 0, 0], [16.5, 0, 0], [16.5, 8.1, 0], [0, 8.1, 0]]); // prettier-ignore
    stroke([see([8.25, 0, 0]), see([8.25, 8.1, 0])]);
    stroke([see([4, 0, 0]), see([4, 8.1, 0])], RED);
    stroke([see([12.5, 0, 0]), see([12.5, 8.1, 0])], BLUE);
    for (const [x, color] of [[0, RED], [16.5, BLUE]] as const) // prettier-ignore
      inField([[x, 0, 0], [x, 8.1, 0], [x, 8.1, 1.7], [x, 0, 1.7]], color, 17); // prettier-ignore

    const things: { y: number; draw: () => void }[] = [];
    for (const b of balls) {
      if ((t * 0.9 + b.gone) % 240 > 150) continue;
      const [x, y] = see([b.x, b.y, 0.1]);
      things.push({ y: b.y, draw: () => stroke(oval(x, y, 6.5, 6.5, 0, 390), YELLOW, 2, 0.8) });
    }
    GOALS.forEach(([x, y], i) =>
      things.push({
        y,
        draw: () => {
          const hexagon = [0, 1, 2, 3, 4, 5].map((k): Point => {
            const a = (k * Math.PI) / 3;
            return [x + Math.cos(a) * 0.85, y + Math.sin(a) * 0.85];
          });
          box(hexagon, 0, 1.5, i ? BLUE : RED);
        },
      }),
    );
    PATCHES.forEach((_, i) => things.push({ y: wander(i, t)[1], draw: () => robot(i, t) }));
    things.sort((a, b) => b.y - a.y);
    for (const thing of things) thing.draw();

    words('your field camera here', 176, 50);
    return canvas.toDataURL('image/jpeg', 0.92).slice(23);
  };
}
