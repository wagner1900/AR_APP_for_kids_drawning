const pages = [
  ['Braquiossauro', 'Jurássico', 'Com seu pescoço comprido, o braquiossauro alcançava as folhas das árvores mais altas. Ele viveu na América do Norte há cerca de 150 milhões de anos.'],
  ['Tricerátops', 'Cretáceo', 'Já contou os chifres dele? O tricerátops tinha dois sobre os olhos e um no nariz. Usava o bico para cortar as plantas que comia.'],
  ['Estegossauro', 'Jurássico', 'As placas nas costas do estegossauro eram feitas de osso. Ele comia plantas e podia se defender com os espinhos da cauda.'],
  ['T. rex', 'Cretáceo', 'O tiranossauro tinha braços curtinhos e pernas enormes. Quando caminhava, sua cauda longa ajudava a equilibrar o corpo.'],
  ['Jesus', 'Lucas 15:3–7', 'Jesus contou a história de um pastor que foi procurar uma ovelhinha perdida. Quando a encontrou, ficou tão feliz que chamou os amigos para comemorar!'],
  ['Sansão', 'Juízes 16:1–3', 'Sansão era muito forte. Uma noite, ele levantou os portões da cidade de Gaza, colocou tudo nos ombros e levou até o alto de uma colina.'],
  ['Elias', '1 Reis 17:2–6', 'Durante uma seca, Elias ficou perto do riacho de Querite. Ele bebia água do riacho, e Deus mandava corvos levar comida de manhã e à tarde.'],
  ['Eliseu', '2 Reis 4:1–7', 'Eliseu pediu a uma mãe que juntasse vasilhas vazias com os vizinhos. Com um pouquinho de azeite, ela encheu todas as vasilhas e pôde cuidar da família.'],
  ['Daniel', 'Daniel 6:16–23', 'Daniel continuou a orar mesmo quando isso era proibido. Na cova dos leões, Deus enviou um anjo para protegê-lo. Pela manhã, Daniel saiu de lá sem um arranhão!'],
  ['Noé', 'Gênesis 8:6–12 e 9:12–17', 'Depois da chuva, uma pomba voltou à arca de Noé com uma folha de oliveira. Mais tarde, Deus colocou o arco-íris nas nuvens como sinal de sua promessa.'],
  ['Ester', 'Ester 4–8', 'A rainha Ester descobriu que seu povo corria perigo. Mesmo com medo, teve coragem de falar com o rei e pedir ajuda para proteger as pessoas.'],
  ['Davi', '1 Samuel 16:11–23', 'Davi cuidava de ovelhas e sabia tocar harpa. Sua música ajudava o rei Saul a se sentir melhor quando estava aflito.']
];
const colors = [
  ['#ff505d', 'Vermelho'], ['#ff932f', 'Laranja'], ['#ffcf26', 'Amarelo'],
  ['#9cdb37', 'Verde-claro'], ['#25bf85', 'Verde'], ['#27c9dc', 'Turquesa'],
  ['#4089ff', 'Azul'], ['#9154ed', 'Roxo'], ['#ff68ac', 'Rosa'],
  ['#ffc59b', 'Pêssego'], ['#aa694b', 'Marrom'], ['#303149', 'Preto']
];
const tips = {
  fill: 'Escolha uma cor e toque em uma parte do desenho para pintar!',
  pencil: 'Deslize o dedo ou o mouse para criar linhas, pintinhas e listras!',
  eraser: 'Passe a borracha onde quiser apagar. Os contornos ficam no lugar!'
};
const $ = selector => document.querySelector(selector);
const canvas = $('#drawingCanvas');
const painting = createPainting(canvas, updateActions);
const dialog = $('#factDialog');
const choices = $('.choices');
const tabs = [$('#dinos'), $('#biblia')];
const sheets = ['dinos', 'biblia-1', 'biblia-2'];
const drafts = new Map();
const lastPage = [0, 4];
const FREE = 'free';
let current = null;
let requested;
let modelTool = 'fill';
let collection = -1;
let tool = 'fill';

let feedbackTimer;
function updateActions() {
  $('#smoothFeedback').textContent = '';
  $('#smoothBtn').disabled = !painting.canSmooth();
  $('#undoBtn').disabled = !painting.hasUndo();
}

function showCollection(group) {
  collection = group;
  tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', i === group));
  choices.replaceChildren();
  for (let i = group * 4; i < (group ? pages.length : 4); i++) {
    const card = document.createElement('button');
    const sheet = sheets[Math.floor(i / 4)];
    card.dataset.index = i;
    card.className = 'card';
    card.innerHTML = `<span class="thumb" style="background-image:url(assets/${sheet}-cor.png)"></span>
      ${pages[i][0]}<svg><use href="#check"/></svg>`;
    card.onclick = () => selectPage(i);
    choices.append(card);
  }
  choices.scrollTop = choices.scrollLeft = 0;
}

// Each sheet contains four illustrations. The lower pair on the first Bible
// sheet meets slightly left of center, so give the jars a little extra room.
function getOutline(sheet, index) {
  const size = sheet.naturalWidth;
  const half = size / 2;
  const split = index === 6 || index === 7 ? Math.round(size * .475) : half;
  const x = index % 2 ? split : 0;
  const y = index % 4 >= 2 ? half : 0;
  const w = index % 2 ? size - split : split;
  const page = document.createElement('canvas');
  page.width = canvas.width;
  page.height = canvas.height;
  const ctx = page.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, page.width, page.height);
  const scale = (page.width - 16) / Math.max(w, half);
  ctx.drawImage(sheet, x, y, w, half, (page.width - w * scale) / 2,
    (page.height - half * scale) / 2, w * scale, half * scale);
  return page;
}

async function selectPage(index) {
  if (current === index) return;
  requested = index;
  const free = index === FREE;
  $('#smoothBtn').hidden = !free;
  $('#smoothFeedback').textContent = '';
  $('#freeDraw').setAttribute('aria-pressed', free);
  if (!free) {
    const group = index < 4 ? 0 : 1;
    if (group !== collection) showCollection(group);
    lastPage[group] = index;
  }
  for (const card of choices.children) {
    const selected = Number(card.dataset.index) === index;
    card.setAttribute('aria-pressed', selected);
    if (selected) {
      const box = card.getBoundingClientRect();
      const list = choices.getBoundingClientRect();
      if (box.top < list.top || box.bottom > list.bottom || box.left < list.left || box.right > list.right) {
        choices.scrollBy({ left: box.left - list.left, top: box.top - list.top });
      }
    }
  }
  if (current !== null) drafts.set(current, painting.snapshot());
  if (free) {
    modelTool = tool;
    chooseTool('pencil');
  } else if (current === FREE) {
    chooseTool(modelTool);
  }
  current = null;
  const name = free ? 'Desenho livre' : pages[index][0];
  $('#currentName').textContent = name;
  canvas.setAttribute('aria-label', 'Desenho para pintar — ' + name);
  const status = $('#status');
  $('#saveBtn').disabled = $('#printBtn').disabled = true;
  status.textContent = 'Preparando o desenho…';
  $('.studio').setAttribute('aria-busy', 'true');
  try {
    let outline = null;
    if (!free) {
      const sheet = new Image();
      sheet.src = 'assets/' + sheets[Math.floor(index / 4)] + '.png';
      await sheet.decode();
      if (requested !== index || current === index) return;
      outline = getOutline(sheet, index);
    }
    painting.load(outline);
    if (drafts.get(index)) painting.restore(drafts.get(index));
    updateActions();
    current = index;
    status.textContent = '';
    $('#saveBtn').disabled = $('#printBtn').disabled = false;
    $('.studio').setAttribute('aria-busy', 'false');
  } catch (error) {
    console.error(error);
    if (requested === index && current === null) {
      status.textContent = 'Não foi possível abrir o desenho. Toque na miniatura para tentar de novo.';
    }
  }
}

function chooseTool(value) {
  tool = value;
  painting.setTool(tool);
  const freeTips = {
    eraser: 'Passe a borracha sobre os traços que quiser apagar.',
    pencil: 'Desenhe como quiser e toque em Suavizar para diminuir o tremido.'
  };
  $('#tipText').textContent = requested === FREE ? freeTips[tool] ?? tips[tool] : tips[tool];
  document.querySelectorAll('[data-tool]').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.tool === tool);
  });
}

function chooseColor(hex) {
  painting.setColor(hex);
  if (tool === 'eraser') chooseTool('pencil');
  $('.studio').style.setProperty('--paint', hex);
  $('#customColor').value = hex;
  document.querySelectorAll('.color').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.color === hex);
  });
  $('.custom').classList.toggle('selected', !colors.some(([value]) => value === hex));
}

$('#freeDraw').onclick = () => selectPage(FREE);
tabs.forEach((tab, i) => tab.onclick = () => selectPage(lastPage[i]));
document.querySelectorAll('[data-tool]').forEach(button => {
  button.onclick = () => chooseTool(button.dataset.tool);
});
for (const [hex, name] of colors) {
  const button = document.createElement('button');
  button.className = 'color';
  button.dataset.color = hex;
  button.style.setProperty('--color', hex);
  button.setAttribute('aria-label', name);
  button.title = name;
  button.innerHTML = '<svg><use href="#check"/></svg>';
  button.onclick = () => chooseColor(hex);
  $('.colors').insertBefore(button, $('.custom'));
}
$('#customColor').oninput = event => chooseColor(event.target.value);
$('#smoothBtn').onclick = () => {
  if (current !== FREE || !painting.canSmooth()) return;
  const feedback = $('#smoothFeedback');
  feedback.textContent = painting.smooth()
    ? 'Traços suavizados! Use Desfazer para voltar.'
    : 'Mantivemos o desenho original para não espalhar a tinta.';
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 3200);
};
$('#undoBtn').onclick = () => painting.undo();
$('#clearBtn').onclick = () => painting.clear();
$('#printBtn').onclick = () => { if (current !== null) window.print(); };
$('#saveBtn').onclick = () => {
  if (current === null) return;
  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = 'DinoTraço - ' + $('#currentName').textContent + '.png';
  link.click();
};
$('#finishBtn').onclick = () => {
  if (current === null) return;
  $('#artwork').src = canvas.toDataURL();
  const free = current === FREE;
  $('#nextDino').textContent = free ? 'Nova folha' : 'Próximo desenho →';
  if (free) {
    $('#subject').textContent = 'Desenho livre';
    $('#fact').textContent = 'Que nome você daria à sua obra? Para guardar uma cópia, volte e toque em Baixar.';
  } else {
    const [name, reference, story] = pages[current];
    $('#subject').textContent = name + ' · ' + reference;
    $('#fact').textContent = story;
  }
  dialog.showModal();
};
$('#closeDialog').onclick = () => dialog.close();
$('#nextDino').onclick = () => {
  dialog.close();
  if (current === FREE) {
    painting.clear();
    chooseTool('pencil');
    return;
  }
  selectPage(current + 1 === (collection ? pages.length : 4) ? collection * 4 : current + 1);
};
dialog.onclick = event => { if (event.target === dialog) dialog.close(); };

chooseTool('fill');
chooseColor(colors[4][0]);
selectPage(0);
