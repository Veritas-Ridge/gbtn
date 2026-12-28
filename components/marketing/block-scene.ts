// The 3D scene behind the marketing heroes. One idea, carried through the whole
// site: every block is a job the business sold. The same blocks regroup into
// each formation, so the picture always says something about the numbers.
//
//   field    a moving landscape of jobs                 (Home hero, Contact)
//   sales    the same jobs lined up by revenue          (Services)
//   margin   the same jobs by profit; losses drop below (HVAC)
//   pillars  four towers: Attract, Book, Convert, Deliver
//   growth   a climbing curve                           (Results)
//
// At rest the blocks are navy to cream. Pointing at them, clicking, or picking a
// legend button shows how each job did: green made money, amber barely did,
// crimson lost money. Those three colors mean that and nothing else here.
//
// Plain Three.js, no React: loaded with import() from scene-canvas.tsx so none
// of it is in the first load. One renderer per page.
import {
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Fog,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { EXAMPLE_MARGIN, exampleJob, hash, jobCard, marginAt, shiftJob, statusOf, type JobStatus } from "./example-jobs";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Formation = "field" | "sales" | "margin" | "pillars" | "growth";

const BACKDROP = "#0b1c34";
const LOW = new Color("#24508a");
const HIGH = new Color("#fff3dc");
const LOSS = new Color("#d3213f");
const DIM = new Color("#132a4b");
const STATUS_COLOR: Record<JobStatus, Color> = {
  profit: new Color("#2fa873"),
  watch: new Color("#eaa83a"),
  loss: LOSS,
};

/** How far the light around the cursor reaches, in scene units. */
const REACH = 1.9;
/** The wave a click sends out: units per second, and seconds it lasts. */
const WAVE_SPEED = 11;
const WAVE_LIFE = 3.2;

type Shot = {
  pos: [number, number, number];
  look: [number, number, number];
  /** Where the subject sits, as a share of the frame: [wide x, wide y, tall x, tall y]. */
  shift: [number, number, number, number];
  /** Extra pull-back on tall phone screens. */
  tall: number;
};

const SHOTS: Record<Formation, Shot> = {
  field: { pos: [-7, 6.2, 15], look: [0, 0.6, 0], shift: [0.2, 0.14, 0, 0.42], tall: 1.15 },
  sales: { pos: [-11, 13, 15], look: [0, 0, 0], shift: [0.25, 0, 0, -0.2], tall: 1.6 },
  margin: { pos: [-9, 3, 17], look: [0, -0.3, 0], shift: [0.25, 0, 0, -0.2], tall: 1.6 },
  pillars: { pos: [-6, 6.6, 23.5], look: [0, 3.7, 0], shift: [0.23, 0.03, 0, -0.27], tall: 1.5 },
  growth: { pos: [-8, 5, 22.5], look: [0, 4.2, 0], shift: [0.22, 0.03, 0, -0.24], tall: 1.75 },
};

// Below 1024px an inner page puts its copy first and the formation under it, so
// the subject sits low in a tall frame. `tall` steps the wide ones back further.
const LOW_Y = 0.32;
const LOW_BELOW = 1024;
const LOW_TALL: Partial<Record<Formation, number>> = { sales: 2.3, margin: 2 };
const lowShot = (f: Formation): Shot => {
  const { shift, tall, ...shot } = SHOTS[f];
  return { ...shot, shift: [shift[0], shift[1], shift[2], LOW_Y], tall: LOW_TALL[f] ?? tall };
};

// How the blocks are shared between the four towers. Uneven on purpose: the
// short one is the pillar to fix first.
const TOWER_SHARE = [0.24, 0.31, 0.29, 0.16];
const TOWER_X = [-4.8, -1.6, 1.6, 4.8];
/** Phones have half the blocks, so the towers stand closer together. */
const towerX = (t: number, small: boolean) => TOWER_X[t] * (small ? 0.78 : 1);
const TOWER_SIDE = 5;

const GROWTH_COLUMNS = 12;

/** Position, size and colour for every block: x y z sx sy sz tone loss. */
const STRIDE = 8;

function buildFormation(kind: Formation, cols: number, rows: number, small: boolean) {
  const n = cols * rows;
  const out = new Float32Array(n * STRIDE);
  const gap = 0.52;

  // Stack plans are worked out once per formation.
  const towerStart: number[] = [];
  let acc = 0;
  for (const share of TOWER_SHARE) {
    towerStart.push(Math.round(acc * n));
    acc += share;
  }
  const weights = Array.from({ length: GROWTH_COLUMNS }, (_, c) => Math.pow(1.24, c));
  const total = weights.reduce((a, b) => a + b, 0);
  const growthStart: number[] = [];
  acc = 0;
  for (const w of weights) {
    growthStart.push(Math.round((acc / total) * n));
    acc += w;
  }

  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const gx = (c - (cols - 1) / 2) * gap;
    const gz = (r - (rows - 1) / 2) * gap;
    const a = hash(i, 1);
    const b = hash(i, 2);
    let v: number[];

    if (kind === "field") {
      // Height and tone move with time; the loop fills them in.
      v = [gx, 0, gz, 0.44, 1, 0.44, 0, 0];
    } else if (kind === "sales") {
      const h = 0.7 + a * 1.5;
      v = [gx * 0.78, h / 2, gz * 0.78, 0.34, h, 0.34, 0.45 + a * 0.5, 0];
    } else if (kind === "margin") {
      const loses = b < 0.17;
      const h = loses ? 0.5 + a * 1.9 : 0.25 + a * 1.35;
      v = [gx * 0.78, loses ? -h / 2 : h / 2, gz * 0.78, 0.34, h, 0.34, 0.3 + a * 0.6, loses ? 1 : 0];
    } else if (kind === "pillars") {
      let t = 3;
      while (t > 0 && i < towerStart[t]) t--;
      const k = i - towerStart[t];
      const layer = Math.floor(k / (TOWER_SIDE * TOWER_SIDE));
      const cell = k % (TOWER_SIDE * TOWER_SIDE);
      const s = 0.4;
      v = [
        towerX(t, small) + ((cell % TOWER_SIDE) - 2) * s,
        layer * s + s / 2,
        (Math.floor(cell / TOWER_SIDE) - 2) * s,
        s * 0.9, s * 0.9, s * 0.9,
        0.35 + a * 0.6,
        0,
      ];
    } else {
      let col = GROWTH_COLUMNS - 1;
      while (col > 0 && i < growthStart[col]) col--;
      const k = i - growthStart[col];
      const s = 0.36;
      const across = 2;
      const deep = 6;
      const layer = Math.floor(k / (across * deep));
      const cell = k % (across * deep);
      v = [
        (col - (GROWTH_COLUMNS - 1) / 2) * 1.0 + ((cell % across) - 0.5) * s,
        layer * s + s / 2,
        (Math.floor(cell / across) - (deep - 1) / 2) * s,
        s * 0.9, s * 0.9, s * 0.9,
        0.2 + (col / GROWTH_COLUMNS) * 0.7 + a * 0.12,
        0,
      ];
    }
    out.set(v, i * STRIDE);
  }
  return out;
}

export type SceneOptions = {
  formations: Formation[];
  /** 0 to formations.length - 1. Read every frame. */
  progress: () => number;
  /** Tags that follow the four towers. */
  labels: HTMLElement[];
  reducedMotion: boolean;
  /** Below 1024px the copy sits above the scene, not over it. */
  low?: boolean;
  /** Card that names the job under the cursor. Fixed to the window. */
  card?: () => HTMLElement | null;
  /**
   * The section the scene fills. Clicks and taps on it send a wave. The price
   * slider writes its raise to `data-raise` here (0.08 is 8%), and a visitor's
   * own profit margin to `data-margin`.
   */
  host: HTMLElement;
};

export type SceneHandle = {
  /** Light up every job with this result, or none. */
  setHighlight: (status: JobStatus | null) => void;
  setPaused: (paused: boolean) => void;
  dispose: () => void;
};

export function createBlockScene(canvas: HTMLCanvasElement, opts: SceneOptions): SceneHandle {
  const { formations, progress, labels, reducedMotion, low, host } = opts;
  const small = window.innerWidth < 768;
  const cols = small ? 30 : 44;
  const rows = small ? 26 : 34;
  const count = cols * rows;

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  scene.background = new Color(BACKDROP);
  scene.fog = new Fog(BACKDROP, 15, 31);

  const camera = new PerspectiveCamera(34, 1, 0.5, 90);

  // Raking key light, cool fill, and a blue edge from the left.
  scene.add(new HemisphereLight("#a9c4ee", "#1a3358", 1.15));
  const key = new DirectionalLight("#fff4e2", 3.4);
  key.position.set(5, 11, 10);
  if (!small) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -13;
    key.shadow.camera.right = key.shadow.camera.top = 13;
    key.shadow.camera.far = 40;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
  }
  scene.add(key);
  const edge = new DirectionalLight("#7fa6e0", 1.3);
  edge.position.set(-12, 4, 2);
  scene.add(edge);

  const geometry = new RoundedBoxGeometry(1, 1, 1, 1, 0.045);
  const material = new MeshStandardMaterial({ roughness: 0.62, metalness: 0.05 });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = !small;
  const color = new Color();
  for (let i = 0; i < count; i++) mesh.setColorAt(i, color.set(LOW));
  scene.add(mesh);

  const sets = formations.map((f) => buildFormation(f, cols, rows, small));
  const shots = formations.map((f) => (low ? lowShot(f) : SHOTS[f]));
  const matrix = new Matrix4();
  const m = matrix.elements;

  // Tower tags sit just above each tower's top block.
  const tagAnchors = TOWER_SHARE.map((share, t) => {
    const layers = Math.ceil((share * count) / (TOWER_SIDE * TOWER_SIDE));
    return new Vector3(towerX(t, small), layers * 0.4 + 0.45, 0);
  });
  const pillarsAt = formations.indexOf("pillars");

  // Pointer: tilts the camera everywhere and lifts the field under the cursor.
  const pointer = new Vector2(0, 0);
  const eased = new Vector2(0, 0);
  const ray = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const hit = new Vector3(99, 0, 99);
  const bump = new Vector3(99, 0, 99);
  let bumpPower = 0;
  let hovering = false;

  // How each job did, per formation, and how strongly each block shows it.
  const jobs = formations.map((f) => Array.from({ length: count }, (_, i) => exampleJob(i, f === "growth")));
  const results = jobs.map((list) => list.map((j) => statusOf(j.margin)));

  // The price slider and the visitor's own margin only move the margin
  // formation. A job that crosses the line passes through zero on the way.
  const marginSet = formations.indexOf("margin");
  const marginRest = marginSet < 0 ? null : sets[marginSet].slice();
  let raise = 0;
  let shift = 0;
  const reprice = () => {
    if (!marginRest) return;
    const set = sets[marginSet];
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      const before = jobs[marginSet][i].margin;
      const after = marginAt(before + shift, raise);
      const h = marginRest[o + 4];
      const gain = after - before;
      let top = after * 6.5;
      if (before >= 0 && after >= 0) top = gain >= 0 ? h + gain * 6.5 : h * (after / before);
      if (before < 0 && after < 0) top = gain >= 0 ? -h * (after / before) : gain * 6.5 - h;
      top = MathUtils.clamp(top, -3.2, 3.6);
      set[o + 1] = top / 2;
      set[o + 4] = Math.max(0.05, Math.abs(top));
      set[o + 7] = after < 0 ? 1 : 0;
      results[marginSet][i] = statusOf(after);
    }
  };
  const glow = new Float32Array(count);
  const pop = new Float32Array(count);
  let highlight: JobStatus | null = null;
  let filter = 0;
  let picked = -1;
  let named = "";
  let overControl = false;
  let aimedTop = 0;
  let settling = false;
  let touchTimer = 0;
  const focus = new Vector3();
  const wave = { x: 0, z: 0, age: Infinity };
  let greeted = false;

  const aim = (e: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    aimedTop = box.top;
    pointer.set(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      -(((e.clientY - box.top) / box.height) * 2 - 1)
    );
    hovering = Math.abs(pointer.y) <= 1 && Math.abs(pointer.x) <= 1;
    overControl = e.target instanceof Element && e.target.closest("a, button, header, [data-control]") !== null;
    dirty = true;
  };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "mouse") aim(e);
  };
  const onLeave = () => {
    hovering = false;
    dirty = true;
  };
  // Works for a mouse and for a tap. Scrolling with a finger never fires it.
  const onClick = (e: MouseEvent) => {
    aim(e);
    if (overControl) return;
    if (!window.matchMedia("(hover: hover)").matches) {
      window.clearTimeout(touchTimer);
      touchTimer = window.setTimeout(onLeave, 3200);
    }
    if (reducedMotion) return;
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer, camera);
    if (picked < 0 && !ray.ray.intersectPlane(ground, hit)) return;
    wave.x = picked < 0 ? hit.x : focus.x;
    wave.z = picked < 0 ? hit.z : focus.z;
    wave.age = 0;
  };
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  host.addEventListener("click", onClick);

  let width = 1;
  let height = 1;
  const resize = () => {
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    dirty = true;
  };

  let dirty = true;
  let paused = reducedMotion;
  let visible = true;
  let frame = 0;
  let last = performance.now();
  let clock = reducedMotion ? 4 : 0;
  let intro = reducedMotion ? 1 : 0;
  let p = progress();
  const lookAt = new Vector3();
  const tag = new Vector3();

  const draw = (dt: number) => {
    const max = formations.length - 1;
    host.toggleAttribute("data-past-hero", p > 0.5);
    const from = Math.min(Math.floor(p), Math.max(0, max - 1));
    const to = Math.min(from + 1, max);
    // Hold each formation while its copy is centred, move in between.
    const t = max === 0 ? 0 : MathUtils.smoothstep(p - from, 0.18, 0.86);

    // ── Camera ──
    const A = shots[from];
    const B = shots[to];
    const tallness =
      low && window.innerWidth < LOW_BELOW ? 1 : MathUtils.clamp((1.15 - camera.aspect) / 0.6, 0, 1);
    // Shots are framed for 16:10. Step back on narrower windows, more on phones.
    const pull = MathUtils.lerp(
      MathUtils.clamp(1.6 / camera.aspect, 1, 1.35),
      MathUtils.lerp(A.tall, B.tall, t),
      tallness
    );
    const drift = Math.sin(clock * 0.16) * 0.7;
    camera.position.set(
      MathUtils.lerp(A.pos[0], B.pos[0], t) * pull + drift + eased.x * 0.9,
      MathUtils.lerp(A.pos[1], B.pos[1], t) * pull + eased.y * 0.5 + (1 - intro) * 2.5,
      MathUtils.lerp(A.pos[2], B.pos[2], t) * pull + (1 - intro) * 4
    );
    lookAt.set(
      MathUtils.lerp(A.look[0], B.look[0], t),
      MathUtils.lerp(A.look[1], B.look[1], t),
      MathUtils.lerp(A.look[2], B.look[2], t)
    );
    camera.lookAt(lookAt);
    const mix = (k: number) => MathUtils.lerp(A.shift[k], B.shift[k], t);
    const sx = MathUtils.lerp(mix(0), mix(2), tallness);
    const sy = MathUtils.lerp(mix(1), mix(3), tallness);
    camera.setViewOffset(width, height, -sx * width, -sy * height, width, height);
    const fog = scene.fog as Fog;
    const far = camera.position.length();
    fog.near = far * 0.95;
    fog.far = far + 14 + far * 0.35;

    if (hovering) {
      camera.updateMatrixWorld();
      ray.setFromCamera(pointer, camera);
      if (ray.ray.intersectPlane(ground, hit)) bump.lerp(hit, 0.12);
    }

    // The job under the cursor: nearest block the ray meets, from the positions
    // on screen now. Every block is an upright box, so this is a slab test.
    const nearest = p - from > 0.5 ? to : from;
    const near = results[nearest];
    const priced = nearest === marginSet && (raise > 0.002 || Math.abs(shift) > 0.002);
    let best = Infinity;
    picked = -1;
    if (hovering && !overControl && intro >= 1) {
      const { origin: o, direction: d } = ray.ray;
      const at = mesh.instanceMatrix.array;
      for (let i = 0; i < count; i++) {
        const q = i * 16;
        const rx = at[q] / 2, ry = at[q + 5] / 2, rz = at[q + 10] / 2;
        const x1 = (at[q + 12] - rx - o.x) / d.x, x2 = (at[q + 12] + rx - o.x) / d.x;
        const y1 = (at[q + 13] - ry - o.y) / d.y, y2 = (at[q + 13] + ry - o.y) / d.y;
        const z1 = (at[q + 14] - rz - o.z) / d.z, z2 = (at[q + 14] + rz - o.z) / d.z;
        const enter = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2));
        const leave = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
        if (enter <= leave && enter > 0 && enter < best) {
          best = enter;
          picked = i;
        }
      }
      if (picked >= 0) ray.ray.at(best, focus);
    }
    const front = wave.age * WAVE_SPEED;
    const waving = wave.age < WAVE_LIFE;
    const quick = reducedMotion ? 1 : 1 - Math.exp(-13 * dt);
    const slow = reducedMotion ? 1 : 1 - Math.exp(-1.7 * dt);
    filter += ((highlight ? 1 : 0) - filter) * (reducedMotion ? 1 : 1 - Math.exp(-7 * dt));
    settling = Math.abs((highlight ? 1 : 0) - filter) > 0.01 || waving;

    // ── Blocks ──
    const a = sets[from];
    const b = sets[to];
    const aField = formations[from] === "field";
    const bField = formations[to] === "field";
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      let ay = a[o + 1], ah = a[o + 4], at = a[o + 6];
      let by = b[o + 1], bh = b[o + 4], bt = b[o + 6];
      if (aField || bField) {
        const x = aField ? a[o] : b[o];
        const z = aField ? a[o + 2] : b[o + 2];
        const swell =
          Math.sin(x * 0.42 + clock * 0.55) * 0.5 +
          Math.sin(z * 0.55 - clock * 0.42 + x * 0.2) * 0.5;
        const dx = x - bump.x;
        const dz = z - bump.z;
        const lift = Math.exp(-(dx * dx + dz * dz) / 2.2) * bumpPower;
        // The land climbs to the right: revenue is up.
        const h = Math.max(0.12, 0.95 + swell * 0.75 + x * 0.09 + hash(i, 3) * 0.75 + lift * 1.5);
        const tone = MathUtils.clamp((h - 0.75) / 2.1, 0, 1);
        if (aField) { ay = h / 2; ah = h; at = tone; }
        if (bField) { by = h / 2; bh = h; bt = tone; }
      }

      // Each block leaves at its own moment and arcs on the way over.
      const wait = hash(i, 4) * 0.35;
      const k = MathUtils.smootherstep(t, wait, wait + 0.65);
      const arc = Math.sin(k * Math.PI) * (0.5 + hash(i, 5) * 1.8);

      const delay = (i % cols) / cols * 0.45 + hash(i, 6) * 0.15;
      const grow = 1 - Math.pow(1 - MathUtils.clamp((intro - delay) / 0.4, 0, 1), 3);

      const swellUp = 1 + pop[i] * 0.16;
      const sy2 = Math.max(0.001, (ah + (bh - ah) * k) * grow) + pop[i] * 0.12;
      m[0] = (a[o + 3] + (b[o + 3] - a[o + 3]) * k) * swellUp;
      m[5] = sy2;
      m[10] = (a[o + 5] + (b[o + 5] - a[o + 5]) * k) * swellUp;
      m[12] = a[o] + (b[o] - a[o]) * k;
      m[13] = (ay + (by - ay) * k) * grow + arc;
      m[14] = a[o + 2] + (b[o + 2] - a[o + 2]) * k;

      // ── What this block shows about its job ──
      const status = near[i];
      let want = highlight === status || (priced && !highlight) ? 1 : 0;
      if (picked >= 0) {
        const fx = m[12] - focus.x, fz = m[14] - focus.z;
        const fy = Math.max(0, Math.abs(m[13] - focus.y) - sy2 / 2);
        const d = Math.sqrt(fx * fx + fy * fy + fz * fz);
        if (!highlight) want = Math.max(want, 1 - MathUtils.smoothstep(d, REACH * 0.45, REACH));
      }
      if (i === picked) want = 1;
      if (waving) {
        const d = Math.hypot(m[12] - wave.x, m[14] - wave.z);
        if (!highlight && d < front) want = 1;
        m[13] += Math.exp(-((d - front) * (d - front)) / 0.7) * 0.45 * (1 - wave.age / WAVE_LIFE);
      }
      glow[i] += (want - glow[i]) * (want > glow[i] ? quick : slow);
      pop[i] += ((i === picked && !reducedMotion ? 1 : 0) - pop[i]) * quick;
      if (Math.abs(want - glow[i]) > 0.01 || pop[i] > 0.01) settling = true;
      mesh.setMatrixAt(i, matrix);

      color.copy(LOW).lerp(HIGH, at + (bt - at) * k);
      const loss = a[o + 7] + (b[o + 7] - a[o + 7]) * k;
      if (loss > 0) color.lerp(LOSS, loss);
      if (filter > 0.01 && status !== highlight) color.lerp(DIM, filter * 0.75);
      if (glow[i] > 0.01) color.lerp(STATUS_COLOR[status], glow[i]);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    renderer.render(scene, camera);

    // ── Job card ──
    const card = opts.card?.();
    if (card) {
      const box = canvas.getBoundingClientRect();
      // The page moved out from under the pointer.
      if (picked >= 0 && Math.abs(box.top - aimedTop) > 60) {
        picked = -1;
        onLeave();
      }
      card.style.opacity = picked >= 0 ? "1" : "0";
      if (picked >= 0) {
        const { status, lines } =
          nearest === marginSet
            ? jobCard(shiftJob(jobs[nearest][picked], shift), raise)
            : jobCard(jobs[nearest][picked], 0);
        if (named !== lines.join()) {
          named = lines.join();
          card.dataset.status = status;
          card.querySelectorAll("[data-slot]").forEach((el, n) => (el.textContent = lines[n]));
        }
        // Keep the card on screen, above the pointer, or below it near the top.
        const px = ((pointer.x + 1) / 2) * width;
        const py = ((1 - pointer.y) / 2) * height;
        const half = card.offsetWidth / 2 + 12;
        const above = py - card.offsetHeight - 26;
        card.style.transform = `translate(${MathUtils.clamp(px, half, width - half) - half + 12}px, ${box.top + (box.top + above > 84 ? above : py + 30)}px)`;
      }
    }

    // ── Tower tags ──
    if (pillarsAt >= 0) {
      const shown = MathUtils.clamp(2 - Math.abs(p - pillarsAt) * 6, 0, 1) * MathUtils.clamp(intro * 4 - 3, 0, 1);
      labels.forEach((el, n) => {
        if (!tagAnchors[n]) return;
        el.style.opacity = String(shown);
        if (shown === 0) return;
        tag.copy(tagAnchors[n]).project(camera);
        el.style.transform = `translate(-50%, -100%) translate(${((tag.x + 1) / 2) * width}px, ${((1 - tag.y) / 2) * height}px)`;
      });
    }
  };

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const target = progress();

    const asked = Number(host.dataset.raise ?? 0);
    const own = host.dataset.margin;
    const askedShift = own ? Number(own) - EXAMPLE_MARGIN : 0;
    if (raise !== asked || shift !== askedShift) {
      const ease = (from: number, to: number) => {
        const next = reducedMotion ? to : MathUtils.damp(from, to, 7, dt);
        return Math.abs(next - to) < 0.0004 ? to : next;
      };
      raise = ease(raise, asked);
      shift = ease(shift, askedShift);
      reprice();
      dirty = true;
    }

    if (reducedMotion) {
      // Cut between finished pictures. No drift, no flight.
      const next = Math.round(target);
      if (next !== p || dirty) {
        p = next;
        // The picked block is read from the last frame, so a jump draws twice.
        draw(dt);
        draw(dt);
        dirty = false;
      }
      return;
    }

    const settled = Math.abs(target - p) < 0.0005;
    if (paused && settled && intro >= 1 && !dirty && !settling) return;
    dirty = false;
    p = settled ? target : MathUtils.damp(p, target, 5, dt);
    intro = Math.min(1, intro + dt / 2);
    wave.age += dt;
    // One wave on arrival shows that the jobs have colors to find.
    if (!greeted && intro >= 1) {
      greeted = true;
      // Not on very short phones, where the hero copy sits over the blocks.
      if (!paused && p < 0.2 && !(small && window.innerHeight < 700)) Object.assign(wave, { x: 9, z: 4, age: 0 });
    }
    if (!paused) {
      clock += dt;
      eased.lerp(pointer, 1 - Math.exp(-3 * dt));
      bumpPower = MathUtils.damp(bumpPower, hovering ? 1 : 0, 3, dt);
    }
    draw(dt);
  };

  const run = () => {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) {
      hovering = false;
      const card = opts.card?.();
      if (card) card.style.opacity = "0";
    }
    run();
  });
  sight.observe(canvas);
  document.addEventListener("visibilitychange", run);
  resize();
  run();

  return {
    setHighlight(status) {
      highlight = status;
      dirty = true;
    },
    setPaused(next) {
      paused = next || reducedMotion;
      dirty = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("click", onClick);
      window.clearTimeout(touchTimer);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
