// Teste do rastreio no navegador (29/12): contas puras, testadas no node.
// O motor do 8th Wall dá, a cada quadro, a posição do celular em metros e
// pontos do cômodo vistos pela câmera. Aqui: grade de cubinhos de 15 cm do que
// já foi visto, separando parede, chão e teto, e a projeção na tela.

export const LADO = 0.15; // metros por cubinho
export const DISTANCIA_MAXIMA = 4; // pontos mais longe que isso não contam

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

// Chão: bem abaixo do celular; teto: bem acima; o resto é parede.
export function tipoDoPonto(y, alturaCelular) {
  if (y < alturaCelular - 0.9) return "chao";
  if (y > alturaCelular + 0.9) return "teto";
  return "parede";
}

// Marca um ponto visto. Devolve true se o cubinho é novo.
export function marcar(grade, ponto, camera) {
  const d = Math.hypot(ponto.x - camera.x, ponto.y - camera.y, ponto.z - camera.z);
  if (!(d > 0.2 && d < DISTANCIA_MAXIMA)) return false;
  const k = chaveDe(ponto);
  const c = grade.cubos.get(k);
  if (c) { c.vezes++; return false; }
  grade.cubos.set(k, {
    x: (Math.floor(ponto.x / LADO) + 0.5) * LADO,
    y: (Math.floor(ponto.y / LADO) + 0.5) * LADO,
    z: (Math.floor(ponto.z / LADO) + 0.5) * LADO,
    tipo: tipoDoPonto(ponto.y, alturaDoCelular(grade)),
    vezes: 1,
  });
  return true;
}

// Área aproximada vista, por tipo (cada cubinho vale uma face de 15x15 cm).
export function areas(grade) {
  const r = { parede: 0, chao: 0, teto: 0 };
  for (const c of grade.cubos.values()) r[c.tipo] += LADO * LADO;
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
