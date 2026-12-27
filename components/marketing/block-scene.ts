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
// Crimson marks trouble and nothing else: a job that loses money, or the pillar
// to fix first. Brass marks the payoff at the top of the growth curve. The red
// edge light and the glow in .stage-scrim are mood, not data.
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
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Formation = "field" | "sales" | "margin" | "pillars" | "growth";

const BACKDROP = "#0b1c34";
const LOW = new Color("#24508a");
const HIGH = new Color("#fff3dc");
const LOSS = new Color("#ab1630");
const GAIN = new Color("#dfae5c");
/** Share of jobs that lose money. The hero shows some of them, margin shows all. */
const LOSING = 0.17;
const LOSING_IN_FIELD = 0.11;

type Shot = {
  pos: [number, number, number];
  look: [number, number, number];
  /** Where the subject sits, as a share of the frame: [wide x, wide y, tall x, tall y]. */
  shift: [number, number, number, number];
  /** Extra pull-back on tall phone screens. */
  tall: number;
};

const SHOTS: Record<Formation, Shot> = {
  field: { pos: [-7, 6.2, 15], look: [0, 0.6, 0], shift: [0.2, 0.14, 0, 0.36], tall: 1.15 },
  sales: { pos: [-11, 13, 15], look: [0, 0, 0], shift: [0.25, 0, 0, -0.2], tall: 1.6 },
  margin: { pos: [-9, 3, 17], look: [0, -0.3, 0], shift: [0.25, 0, 0, -0.2], tall: 1.6 },
  pillars: { pos: [-6, 6.6, 23.5], look: [0, 3.7, 0], shift: [0.23, 0.03, 0, -0.27], tall: 1.5 },
  growth: { pos: [-8, 5, 22.5], look: [0, 4.2, 0], shift: [0.22, 0.03, 0, -0.24], tall: 1.75 },
};

// How the blocks are shared between the four towers. Uneven on purpose: the
// short one is the pillar to fix first.
const TOWER_SHARE = [0.24, 0.31, 0.29, 0.16];
const TOWER_X = [-4.8, -1.6, 1.6, 4.8];
/** Phones have half the blocks, so the towers stand closer together. */
const towerX = (t: number, small: boolean) => TOWER_X[t] * (small ? 0.78 : 1);
const TOWER_SIDE = 5;

const GROWTH_COLUMNS = 12;

/** Stable pseudo-random number for a block, so every visit shows the same scene. */
function hash(i: number, salt: number) {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Position, size and colour for every block: x y z sx sy sz tone loss gain. */
const STRIDE = 9;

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
      v = [gx, 0, gz, 0.44, 1, 0.44, 0, b < LOSING_IN_FIELD ? 1 : 0, 0];
    } else if (kind === "sales") {
      const h = 0.7 + a * 1.5;
      v = [gx * 0.78, h / 2, gz * 0.78, 0.34, h, 0.34, 0.45 + a * 0.5, 0, 0];
    } else if (kind === "margin") {
      const loses = b < LOSING;
      const h = loses ? 0.5 + a * 1.9 : 0.25 + a * 1.35;
      v = [gx * 0.78, loses ? -h / 2 : h / 2, gz * 0.78, 0.34, h, 0.34, 0.3 + a * 0.6, loses ? 1 : 0, 0];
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
        // The short tower is the one to fix.
        t === TOWER_SHARE.length - 1 ? 0.55 + a * 0.45 : 0,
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
        MathUtils.smoothstep(col, GROWTH_COLUMNS * 0.4, GROWTH_COLUMNS - 1) * (0.45 + a * 0.45),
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
};

export type SceneHandle = {
  setPaused: (paused: boolean) => void;
  dispose: () => void;
};

export function createBlockScene(canvas: HTMLCanvasElement, opts: SceneOptions): SceneHandle {
  const { formations, progress, labels, reducedMotion } = opts;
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

  // Raking key light, cool fill, and a deep red edge from the left.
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
  const edge = new DirectionalLight("#a03a5c", 0.9);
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
  const shots = formations.map((f) => SHOTS[f]);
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
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const box = canvas.getBoundingClientRect();
    pointer.set(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      -(((e.clientY - box.top) / box.height) * 2 - 1)
    );
    hovering = Math.abs(pointer.y) <= 1;
  };
  if (!reducedMotion) window.addEventListener("pointermove", onPointer, { passive: true });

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

  const draw = () => {
    const max = formations.length - 1;
    const from = Math.min(Math.floor(p), Math.max(0, max - 1));
    const to = Math.min(from + 1, max);
    // Hold each formation while its copy is centred, move in between.
    const t = max === 0 ? 0 : MathUtils.smoothstep(p - from, 0.18, 0.86);

    // ── Camera ──
    const A = shots[from];
    const B = shots[to];
    const tallness = MathUtils.clamp((1.15 - camera.aspect) / 0.6, 0, 1);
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
        const wave =
          Math.sin(x * 0.42 + clock * 0.55) * 0.5 +
          Math.sin(z * 0.55 - clock * 0.42 + x * 0.2) * 0.5;
        const dx = x - bump.x;
        const dz = z - bump.z;
        const lift = Math.exp(-(dx * dx + dz * dz) / 2.2) * bumpPower;
        // The land climbs to the right: revenue is up.
        const h = Math.max(0.12, 0.95 + wave * 0.75 + x * 0.09 + hash(i, 3) * 0.75 + lift * 1.5);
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

      const sy2 = Math.max(0.001, (ah + (bh - ah) * k) * grow);
      m[0] = a[o + 3] + (b[o + 3] - a[o + 3]) * k;
      m[5] = sy2;
      m[10] = a[o + 5] + (b[o + 5] - a[o + 5]) * k;
      m[12] = a[o] + (b[o] - a[o]) * k;
      m[13] = (ay + (by - ay) * k) * grow + arc;
      m[14] = a[o + 2] + (b[o + 2] - a[o + 2]) * k;
      mesh.setMatrixAt(i, matrix);

      color.copy(LOW).lerp(HIGH, at + (bt - at) * k);
      const loss = a[o + 7] + (b[o + 7] - a[o + 7]) * k;
      const gain = a[o + 8] + (b[o + 8] - a[o + 8]) * k;
      if (gain > 0) color.lerp(GAIN, gain);
      if (loss > 0) color.lerp(LOSS, loss);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    renderer.render(scene, camera);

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

    if (reducedMotion) {
      // Cut between finished pictures. No drift, no flight.
      const next = Math.round(target);
      if (next !== p || dirty) {
        p = next;
        dirty = false;
        draw();
      }
      return;
    }

    const settled = Math.abs(target - p) < 0.0005;
    if (paused && settled && intro >= 1 && !dirty) return;
    dirty = false;
    p = settled ? target : MathUtils.damp(p, target, 5, dt);
    intro = Math.min(1, intro + dt / 2);
    if (!paused) {
      clock += dt;
      eased.lerp(pointer, 1 - Math.exp(-3 * dt));
      bumpPower = MathUtils.damp(bumpPower, hovering ? 1 : 0, 3, dt);
    }
    draw();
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
    run();
  });
  sight.observe(canvas);
  document.addEventListener("visibilitychange", run);
  resize();
  run();

  return {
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
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
