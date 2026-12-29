// Teste do rastreio no navegador (29/12): contas puras, testadas no node.
//
// Como conta (Johann, 29/12: "Troca por esse"): conta pelo que a câmera
// enquadrou, não pelos pontos que ela achou. Os pontos que o motor do 8th
// Wall acha só servem para montar a caixa do cômodo (chão, teto e o contorno
// das paredes). Cada pedaço de 15 x 15 cm dessa caixa que entra no quadro da
// câmera fica amarelo. Vale igual para parede lisa ou com detalhe, porque não
// depende de textura.
//
// Qualidade (29/12): o pedaço só fica verde quando tem pelo menos duas vistas
// boas com uns 15° de diferença entre elas. Vista boa = quadro nítido (o
// celular não estava girando nem andando rápido) e perto o bastante para ter
// detalhe (até 2,5 m). É o que o 3D precisa: o mesmo pedaço de ângulos
// diferentes, sem borrão e com pixels suficientes.

export const LADO = 0.15; // metros por pedaço
export const DISTANCIA_MINIMA = 0.3;
export const DISTANCIA_MAXIMA = 4;
export const DISTANCIA_DETALHE = 2.5; // mais longe que isso, falta detalhe
export const ANGULO_ENTRE_VISTAS = 15; // graus
export const GIRO_TREMIDO = 40; // graus por segundo: acima disso o quadro borra
export const ANDAR_TREMIDO = 0.7; // metros por segundo
export const PE_DIREITO_PADRAO = 2.6; // quando o teto liso não deu ponto nenhum
const COS_ENTRE_VISTAS = Math.cos((ANGULO_ENTRE_VISTAS * Math.PI) / 180);
const COS_REPETIDA = Math.cos((5 * Math.PI) / 180);

export const chaveDe = (p) =>
  `${Math.floor(p.x / LADO)},${Math.floor(p.y / LADO)},${Math.floor(p.z / LADO)}`;

const pontoInterno = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

// Verde quando duas vistas boas têm pelo menos 15° de diferença.
export function corDoCubo(c) {
  for (let i = 0; i < c.boas.length; i++)
    for (let j = i + 1; j < c.boas.length; j++) if (pontoInterno(c.boas[i], c.boas[j]) <= COS_ENTRE_VISTAS) return "verde";
  return "amarelo";
}

// O que falta num pedaço amarelo, para a seta dizer.
export function motivo(c) {
  if (!c) return "sem-cor";
  if (corDoCubo(c) === "verde") return null;
  if (c.boas.length) return "outro-angulo";
  return c.tremidas >= c.longe ? "devagar" : "perto";
}

// Quadro tremido? Pelo giro e pela andada entre duas poses (tempos em ms).
export function quadroTremido(anterior, atual) {
  if (!anterior) return false;
  const dt = (atual.t - anterior.t) / 1000;
  if (!(dt > 0 && dt < 1)) return false;
  const d = Math.abs(anterior.q.x * atual.q.x + anterior.q.y * atual.q.y + anterior.q.z * atual.q.z + anterior.q.w * atual.q.w);
  const giro = (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI / dt;
  const andou = Math.hypot(atual.p.x - anterior.p.x, atual.p.y - anterior.p.y, atual.p.z - anterior.p.z) / dt;
  return giro > GIRO_TREMIDO || andou > ANDAR_TREMIDO;
}

export function novaGrade() {
  return { cubos: new Map(), pontos: [], cameras: [] };
}

// Chão, teto ou parede pela direção do ponto visto a partir do celular: mais
// de 45° para baixo é chão, mais de 45° para cima é teto.
export function tipoDoPonto(ponto, camera) {
  const d = Math.hypot(ponto.x - camera.x, ponto.y - camera.y, ponto.z - camera.z) || 1;
  const s = (ponto.y - camera.y) / d;
  if (s < -Math.SQRT1_2) return "chao";
  if (s > Math.SQRT1_2) return "teto";
  return "parede";
}

// Guarda um ponto achado pelo motor (só para montar a caixa).
export function registrarPonto(grade, ponto, camera) {
  const d = Math.hypot(ponto.x - camera.x, ponto.y - camera.y, ponto.z - camera.z);
  if (!(d > 0.2 && d < 6)) return false;
  grade.pontos.push({ x: ponto.x, y: ponto.y, z: ponto.z, tipo: tipoDoPonto(ponto, camera) });
  if (grade.pontos.length > 4000) grade.pontos.splice(0, grade.pontos.length - 4000);
  return true;
}

export function registrarCamera(grade, p) {
  const ultima = grade.cameras.at(-1);
  if (!ultima || Math.hypot(p.x - ultima.x, p.z - ultima.z) > 0.2) grade.cameras.push({ x: p.x, y: p.y, z: p.z });
  if (grade.cameras.length > 2000) grade.cameras.shift();
}

const quantil = (v, q) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };

function contorno(pontos) {
  const p = [...pontos].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return [];
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const meia = (lista) => {
    const h = [];
    for (const q of lista) {
      while (h.length >= 2 && cruz(h.at(-2), h.at(-1), q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return meia(p).concat(meia([...p].reverse()));
}

function areaDoPoligono(pol) {
  let a = 0;
  for (let i = 0; i < pol.length; i++) { const [x0, z0] = pol[i], [x1, z1] = pol[(i + 1) % pol.length]; a += x0 * z1 - x1 * z0; }
  return Math.abs(a) / 2;
}

export function dentro(pol, x, z) {
  if (pol.length < 3) return false;
  let sinal = 0;
  for (let i = 0; i < pol.length; i++) {
    const [ax, az] = pol[i], [bx, bz] = pol[(i + 1) % pol.length];
    const c = (bx - ax) * (z - az) - (bz - az) * (x - ax);
    if (Math.abs(c) < 1e-9) continue;
    if (!sinal) sinal = Math.sign(c);
    else if (Math.sign(c) !== sinal) return false;
  }
  return true;
}

// Caixa do cômodo: chão (pontos de chão mais baixos; sem eles, 1,4 m abaixo do
// celular), teto (pontos de teto mais altos; teto liso sem ponto = chão +
// 2,6 m) e o contorno das paredes visto de cima (pontos de parede e o caminho
// do celular). null enquanto o contorno for menor que 1 m².
export function montarCaixa(grade) {
  const chaos = grade.pontos.filter((p) => p.tipo === "chao").map((p) => p.y);
  const tetos = grade.pontos.filter((p) => p.tipo === "teto").map((p) => p.y);
  const alturasCam = grade.cameras.map((c) => c.y);
  if (!alturasCam.length) return null;
  const chao = chaos.length >= 3 ? quantil(chaos, 0.1) : quantil(alturasCam, 0.5) - 1.4;
  const teto = tetos.length >= 3 ? quantil(tetos, 0.9) : chao + PE_DIREITO_PADRAO;
  const xz = grade.pontos.filter((p) => p.tipo === "parede").map((p) => [p.x, p.z]).concat(grade.cameras.map((c) => [c.x, c.z]));
  const pol = contorno(xz);
  if (pol.length < 3 || areaDoPoligono(pol) < 1) return null;
  return { chao, teto: Math.max(teto, chao + 1.8), contorno: pol, area: areaDoPoligono(pol) };
}

// Pedaços de 15 x 15 cm da caixa, cada um com o centro e a normal (para dentro).
export function pedacosDaCaixa(caixa) {
  const out = [];
  const { chao, teto, contorno: pol } = caixa;
  const xs = pol.map((p) => p[0]), zs = pol.map((p) => p[1]);
  for (let i = Math.floor(Math.min(...xs) / LADO); i <= Math.floor(Math.max(...xs) / LADO); i++)
    for (let k = Math.floor(Math.min(...zs) / LADO); k <= Math.floor(Math.max(...zs) / LADO); k++) {
      const x = (i + 0.5) * LADO, z = (k + 0.5) * LADO;
      if (!dentro(pol, x, z)) continue;
      out.push({ x, y: chao, z, tipo: "chao", n: { x: 0, y: 1, z: 0 } });
      out.push({ x, y: teto, z, tipo: "teto", n: { x: 0, y: -1, z: 0 } });
    }
  // Centro do contorno, para a normal das paredes apontar para dentro.
  const cx = xs.reduce((s, v) => s + v, 0) / xs.length, cz = zs.reduce((s, v) => s + v, 0) / zs.length;
  for (let j = 0; j < pol.length; j++) {
    const [ax, az] = pol[j], [bx, bz] = pol[(j + 1) % pol.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    let nx = -(bz - az) / L, nz = (bx - ax) / L;
    if ((cx - ax) * nx + (cz - az) * nz < 0) { nx = -nx; nz = -nz; }
    for (let s = LADO / 2; s < L; s += LADO)
      for (let y = chao + LADO / 2; y < teto; y += LADO)
        out.push({ x: ax + ((bx - ax) * s) / L, y, z: az + ((bz - az) * s) / L, tipo: "parede", n: { x: nx, y: 0, z: nz } });
  }
  return out;
}

// Um quadro da câmera: todo pedaço que entrou no quadro, de frente o bastante
// e a menos de 4 m, ganha esta vista. Devolve quantos mudaram de cor (de nada
// para amarelo, ou de amarelo para verde).
export function enquadrar(grade, pedacos, camera, projecao, vista, largura, altura, tremido = false) {
  let mudou = 0;
  for (const p of pedacos) {
    const dx = camera.x - p.x, dy = camera.y - p.y, dz = camera.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < DISTANCIA_MINIMA || d > DISTANCIA_MAXIMA) continue;
    if ((dx * p.n.x + dy * p.n.y + dz * p.n.z) / d < 0.25) continue; // muito de lado (mais de ~75°)
    const s = projetar(p, projecao, vista, largura, altura);
    if (!s || s.x < 0 || s.y < 0 || s.x > largura || s.y > altura) continue;
    const k = chaveDe(p);
    let c = grade.cubos.get(k);
    let novo = false;
    if (!c) {
      c = { x: p.x, y: p.y, z: p.z, tipo: p.tipo, boas: [], tremidas: 0, longe: 0 };
      grade.cubos.set(k, c);
      novo = true;
    }
    const eraVerde = !novo && corDoCubo(c) === "verde";
    if (tremido) c.tremidas++;
    else if (d > DISTANCIA_DETALHE) c.longe++;
    else {
      const dir = { x: dx / d, y: dy / d, z: dz / d };
      if (c.boas.length < 12 && !c.boas.some((b) => pontoInterno(b, dir) > COS_REPETIDA)) c.boas.push(dir);
    }
    if (novo || (!eraVerde && corDoCubo(c) === "verde")) mudou++;
  }
  return mudou;
}

// m² já verdes, por tipo, contando só os pedaços da caixa atual.
export function areas(grade, pedacos = null) {
  const r = { parede: 0, chao: 0, teto: 0 };
  const lista = pedacos ? pedacos.map((p) => grade.cubos.get(chaveDe(p))).filter(Boolean) : [...grade.cubos.values()];
  const vistos = new Set();
  for (const c of lista) {
    if (vistos.has(c)) continue;
    vistos.add(c);
    if (corDoCubo(c) === "verde") r[c.tipo] += LADO * LADO;
  }
  return r;
}

// Pedaços da caixa que ainda não estão verdes (alvos da seta).
export function faltando(grade, pedacos) {
  return pedacos.filter((p) => { const c = grade.cubos.get(chaveDe(p)); return !c || corDoCubo(c) !== "verde"; });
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
export function alvoMaisPerto(camera, direcaoAtual, grade, bussola, pedacosFaltando = null) {
  let melhor = null;
  const tentar = (dir, tipo, falta = null) => {
    const a = angulo(direcaoAtual, dir);
    // Pedaço amarelo pode estar na tela (a seta diz o que falta ali); o sem
    // cor só vira alvo fora da tela (~20° de folga).
    if ((tipo === "amarelo" || a > 0.35) && (!melhor || a < melhor.a)) melhor = { a, direcao: dir, tipo, falta };
  };
  // Com a caixa montada, os alvos são os pedaços que faltam; antes dela, as
  // direções nunca olhadas.
  if (pedacosFaltando) {
    for (const p of pedacosFaltando) {
      const c = grade.cubos.get(chaveDe(p));
      tentar({ x: p.x - camera.x, y: p.y - camera.y, z: p.z - camera.z }, c ? "amarelo" : "sem-cor", motivo(c));
    }
  } else {
    for (let f = 0; f < FAIXAS.length - 1; f++)
      for (let r = 0; r < FATIAS; r++) if (!bussola.has(`${f},${r}`)) tentar(centroDoBin(f, r), "sem-cor");
  }
  return melhor && { direcao: melhor.direcao, tipo: melhor.tipo, falta: melhor.falta };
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

// ---------- próxima posição (29/12, forma escolhida depois da pesquisa) ----------
// A pessoa grava livre; quando para de aparecer coisa nova, o sistema calcula
// onde ficar e para onde apontar para fechar o que falta, e mostra um alvo no
// chão ("fique aqui") e um quadro ("aponte para lá"). O alvo é uma zona, não um
// ponto exato: qualquer quadro de dentro dela, apontando perto da direção,
// serve. A conta é geométrica (cobertura e ângulo), roda no celular sem GPU.

const RUMOS = 12;
const ALTURAS_DO_OLHAR = [-60, -30, 0, 30, 60]; // graus: chão, meio, parede, meio, teto
const COS_ABERTURA = Math.cos((30 * Math.PI) / 180); // cone de ~60° do quadro

export const ZONA_DO_ALVO = 0.4; // metros
export const MIRA_DO_ALVO = 20; // graus

function direcaoDe(rumoGraus, alturaGraus) {
  const r = (rumoGraus * Math.PI) / 180, a = (alturaGraus * Math.PI) / 180;
  return { x: Math.cos(a) * Math.sin(r), y: Math.sin(a), z: -Math.cos(a) * Math.cos(r) };
}

// Quanto um quadro dessa posição e direção acrescentaria: pedaços que ainda
// não estão verdes, dentro do cone, de frente, perto o bastante e vistos de um
// ângulo novo (15° ou mais longe das vistas boas que o pedaço já tem).
export function ganhoDaVista(grade, pedacos, pos, dir) {
  let ganho = 0;
  for (const p of pedacos) {
    const vx = p.x - pos.x, vy = p.y - pos.y, vz = p.z - pos.z;
    const d = Math.hypot(vx, vy, vz);
    if (d < DISTANCIA_MINIMA || d > DISTANCIA_DETALHE) continue;
    if ((vx * dir.x + vy * dir.y + vz * dir.z) / d < COS_ABERTURA) continue;
    if (-(vx * p.n.x + vy * p.n.y + vz * p.n.z) / d < 0.25) continue;
    const c = grade.cubos.get(chaveDe(p));
    if (c && corDoCubo(c) === "verde") continue;
    const nova = { x: -vx / d, y: -vy / d, z: -vz / d };
    if (c && c.boas.some((b) => pontoInterno(b, nova) > COS_ENTRE_VISTAS)) continue;
    ganho++;
  }
  return ganho;
}

// Melhor próxima posição: ganho dividido pelo caminho até lá (andar 2 m pesa
// como metade do ganho). null quando nada mais vale a pena (cômodo completo).
export function proximaPosicao(grade, pedacos, caixa, camera, { minimo = 12 } = {}) {
  if (!caixa || !pedacos.length) return null;
  // Conta de tamanho fixo, para não travar o celular em cômodo grande: até ~40
  // posições e ~900 pedaços de amostra, qualquer que seja o tamanho.
  const passo = Math.max(0.5, Math.sqrt(caixa.area / 40));
  const salto = Math.max(3, Math.ceil(pedacos.length / 900));
  const amostra = pedacos.filter((_, i) => i % salto === 0);
  const pol = caixa.contorno;
  const xs = pol.map((p) => p[0]), zs = pol.map((p) => p[1]);
  const altura = Math.min(caixa.teto - 0.4, Math.max(caixa.chao + 1.1, camera.y));
  let melhor = null;
  for (let x = Math.min(...xs) + 0.3; x <= Math.max(...xs) - 0.3; x += passo)
    for (let z = Math.min(...zs) + 0.3; z <= Math.max(...zs) - 0.3; z += passo) {
      if (!dentro(pol, x, z)) continue;
      const pos = { x, y: altura, z };
      const caminho = Math.hypot(x - camera.x, z - camera.z);
      for (let r = 0; r < RUMOS; r++)
        for (const a of ALTURAS_DO_OLHAR) {
          const dir = direcaoDe((r * 360) / RUMOS, a);
          const ganho = ganhoDaVista(grade, amostra, pos, dir) * salto;
          const nota = ganho / (1 + caminho / 4);
          if (ganho >= minimo && (!melhor || nota > melhor.nota)) melhor = { pos, dir, ganho, nota };
        }
    }
  return melhor;
}

// Onde a pessoa está em relação ao alvo.
export function situacaoNoAlvo(alvo, pose) {
  const longe = Math.hypot(pose.p.x - alvo.pos.x, pose.p.z - alvo.pos.z);
  if (longe > ZONA_DO_ALVO) return { etapa: "ir", longe };
  const f = frente(pose.q);
  const graus = (Math.acos(Math.max(-1, Math.min(1, pontoInterno(f, alvo.dir)))) * 180) / Math.PI;
  return { etapa: graus <= MIRA_DO_ALVO ? "mirando" : "apontar", longe, graus };
}
