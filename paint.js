// Keep the children's colors on white paper, with the original ink always on top.
window.createPainting = function createPainting(canvas, onChange = () => {}) {
  const { width, height } = canvas;
  const display = canvas.getContext('2d');

  function layer() {
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    return surface.getContext('2d', { willReadFrequently: true });
  }

  const paper = layer();
  const ink = layer();
  const history = [];
  // Free drawing keeps stroke geometry alongside pixels for lossless undo.
  let free = false;
  let marks = [];
  const areas = new Int32Array(width * height);
  const queue = new Int32Array(width * height);
  let tool = 'fill', color = '#ef5d45', stroke = null, blank = true;

  function render() {
    display.drawImage(paper.canvas, 0, 0);
    display.drawImage(ink.canvas, 0, 0);
  }

  // Only cross shared edges. Two diagonal outlines touching at a corner seal a region.
  function spread(count, accept) {
    function visit(from, to) {
      if (accept(from, to)) queue[count++] = to;
    }
    for (let head = 0; head < count; head++) {
      const p = queue[head];
      const x = p % width;
      if (x > 0) visit(p, p - 1);
      if (x < width - 1) visit(p, p + 1);
      if (p >= width) visit(p, p - width);
      if (p < areas.length - width) visit(p, p + width);
    }
  }

  function load(source) {
    free = !source;
    if (!source) {
      // A blank sheet has one paintable region and no protected outlines.
      ink.clearRect(0, 0, width, height);
      areas.fill(1);
      restore(null);
      return;
    }
    const lines = source.getContext('2d').getImageData(0, 0, width, height);
    const pixels = lines.data;
    areas.fill(0);
    for (let i = 0; i < areas.length; i++) {
      const offset = 4 * i;
      // Remove paper grain while retaining the antialiased contour.
      const darkness = Math.min(1, Math.max(0, (235 - pixels[offset]) / 215));
      const opacity = darkness * pixels[offset + 3];
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0;
      pixels[offset + 3] = opacity;
      if (opacity < 100) continue;

      // Temporarily thicken each contour by one pixel to close tiny gaps.
      const x = i % width;
      const left = x === 0 ? i : i - 1;
      const right = x === width - 1 ? i : i + 1;
      for (let j = left; j <= right; j++) {
        areas[j] = -1;
        if (j >= width) areas[j - width] = -1;
        if (j + width < areas.length) areas[j + width] = -1;
      }
    }
    ink.putImageData(lines, 0, 0);

    // Give every enclosed area an ID, then extend its color under the soft edges.
    let region = 0;
    function claim(from, to) {
      if (areas[to] !== 0) return false;
      areas[to] = areas[from];
      return true;
    }
    for (let i = 0; i < areas.length; i++) {
      if (areas[i] !== 0) continue;
      areas[i] = ++region;
      queue[0] = i;
      spread(1, claim);
    }
    let count = 0;
    for (let i = 0; i < areas.length; i++) {
      if (areas[i] > 0) queue[count++] = i;
      else areas[i] = 0;
    }
    spread(count, claim);
    for (let i = 0; i < areas.length; i++) {
      if (pixels[4 * i + 3] > 230) areas[i] = 0;
    }
    restore(null);
  }

  function snapshot() {
    return blank ? null : { image: paper.getImageData(0, 0, width, height), marks };
  }

  function put(state) {
    marks = state?.marks ?? [];
    const image = state?.image;
    blank = !image;
    if (image) paper.putImageData(image, 0, 0);
    else {
      paper.fillStyle = '#fff';
      paper.fillRect(0, 0, width, height);
    }
    render();
  }

  function restore(state) {
    stroke = null;
    history.length = 0;
    put(state);
  }

  function remember() {
    if (history.length === 12) history.shift();
    history.push(snapshot());
  }

  function flood(image, start, replacement) {
    const area = areas[start];
    const pixels = new Uint32Array(image.data.buffer);
    const target = pixels[start];
    if (!area || target === replacement) return 0;
    let count = 1;
    queue[0] = start;
    pixels[start] = replacement;
    spread(1, (_, to) => {
      if (areas[to] !== area || pixels[to] !== target) return false;
      pixels[to] = replacement;
      count++;
      return true;
    });
    return count;
  }

  function fill(x, y) {
    const start = Math.floor(y) * width + Math.floor(x);
    const image = paper.getImageData(0, 0, width, height);
    const rgb = parseInt(color.slice(1), 16);
    const rgba = Uint8Array.of(rgb >> 16, rgb >> 8, rgb, 255);
    const replacement = new Uint32Array(rgba.buffer)[0];
    const count = flood(image, start, replacement);
    if (!count) return;
    remember();
    if (free) marks = marks.concat({ type: 'fill', start, replacement, count });
    put({ image, marks });
    onChange();
  }

  // Sample by distance, not event frequency. A short moving average cancels
  // hand tremor while leaving the two endpoints in place.
  function smoothPoints(points) {
    const samples = [points[0]];
    let distance = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      for (let d = 4 - distance; d <= length; d += 4) {
        samples.push({ x: a.x + dx * d / length, y: a.y + dy * d / length });
      }
      distance = (distance + length) % 4;
    }
    if (distance > 0) samples.push(points.at(-1));
    const filtered = samples.map((point, i) => {
      const radius = Math.min(4, i, samples.length - 1 - i);
      let x = 0, y = 0;
      for (let j = i - radius; j <= i + radius; j++) {
        x += samples[j].x;
        y += samples[j].y;
      }
      return { x: x / (2 * radius + 1), y: y / (2 * radius + 1) };
    });

    // Split a line only when a point strays more than five canvas pixels.
    // Point-to-segment distance also preserves turns back along the same line.
    const last = filtered.length - 1;
    const keep = new Set([0, last]);
    const stack = [[0, last]];
    while (stack.length) {
      const [lo, hi] = stack.pop();
      const a = filtered[lo], b = filtered[hi];
      const dx = b.x - a.x, dy = b.y - a.y;
      const length2 = dx * dx + dy * dy;
      let farthest = 5, split = -1;
      for (let i = lo + 1; i < hi; i++) {
        const x = filtered[i].x - a.x, y = filtered[i].y - a.y;
        const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
        const deviation = Math.hypot(x - t * dx, y - t * dy);
        if (deviation > farthest) {
          farthest = deviation;
          split = i;
        }
      }
      if (split > 0) {
        keep.add(split);
        stack.push([lo, split], [split, hi]);
      }
    }
    return filtered.filter((_, i) => keep.has(i));
  }

  function replayStroke(ctx, mark) {
    const { points, size, color } = mark;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = size;
    ctx.strokeStyle = ctx.fillStyle = color;
    if (!mark.smoothed) {
      // Dots and eraser strokes use exactly the original brush.
      points.forEach((p, i) => segment(ctx, points[i - 1] ?? p, p));
      return;
    }
    // When the ends overlap, join across the seam just like any other bend.
    const first = points[0], last = points.at(-1);
    const closed = points.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) < size / 2;
    ctx.beginPath();
    if (closed) {
      const prev = points.at(-2);
      ctx.moveTo((prev.x + first.x) / 2, (prev.y + first.y) / 2);
    } else {
      ctx.moveTo(first.x, first.y);
    }
    for (let i = closed ? 0 : 1; i < points.length - 1; i++) {
      const a = points[i - 1] ?? points.at(-2), b = points[i];
      const c = closed && i === points.length - 2 ? first : points[i + 1];
      const ux = b.x - a.x, uy = b.y - a.y;
      const vx = c.x - b.x, vy = c.y - b.y;
      // Keep deliberate corners. Join gentle bends with tangent curves.
      if (ux * vx + uy * vy < 0.65 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
        ctx.lineTo(b.x, b.y);
      } else {
        ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
      }
    }
    if (closed) ctx.closePath();
    else ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  function eligible(mark) {
    return mark.type === 'pencil' && !mark.smoothed && mark.points.length > 2;
  }

  function canSmooth() {
    return free && !stroke && marks.some(eligible);
  }

  function smooth() {
    if (!canSmooth()) return false;
    const next = marks.map(mark => eligible(mark)
      ? { ...mark, smoothed: true, points: smoothPoints(mark.points) } : mark);
    // Rebuild offscreen so a fill leaking through a newly opened gap can
    // never replace the user's original drawing.
    const preview = layer();
    preview.fillStyle = '#fff';
    preview.fillRect(0, 0, width, height);
    for (const mark of next) {
      if (mark.type === 'fill') {
        const image = preview.getImageData(0, 0, width, height);
        const count = flood(image, mark.start, mark.replacement);
        if (!count || Math.abs(count - mark.count) > Math.max(32, mark.count * .25)) return false;
        preview.putImageData(image, 0, 0);
      } else {
        replayStroke(preview, mark);
      }
    }
    remember();
    marks = next;
    paper.drawImage(preview.canvas, 0, 0);
    render();
    onChange();
    return true;
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * width / rect.width,
      y: (event.clientY - rect.top) * height / rect.height
    };
  }

  function segment(ctx, from, { x, y }) {
    ctx.beginPath();
    if (x === from.x && y === from.y) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.arc(x, y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }

  function draw(p) {
    segment(paper, stroke.last, p);
    if (free && (stroke.last.x !== p.x || stroke.last.y !== p.y)) stroke.mark.points.push(p);
    stroke.last = p;
    blank = false;
    render();
  }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', event => {
    if (stroke || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const p = point(event);
    if (tool === 'fill') return fill(p.x, p.y);
    if (tool === 'eraser' && blank) return;
    canvas.setPointerCapture(event.pointerId);
    remember();
    paper.lineCap = 'round';
    paper.lineWidth = tool === 'eraser' ? 42 : 14;
    paper.strokeStyle = tool === 'eraser' ? '#ffffff' : color;
    stroke = {
      id: event.pointerId, last: p,
      mark: { type: tool, points: [p], color: paper.strokeStyle, size: paper.lineWidth }
    };
    draw(p);
  });

  canvas.addEventListener('pointermove', event => {
    if (stroke?.id === event.pointerId) draw(point(event));
  });

  function finish(event) {
    if (stroke?.id !== event.pointerId) return;
    if (free) marks = marks.concat(stroke.mark);
    stroke = null;
    onChange();
  }
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('lostpointercapture', finish);

  return {
    load, snapshot, restore, canSmooth, smooth,
    setTool(value) { tool = value; },
    setColor(hex) { color = hex; },
    hasUndo() { return history.length > 0; },
    undo() {
      if (!history.length) return;
      stroke = null;
      put(history.pop());
      onChange();
    },
    clear() {
      if (blank) return;
      stroke = null;
      remember();
      put(null);
      onChange();
    }
  };
};
