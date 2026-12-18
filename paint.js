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
    return blank ? null : paper.getImageData(0, 0, width, height);
  }

  function put(image) {
    blank = !image;
    if (image) paper.putImageData(image, 0, 0);
    else {
      paper.fillStyle = '#fff';
      paper.fillRect(0, 0, width, height);
    }
    render();
  }

  function restore(image) {
    stroke = null;
    history.length = 0;
    put(image);
  }

  function remember() {
    if (history.length === 12) history.shift();
    history.push(snapshot());
  }

  function fill(x, y) {
    const start = Math.floor(y) * width + Math.floor(x);
    const area = areas[start];
    if (!area) return;
    const image = paper.getImageData(0, 0, width, height);
    const pixels = new Uint32Array(image.data.buffer);
    const target = pixels[start];
    const rgb = parseInt(color.slice(1), 16);
    const rgba = Uint8Array.of(rgb >> 16, rgb >> 8, rgb, 255);
    const replacement = new Uint32Array(rgba.buffer)[0];
    if (target === replacement) return;
    remember();
    queue[0] = start;
    pixels[start] = replacement;
    spread(1, (_, to) => {
      if (areas[to] !== area || pixels[to] !== target) return false;
      pixels[to] = replacement;
      return true;
    });
    put(image);
    onChange();
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * width / rect.width,
      y: (event.clientY - rect.top) * height / rect.height
    };
  }

  function draw({ x, y }) {
    paper.beginPath();
    if (x === stroke.x && y === stroke.y) {
      paper.fillStyle = paper.strokeStyle;
      paper.arc(x, y, paper.lineWidth / 2, 0, Math.PI * 2);
      paper.fill();
    } else {
      paper.moveTo(stroke.x, stroke.y);
      paper.lineTo(x, y);
      paper.stroke();
    }
    stroke.x = x;
    stroke.y = y;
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
    stroke = { id: event.pointerId, ...p };
    paper.lineCap = 'round';
    paper.lineWidth = tool === 'eraser' ? 42 : 14;
    paper.strokeStyle = tool === 'eraser' ? '#ffffff' : color;
    draw(p);
  });

  canvas.addEventListener('pointermove', event => {
    if (stroke?.id === event.pointerId) draw(point(event));
  });

  function finish(event) {
    if (stroke?.id !== event.pointerId) return;
    stroke = null;
    onChange();
  }
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('lostpointercapture', finish);

  return {
    load, snapshot, restore,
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
