// Gera, a partir de assets/logo-original.png, todos os ícones e imagens do PWA.
// Uso: npm run icones
// Saídas (em /public):
//   logo.png            – logo completo cinza (fundo transparente)
//   logo-branco.png     – logo completo branco (para fundos escuros/azuis)
//   simbolo.png         – só o símbolo (sem o texto), cinza
//   simbolo-branco.png  – só o símbolo, branco
//   icons/icon-192.png, icons/icon-512.png      – ícone do app (símbolo branco sobre azul)
//   icons/maskable-512.png                      – ícone "maskable" (com margem de segurança)
//   icons/apple-touch-icon.png (180)            – iPhone
//   favicon.png (48) e favicon-32.png
//   splash/*.png                                – telas de abertura do iPhone
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PUB = new URL('../public/', import.meta.url);
const caminho = (p) => fileURLToPath(new URL(p, PUB));

// Cores lidas da configuração central (src/config/app.json)
const cfg = JSON.parse(readFileSync(new URL('../src/config/app.json', import.meta.url), 'utf8'));
const AZUL = cfg.cores.destaque;

mkdirSync(caminho('icons'), { recursive: true });
mkdirSync(caminho('splash'), { recursive: true });

const original = sharp(fileURLToPath(new URL('../assets/logo-original.png', import.meta.url))).ensureAlpha();
const { data, info } = await original.raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;

// Recolore todos os pixels visíveis para uma cor, mantendo a transparência
function recolorir(buf, [r, g, b]) {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i += C) {
    out[i] = r; out[i + 1] = g; out[i + 2] = b;
  }
  return out;
}

// Descobre onde termina o símbolo e começa o texto "ICB Caçador":
// procura, de baixo para cima, a maior faixa de linhas totalmente transparentes.
function linhaVazia(y) {
  for (let x = 0; x < W; x++) if (data[(y * W + x) * C + 3] > 10) return false;
  return true;
}
let melhorInicio = H, melhorTam = 0, atualInicio = -1;
for (let y = Math.floor(H * 0.5); y < H; y++) {
  if (linhaVazia(y)) {
    if (atualInicio < 0) atualInicio = y;
    const tam = y - atualInicio + 1;
    if (tam > melhorTam) { melhorTam = tam; melhorInicio = atualInicio; }
  } else atualInicio = -1;
}
const alturaSimbolo = melhorTam > 3 ? melhorInicio : Math.round(H * 0.78);
console.log(`Logo ${W}x${H}; símbolo termina na linha ${alturaSimbolo}`);

const rawOpts = { raw: { width: W, height: H, channels: C } };
const branco = recolorir(data, [255, 255, 255]);

await sharp(data, rawOpts).png().toFile(caminho('logo.png'));
await sharp(branco, rawOpts).png().toFile(caminho('logo-branco.png'));

const corte = { left: 0, top: 0, width: W, height: alturaSimbolo };
const simboloCinza = await sharp(data, rawOpts).extract(corte).trim().png().toBuffer();
const simboloBranco = await sharp(branco, rawOpts).extract(corte).trim().png().toBuffer();
await sharp(simboloCinza).toFile(caminho('simbolo.png'));
await sharp(simboloBranco).toFile(caminho('simbolo-branco.png'));

// Ícone quadrado: símbolo branco centralizado sobre fundo azul
async function icone(tamanho, proporcao, arquivo, fundo = AZUL, simbolo = simboloBranco) {
  const lado = Math.round(tamanho * proporcao);
  const s = await sharp(simbolo).resize(lado, lado, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
  await sharp({ create: { width: tamanho, height: tamanho, channels: 4, background: fundo } })
    .composite([{ input: s, gravity: 'center' }])
    .png()
    .toFile(caminho(arquivo));
}
await icone(192, 0.7, 'icons/icon-192.png');
await icone(512, 0.7, 'icons/icon-512.png');
await icone(512, 0.5, 'icons/maskable-512.png'); // zona segura de 80% → símbolo em 50%
await icone(180, 0.68, 'icons/apple-touch-icon.png');
await icone(48, 0.8, 'favicon.png');
await icone(32, 0.82, 'favicon-32.png');

// Splash do iPhone: logo completo branco centralizado sobre azul
const splashes = [
  [750, 1334], [1125, 2436], [1170, 2532], [1179, 2556], [1284, 2778], [1290, 2796], [828, 1792], [1242, 2688],
];
for (const [w, h] of splashes) {
  const lado = Math.round(w * 0.5);
  const logo = await sharp(branco, rawOpts).resize(lado, lado, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  await sharp({ create: { width: w, height: h, channels: 4, background: AZUL } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toFile(caminho(`splash/splash-${w}x${h}.png`));
}
console.log('Ícones gerados em /public.');
