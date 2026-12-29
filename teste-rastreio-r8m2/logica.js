// Teste do rastreio no navegador (29/12): contas puras, testadas no node.
// O motor do 8th Wall dá, a cada quadro, a posição do celular em metros e
// pontos do cômodo vistos pela câmera. Aqui: grade de cubinhos de 15 cm do que
// já foi visto, separando parede, chão e teto, e a projeção na tela.

export const LADO = 0.15; // metros por cubinho
export const DISTANCIA_MAXIMA = 4; // pontos mais longe que isso não contam
// Johann (29/12): "Se tiver fraca fica amarela." Para o 3D, o que vale é ver
// o mesmo pedaço de lugares diferentes. Cubinho visto de um lugar só fica
// amarelo; visto de 2 lugares a pelo menos 30 cm um do outro, verde.
export const LUGARES_PARA_VERDE = 2;
const LUGAR = 0.3; // metros
const lugarDe = (c) => `${Math.floor(c.x / LUGAR)},${Math.floor(c.y / LUGAR)},${Math.floor(c.z / LUGAR)}`;
export const corDoCubo = (c) => (c.lugares.size >= LUGARES_PARA_VERDE ? "verde" : "amarelo");

export const chaveDe = (p) =>
  `${Math.floor(p.x / LADO)},${Math.floor(p.y / LADO)},${Math.floor(p.z / LADO)}`;

export function novaGrade() {
  return { cubos: new Map(), alturas: [] };
}

// Altura típica do celular (mediana das últimas leituras).
export function alturaDoCelular(grade) {
  const a = [...grade.alturas].sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
}

export function registrarAltura(grade, y) {
  grade.alturas.push(y);
  if (grade.alturas.length > 300) grade.alturas.shift();
}

// Chão, teto ou parede pela direção do ponto visto a partir do celular: mais
// de 45° para baixo é chão, mais de 45° para cima é teto. Não depende da altura
// do pé-direito nem de onde o motor pôs o zero.
export function tipoDoPonto(ponto, camera) {
  const d = Math.hypot(ponto.x - camera.x, ponto.y - camera.y, ponto.z - camera.z) || 1;
  const s = (ponto.y - camera.y) / d;
  if (s < -Math.SQRT1_2) return "chao";
  if (s > Math.SQRT1_2) return "teto";
  return "parede";
}

// Marca um ponto visto. Devolve true se o cubinho é novo, "verde" se acabou
// de ficar verde, false se nada mudou.
export function marcar(grade, ponto, camera) {
  const d = Math.hypot(ponto.x - camera.x, ponto.y - camera.y, ponto.z - camera.z);
  if (!(d > 0.2 && d < DISTANCIA_MAXIMA)) return false;
  const k = chaveDe(ponto);
  const c = grade.cubos.get(k);
  if (c) {
    const antes = corDoCubo(c);
    c.lugares.add(lugarDe(camera));
    return antes === "amarelo" && corDoCubo(c) === "verde" ? "verde" : false;
  }
  grade.cubos.set(k, {
    x: (Math.floor(ponto.x / LADO) + 0.5) * LADO,
    y: (Math.floor(ponto.y / LADO) + 0.5) * LADO,
    z: (Math.floor(ponto.z / LADO) + 0.5) * LADO,
    tipo: tipoDoPonto(ponto, camera),
    lugares: new Set([lugarDe(camera)]),
  });
  return true;
}

// Área aproximada vista o suficiente (só o verde), por tipo (cada cubinho vale uma face de 15x15 cm).
export function areas(grade) {
  const r = { parede: 0, chao: 0, teto: 0 };
  for (const c of grade.cubos.values()) if (corDoCubo(c) === "verde") r[c.tipo] += LADO * LADO;
  return r;
}

// Matriz 4x4 (coluna por coluna, como no WebGL) da pose do celular.
export function matrizDaPose(p, q) {
  const { x, y, z, w } = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    p.x, p.y, p.z, 1,
  ];
}

// Inversa de uma pose rígida (rotação + posição).
export function inverterPose(m) {
  const r = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const t = [m[12], m[13], m[14]];
  return [
    r[0], r[3], r[6], 0,
    r[1], r[4], r[7], 0,
    r[2], r[5], r[8], 0,
    -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]),
    -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]),
    -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]),
    1,
  ];
}

const vezes = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i] * v[3]);

// Ponto do mundo → pixel na tela (ou null se atrás da câmera/fora).
export function projetar(ponto, projecao, vista, largura, altura) {
  const c = vezes(vista, [ponto.x, ponto.y, ponto.z, 1]);
  if (c[2] >= -0.05) return null; // atrás da câmera
  const k = vezes(projecao, c);
  if (k[3] <= 0) return null;
  const nx = k[0] / k[3];
  const ny = k[1] / k[3];
  if (nx < -1.2 || nx > 1.2 || ny < -1.2 || ny > 1.2) return null;
  return { x: ((nx + 1) / 2) * largura, y: ((1 - ny) / 2) * altura, profundidade: -c[2] };
}

export const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Quadros por segundo das últimas leituras (tempos em ms).
export function quadrosPorSegundo(tempos) {
  if (tempos.length < 2) return 0;
  const ms = tempos.at(-1) - tempos[0];
  return ms > 0 ? ((tempos.length - 1) * 1000) / ms : 0;
}

// ---------- avisos (Johann, 29/12: "Coloca assim") ----------
// Três avisos que só aparecem quando precisa: começar pela porta, seta para a
// parte amarela ou sem cor mais perto (teto e chão incluídos) e "volte para
// onde já está verde" quando o rastreio se perde.

// Para onde a câmera olha (o motor usa y para cima e a câmera olhando para -z).
export function frente({ x, y, z, w }) {
  return { x: -2 * (x * z + w * y), y: -2 * (y * z - w * x), z: -(1 - 2 * (x * x + y * y)) };
}

// Bússola de direções: 12 fatias em volta x 5 faixas de altura (a de cima é o
// teto, a de baixo é o chão). Direção nunca olhada = parte "sem cor".
const FATIAS = 12;
const FAIXAS = [-90, -54, -18, 18, 54, 90];
const grau = 180 / Math.PI;
const binDe = (d) => {
  const n = Math.hypot(d.x, d.y, d.z) || 1;
  const alt = Math.asin(Math.max(-1, Math.min(1, d.y / n))) * grau;
  const rumo = ((Math.atan2(d.x, -d.z) * grau) + 360) % 360;
  let f = FAIXAS.findIndex((v, i) => alt >= v && alt < FAIXAS[i + 1]);
  if (f < 0) f = FAIXAS.length - 2;
  return { f, r: Math.floor(rumo / (360 / FATIAS)) % FATIAS };
};
const centroDoBin = (f, r) => {
  const alt = ((FAIXAS[f] + FAIXAS[f + 1]) / 2) / grau;
  const rumo = ((r + 0.5) * (360 / FATIAS)) / grau;
  return { x: Math.cos(alt) * Math.sin(rumo), y: Math.sin(alt), z: -Math.cos(alt) * Math.cos(rumo) };
};

export function novaBussola() {
  return new Set();
}
export function olhar(bussola, direcao) {
  const { f, r } = binDe(direcao);
  bussola.add(`${f},${r}`);
}
// Fração das direções já olhadas.
export const fracaoOlhada = (bussola) => bussola.size / (FATIAS * (FAIXAS.length - 1));

const angulo = (a, b) => {
  const na = Math.hypot(a.x, a.y, a.z) || 1;
  const nb = Math.hypot(b.x, b.y, b.z) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (na * nb))));
};

// Alvo da seta: a direção amarela ou sem cor mais perto de onde a câmera olha.
// Devolve { direcao, tipo: "amarelo" | "sem-cor" } ou null quando está tudo verde.
export function alvoMaisPerto(camera, direcaoAtual, grade, bussola) {
  let melhor = null;
  const tentar = (dir, tipo) => {
    const a = angulo(direcaoAtual, dir);
    if (a > 0.35 && (!melhor || a < melhor.a)) melhor = { a, direcao: dir, tipo }; // ~20°: já está na tela
  };
  for (const c of grade.cubos.values()) {
    if (corDoCubo(c) === "amarelo") tentar({ x: c.x - camera.x, y: c.y - camera.y, z: c.z - camera.z }, "amarelo");
  }
  for (let f = 0; f < FAIXAS.length - 1; f++)
    for (let r = 0; r < FATIAS; r++) if (!bussola.has(`${f},${r}`)) tentar(centroDoBin(f, r), "sem-cor");
  return melhor && { direcao: melhor.direcao, tipo: melhor.tipo };
}

// Seta na tela: ângulo (radianos, 0 = para a direita, sentido da tela) para
// onde virar, a partir do alvo projetado. Se o alvo está atrás, vira para o
// lado mais curto.
export function anguloDaSeta(alvoNaTela, centro, direcaoAtual, alvo) {
  if (alvoNaTela) return Math.atan2(alvoNaTela.y - centro.y, alvoNaTela.x - centro.x);
  const rumoAtual = Math.atan2(direcaoAtual.x, -direcaoAtual.z);
  const rumoAlvo = Math.atan2(alvo.x, -alvo.z);
  let d = rumoAlvo - rumoAtual;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d >= 0 ? 0 : Math.PI;
}
