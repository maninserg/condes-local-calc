/**
 * Интерактивный 3D-просмотр здания на Canvas 2D:
 * орбитальное вращение ЛКМ, перетаскивание вида ПКМ/Shift+ЛКМ,
 * панорамирование (приближение/удаление) колесом,
 * переключатели типов конструкций и этажей.
 */

import type { BuildingCategory, BuildingScene, SceneFace, Vec3 } from '../modules/building-3d/model';
import { faceNormalBrightness, shade } from '../modules/building-3d/model';

interface Camera {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
  /** Смещение изображения по горизонтали, px экрана. */
  readonly panX: number;
  /** Смещение изображения по вертикали, px экрана. */
  readonly panY: number;
}

const DEFAULT_CAMERA: Camera = { yaw: -0.75, pitch: 0.42, zoom: 1, panX: 0, panY: 0 };
const VIEW_PRESETS = {
  iso: DEFAULT_CAMERA,
  top: { yaw: -Math.PI / 2, pitch: 1.56, zoom: 1, panX: 0, panY: 0 },
  side: { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 },
} as const satisfies Record<string, Camera>;

function fmt(v: number, digits = 2): string {
  return v.toFixed(digits).replace('.', ',');
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

interface ProjectedFace {
  readonly face: SceneFace;
  readonly depth: number;
  readonly outer: [number, number][];
  readonly holes: [number, number][][];
}

/**
 * Монтирует 3D-просмотр в переданный контейнер.
 * @returns функция очистки
 */
export function mountBuildingViewer(host: HTMLElement, scene: BuildingScene): () => void {
  const root = document.createElement('div');
  root.className = 'building-viewer';

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'building-viewer__canvas-wrap';
  const canvas = document.createElement('canvas');
  canvas.className = 'building-viewer__canvas';
  canvasWrap.append(canvas);

  const controls = document.createElement('div');
  controls.className = 'building-viewer__controls';

  const stats = document.createElement('div');
  stats.className = 'building-viewer__stats';
  stats.textContent = `Этажей: ${scene.stats.floors} · стен: ${scene.stats.walls} · пилонов: ${scene.stats.pylons} · плит: ${scene.stats.slabs} · фундаментных плит: ${scene.stats.foundation} · отверстий в стенах: ${scene.stats.openings}`;
  controls.append(stats);

  const visibleCategories = new Set<BuildingCategory>(scene.categories.map((c) => c.id));
  const visibleFloors = new Set<number>(scene.floors.map((f) => f.floor));
  const visibleConcretes = new Set<string>(scene.concretes);
  let camera: Camera = { ...DEFAULT_CAMERA };

  const render = (): void => {
    const rect = canvasWrap.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 720));
    const cssH = Math.max(320, Math.round(rect.height || 560));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const bg = ctx.createLinearGradient(0, 0, 0, cssH);
    bg.addColorStop(0, '#f2f7fb');
    bg.addColorStop(1, '#e5eef5');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cssW, cssH);

    const { bounds } = scene;
    const center: Vec3 = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
      z: (bounds.minZ + bounds.maxZ) / 2,
    };
    const radius =
      Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ) /
        2 || 1;
    const scale = (Math.min(cssW, cssH) * 0.42 * camera.zoom) / radius;

    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const dir = norm({ x: cp * cy, y: cp * sy, z: sp });
    const worldUp: Vec3 = { x: 0, y: 0, z: 1 };
    const right = norm(cross(worldUp, dir));
    const up = norm(cross(dir, right));
    const cx = cssW / 2 + camera.panX;
    const cyScreen = cssH / 2 + camera.panY;

    const project = (p: Vec3): [number, number, number] => {
      const rel: Vec3 = { x: p.x - center.x, y: p.y - center.y, z: p.z - center.z };
      return [
        cx + dot(rel, right) * scale,
        cyScreen - dot(rel, up) * scale,
        dot(rel, dir),
      ];
    };

    const projected: ProjectedFace[] = [];
    for (const face of scene.faces) {
      if (!visibleCategories.has(face.category)) continue;
      if (!visibleFloors.has(face.floor)) continue;
      if (!visibleConcretes.has(face.concrete)) continue;
      const outer: [number, number][] = [];
      let depth = 0;
      for (const p of face.pts) {
        const [x, y, d] = project(p);
        outer.push([x, y]);
        depth += d;
      }
      depth /= Math.max(1, face.pts.length);
      const holes: [number, number][][] = [];
      for (const hole of face.holes ?? []) {
        const ring: [number, number][] = [];
        for (const p of hole) {
          const [x, y] = project(p);
          ring.push([x, y]);
        }
        holes.push(ring);
      }
      projected.push({ face, depth, outer, holes });
    }
    // дальние грани рисуем первыми
    projected.sort((a, b) => a.depth - b.depth);

    for (const item of projected) {
      const { face, outer, holes } = item;
      const path = new Path2D();
      if (outer.length > 0) {
        path.moveTo(outer[0]![0], outer[0]![1]);
        for (let i = 1; i < outer.length; i += 1) path.lineTo(outer[i]![0], outer[i]![1]);
        path.closePath();
      }
      for (const ring of holes) {
        if (ring.length === 0) continue;
        path.moveTo(ring[0]![0], ring[0]![1]);
        for (let i = 1; i < ring.length; i += 1) path.lineTo(ring[i]![0], ring[i]![1]);
        path.closePath();
      }
      const brightness = faceNormalBrightness(face.pts);
      const fill = shade(face.color, brightness);
      if (face.alpha !== undefined) {
        ctx.save();
        ctx.globalAlpha = face.alpha;
        ctx.fillStyle = fill;
        ctx.fill(path, 'evenodd');
        ctx.restore();
      } else {
        ctx.fillStyle = fill;
        ctx.fill(path, 'evenodd');
        ctx.strokeStyle = 'rgba(35,55,75,0.18)';
        ctx.lineWidth = 0.6;
        ctx.stroke(path);
      }
    }

    ctx.fillStyle = 'rgba(20,42,64,0.65)';
    ctx.font = '12px Helvetica Neue, Helvetica, Arial, sans-serif';
    ctx.fillText(
      'ЛКМ — вращение · ПКМ или Shift+ЛКМ — перетаскивание вида · колесо — панорамирование (вперёд-назад) · 2× клик — сброс',
      14,
      cssH - 14,
    );
  };

  const makeSection = (title: string, content: HTMLElement): HTMLElement => {
    const block = document.createElement('div');
    block.className = 'building-viewer__section';
    const heading = document.createElement('div');
    heading.className = 'building-viewer__title';
    heading.textContent = title;
    block.append(heading, content);
    return block;
  };

  const catList = document.createElement('div');
  catList.className = 'building-viewer__checks';
  for (const cat of scene.categories) {
    const label = document.createElement('label');
    label.className = 'building-viewer__check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    input.addEventListener('change', () => {
      if (input.checked) visibleCategories.add(cat.id);
      else visibleCategories.delete(cat.id);
      render();
    });
    const swatch = document.createElement('span');
    swatch.className = 'building-viewer__swatch';
    swatch.style.background = cat.color;
    const text = document.createElement('span');
    text.textContent = cat.label;
    label.append(input, swatch, text);
    catList.append(label);
  }
  const floorList = document.createElement('div');
  floorList.className = 'building-viewer__floors';
  for (const floor of [...scene.floors].sort((a, b) => a.floor - b.floor)) {
    const label = document.createElement('label');
    label.className = 'building-viewer__check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    input.addEventListener('change', () => {
      if (input.checked) visibleFloors.add(floor.floor);
      else visibleFloors.delete(floor.floor);
      render();
    });
    const text = document.createElement('span');
    text.textContent = `${floor.label} · H ${fmt(floor.heightM, 2)} м`;
    label.append(input, text);
    floorList.append(label);
  }
  const concreteList = document.createElement('div');
  concreteList.className = 'building-viewer__checks';
  for (const concrete of scene.concretes) {
    const label = document.createElement('label');
    label.className = 'building-viewer__check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    input.addEventListener('change', () => {
      if (input.checked) visibleConcretes.add(concrete);
      else visibleConcretes.delete(concrete);
      render();
    });
    const text = document.createElement('span');
    text.textContent = concrete;
    label.append(input, text);
    concreteList.append(label);
  }
  const sections = document.createElement('div');
  sections.className = 'building-viewer__controls-grid building-viewer__controls-grid--three';
  sections.append(
    makeSection('Типы конструкций', catList),
    makeSection('Этажи', floorList),
    makeSection('Классы бетона', concreteList),
  );
  controls.append(sections);

  const buttons = document.createElement('div');
  buttons.className = 'building-viewer__buttons';
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'button button--ghost';
  allBtn.textContent = 'Показать всё';
  allBtn.addEventListener('click', () => {
    for (const cat of scene.categories) visibleCategories.add(cat.id);
    for (const floor of scene.floors) visibleFloors.add(floor.floor);
    for (const concrete of scene.concretes) visibleConcretes.add(concrete);
    for (const input of controls.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      input.checked = true;
    }
    camera = { ...camera, zoom: 1, panX: 0, panY: 0 };
    render();
  });
  const viewButtons: { label: string; camera: Camera }[] = [
    { label: 'Вид 3D', camera: VIEW_PRESETS.iso },
    { label: 'Вид сверху', camera: VIEW_PRESETS.top },
    { label: 'Вид сбоку', camera: VIEW_PRESETS.side },
  ];
  for (const preset of viewButtons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'button button--ghost';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      camera = { ...preset.camera };
      render();
    });
    buttons.append(btn);
  }
  buttons.append(allBtn);
  controls.append(buttons);

  if (scene.warnings.length > 0) {
    const warn = document.createElement('div');
    warn.className = 'building-viewer__warnings';
    warn.textContent = scene.warnings.slice(0, 4).join(' · ');
    controls.append(warn);
  }

  root.append(canvasWrap, controls);
  host.prepend(root);

  let drag: { x: number; y: number; mode: 'rotate' | 'pan' } | null = null;
  const onDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();
    const mode: 'rotate' | 'pan' = e.button === 0 && !e.shiftKey ? 'rotate' : 'pan';
    drag = { x: e.clientX, y: e.clientY, mode };
    canvas.style.cursor = mode === 'pan' ? 'move' : 'grabbing';
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY, mode: drag.mode };
    if (drag.mode === 'pan') {
      camera = { ...camera, panX: camera.panX + dx, panY: camera.panY + dy };
    } else {
      camera = {
        ...camera,
        yaw: camera.yaw - dx * 0.008,
        pitch: Math.max(-1.56, Math.min(1.56, camera.pitch + dy * 0.006)),
      };
    }
    render();
  };
  const onUp = (e: PointerEvent): void => {
    drag = null;
    canvas.style.cursor = '';
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onContextMenu = (e: MouseEvent): void => e.preventDefault();
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const nextZoom = Math.max(0.2, Math.min(8, camera.zoom * Math.exp(-e.deltaY * 0.001)));
    const k = nextZoom / camera.zoom;
    // панорамирование вперёд-назад: точка под курсором остаётся на месте
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    camera = {
      ...camera,
      zoom: nextZoom,
      panX: mx - cx - (mx - cx - camera.panX) * k,
      panY: my - cy - (my - cy - camera.panY) * k,
    };
    render();
  };
  const onDbl = (): void => {
    camera = { ...DEFAULT_CAMERA };
    render();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDbl);

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => render());
    observer.observe(canvasWrap);
  }
  requestAnimationFrame(() => render());

  return () => {
    observer?.disconnect();
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('dblclick', onDbl);
    root.remove();
  };
}
