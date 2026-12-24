// Captura guiada do anúncio: contas que não dependem da tela.
// Tudo aqui é função pura, para os testes rodarem sem celular.
//
// Pedidos do Johann (23-24/12, por voz):
// - uma volta por cômodo, devagar, celular entre o peito e o rosto;
// - em pé com uma mão (direita ou esquerda) ou deitado com as duas;
// - a pessoa diz o nome do cômodo ao entrar ("Em qual cômodo você está?");
// - sensores do celular para posição, distância e escala, para a planta;
// - escala cruzando várias réguas padrão, nunca uma só ("às vezes a porta
//   não é do tamanho"), e descartando a que não bate com as outras.

export const FATIAS = 24; // anel de direções, 15° cada
export const TEMPO_POR_FATIA = 0.7; // segundos de imagem boa por fatia
export const GIRO_MAXIMO = 45; // graus por segundo; acima disso, "devagar"
export const INCLINACAO_MAXIMA = 35; // graus acima ou abaixo da parede
export const COMODO_COMPLETO = 0.9; // fração do anel para dar o cômodo por feito

const rad = Math.PI / 180;
const normalizar = (g) => ((g % 360) + 360) % 360;

export function diferenca(a, b) {
  const d = normalizar(a - b);
  return d > 180 ? d - 360 : d;
}

// Para onde a câmera de trás aponta, a partir do giroscópio (alpha, beta,
// gamma do evento deviceorientation). Funciona com o celular em pé ou
// deitado, porque usa a rotação inteira e não só o beta.
// rumo: 0-360 em volta do cômodo; inclinacao: + para cima, - para baixo.
export function direcaoDaCamera(alpha, beta, gamma) {
  if (alpha == null || beta == null || gamma == null) return null;
  const [cA, sA] = [Math.cos(alpha * rad), Math.sin(alpha * rad)];
  const [cB, sB] = [Math.cos(beta * rad), Math.sin(beta * rad)];
  const [cG, sG] = [Math.cos(gamma * rad), Math.sin(gamma * rad)];
  // A câmera de trás olha para -z do aparelho: menos a 3ª coluna da rotação.
  const x = -(cG * sA * sB + cA * sG);
  const y = -(sA * sG - cA * cG * sB);
  const z = -(cB * cG);
  return direcaoDoVetor(x, y, z);
}

// Mesmo resultado a partir de um vetor "para frente" (x, y horizontais,
// z para cima).
export function direcaoDoVetor(x, y, z) {
  const horizontal = Math.hypot(x, y);
  return {
    rumo: normalizar(Math.atan2(x, y) / rad),
    inclinacao: Math.atan2(z, horizontal) / rad,
  };
}

// Pose do WebXR (quaternion) → para onde a câmera aponta. No WebXR, y é
// para cima e a câmera olha para -z.
export function direcaoDoQuaternion([qx, qy, qz, qw]) {
  const fx = -2 * (qx * qz + qw * qy);
  const fy = -2 * (qy * qz - qw * qx);
  const fz = -(1 - 2 * (qx * qx + qy * qy));
  return direcaoDoVetor(fx, -fz, fy);
}

export function novaCobertura() {
  return { tempos: new Array(FATIAS).fill(0), origem: null, ultima: null, aviso: null };
}

export function fatiaDa(rumoRelativo) {
  return Math.floor(normalizar(rumoRelativo) / (360 / FATIAS)) % FATIAS;
}

// Uma leitura dos sensores (quando em segundos). Pinta a fatia da direção
// atual só se a câmera estiver devagar, apontada para a parede e nítida.
// conta = false: a leitura move o anel mas não pinta (no Android, quando a
// câmera ainda não achou a parede naquela direção).
export function registrar(cobertura, { rumo, inclinacao, quando, tremida = false, conta = true }) {
  if (rumo == null || Number.isNaN(rumo)) return cobertura;
  const c = { ...cobertura, tempos: [...cobertura.tempos] };
  if (c.origem == null) c.origem = rumo;
  let aviso = null;
  if (c.ultima) {
    const dt = quando - c.ultima.quando;
    if (dt > 0 && dt < 1) {
      const giro = Math.abs(diferenca(rumo, c.ultima.rumo)) / dt;
      if (giro > GIRO_MAXIMO) aviso = "devagar";
      else if (inclinacao != null && Math.abs(inclinacao) > INCLINACAO_MAXIMA)
        aviso = inclinacao > 0 ? "abaixe" : "levante";
      else if (tremida) aviso = "tremida";
      else if (conta) c.tempos[fatiaDa(diferenca(rumo, c.origem))] += dt;
    }
  }
  c.ultima = { rumo, quando };
  c.aviso = aviso;
  return c;
}

export const fatiasCompletas = (c) => c.tempos.map((t) => t >= TEMPO_POR_FATIA);
export const fracao = (c) => fatiasCompletas(c).filter(Boolean).length / FATIAS;

// Nitidez de um quadro pequeno em tons de cinza: variância do laplaciano.
// Imagem borrada tem bordas fracas e variância baixa.
export function nitidez(cinza, largura, altura) {
  let soma = 0;
  let soma2 = 0;
  let n = 0;
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const i = y * largura + x;
      const l = 4 * cinza[i] - cinza[i - 1] - cinza[i + 1] - cinza[i - largura] - cinza[i + largura];
      soma += l;
      soma2 += l * l;
      n++;
    }
  }
  if (!n) return 0;
  const media = soma / n;
  return soma2 / n - media * media;
}

// Cada cômodo tem luz e textura diferentes, então a nota não tem valor
// fixo: o quadro é "tremido" quando fica bem abaixo dos melhores recentes.
export function novoAvaliadorDeNitidez({ janela = 20, fator = 0.4, minimo = 5 } = {}) {
  const notas = [];
  return (nota) => {
    notas.push(nota);
    if (notas.length > janela) notas.shift();
    if (notas.length < minimo) return false;
    const ordenadas = [...notas].sort((a, b) => a - b);
    const referencia = ordenadas[Math.floor(ordenadas.length * 0.75)];
    return nota < referencia * fator;
  };
}

// O que a pessoa disse → nome do cômodo. Aceita frases como "estou entrando
// na cozinha", "agora o quarto dois", "segundo quarto", "suíte".
// \b do JavaScript não entende acento ("área"); esta fronteira entende.
const palavra = (fonte) =>
  new RegExp(fonte.replace(/\\b/g, "(?:(?<!\\p{L})(?=\\p{L})|(?<=\\p{L})(?!\\p{L}))"), "u");
const COMODOS = [
  ["área de serviço", palavra('\\b(area|área) de servi[cç]o\\b')],
  ["lavanderia", palavra('\\blavanderia\\b')],
  ["sala de jantar", palavra('\\bsala de jantar\\b')],
  ["sala", palavra('\\bsala\\b|\\bliving\\b')],
  ["suíte", palavra('\\bsu[ií]te\\b')],
  ["quarto", palavra('\\bquarto\\b|\\bdormit[oó]rio\\b')],
  ["cozinha", palavra('\\bcozinha\\b')],
  ["lavabo", palavra('\\blavabo\\b')],
  ["banheiro", palavra('\\bbanheiro\\b')],
  ["varanda", palavra('\\bvaranda\\b|\\bsacada\\b')],
  ["escritório", palavra('\\bescrit[oó]rio\\b')],
  ["closet", palavra('\\bcloset\\b')],
  ["corredor", palavra('\\bcorredor\\b')],
  ["hall", palavra('\\bhall\\b|\\bentrada\\b')],
  ["garagem", palavra('\\bgaragem\\b')],
  ["quintal", palavra('\\bquintal\\b')],
  ["despensa", palavra('\\bdespensa\\b')],
  ["escada", palavra('\\bescada\\b')],
];
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, "três": 3, quatro: 4, cinco: 5 };
const ORDINAIS = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4 };

export function comodoDaFala(texto) {
  const t = ` ${String(texto ?? "").toLowerCase()} `;
  for (const [nome, re] of COMODOS) {
    const achou = re.exec(t);
    if (!achou) continue;
    const depois = t.slice(achou.index + achou[0].length).trim().split(/\s+/)[0] ?? "";
    const antes = t.slice(0, achou.index).trim().split(/\s+/).pop() ?? "";
    let numero = /^\d+$/.test(depois) ? Number(depois) : NUMEROS[depois];
    if (!numero && antes !== nome) numero = ORDINAIS[antes];
    const bonito = nome[0].toUpperCase() + nome.slice(1);
    return numero && numero > 1 ? `${bonito} ${numero}` : bonito;
  }
  return null;
}

// Distância em metros entre dois pontos de GPS.
export function distanciaM(a, b) {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Selo "Anunciante esteve no local": algum ponto da gravação a até raio
// (mais a imprecisão do GPS, até 100 m) do endereço do anúncio. Depois da
// conferência, guarda-se só o resultado (LGPD), não os pontos.
export function conferirLocal(pontos, endereco, raio = 150) {
  const validos = pontos.filter((p) => p && p.lat != null);
  if (!validos.length || !endereco) return { esteve: false, motivo: "sem-gps" };
  const perto = validos.some((p) => distanciaM(p, endereco) <= raio + Math.min(p.precisao ?? 0, 100));
  return { esteve: perto };
}

// Área do contorno dos pontos de parede (x, z em metros), pelo fecho convexo.
export function areaDoContorno(pontos) {
  const p = [...pontos].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return 0;
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const baixo = [];
  for (const q of p) {
    while (baixo.length >= 2 && cruz(baixo.at(-2), baixo.at(-1), q) <= 0) baixo.pop();
    baixo.push(q);
  }
  const cima = [];
  for (const q of [...p].reverse()) {
    while (cima.length >= 2 && cruz(cima.at(-2), cima.at(-1), q) <= 0) cima.pop();
    cima.push(q);
  }
  const fecho = baixo.slice(0, -1).concat(cima.slice(0, -1));
  let area = 0;
  for (let i = 0; i < fecho.length; i++) {
    const [a, b] = [fecho[i], fecho[(i + 1) % fecho.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area) / 2;
}

const mediana = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Réguas padrão do Brasil (medida real em metros). Nenhuma vale sozinha.
export const REGUAS = {
  "porta-altura": 2.1, // porta interna comum
  "porta-largura": 0.8,
  "espelho-tomada-altura": 0.12, // caixinha 4x2
  "espelho-tomada-largura": 0.075,
  "degrau-altura": 0.175,
  "bancada-altura": 0.9, // bancada de cozinha e pia
};

// Cruza as réguas achadas nas imagens. Cada medida diz quantas unidades do
// modelo (pixels ou unidades do 3D) a régua ocupa. Cada uma dá uma escala
// (metros por unidade); fica a mediana, e quem fugir mais que a tolerância
// é descartado (a porta que não é do tamanho padrão, por exemplo).
// Com o modo de medidas (AR) a escala vem dos sensores e entra como mais uma.
export function escalaPorReguas(medidas, tolerancia = 0.15) {
  const candidatas = medidas
    .filter((m) => REGUAS[m.tipo] && m.medido > 0)
    .map((m) => ({ ...m, escala: REGUAS[m.tipo] / m.medido }));
  if (!candidatas.length) return { escala: null, usadas: [], descartadas: [] };
  const centro = mediana(candidatas.map((c) => c.escala));
  const fora = (c) => Math.abs(c.escala / centro - 1) > tolerancia;
  const usadas = candidatas.filter((c) => !fora(c));
  const descartadas = candidatas.filter(fora);
  const tipos = new Set(usadas.map((u) => u.tipo.split("-")[0]));
  return {
    escala: mediana(usadas.map((u) => u.escala)),
    usadas,
    descartadas,
    confiavel: tipos.size >= 2, // pelo menos dois tipos de régua concordando
  };
}

// Medida de trena (opcional, pedida no fim da gravação). As réguas da casa
// valem sempre e filtram primeiro (Johann, 24/12); a trena entra depois: se
// bate com as réguas, refina a escala; se não bate, fica de fora e é marcada.
export function combinarComTrena(reguas, trena, tolerancia = 0.15) {
  const daTrena = trena?.metros > 0 && trena?.medido > 0 ? trena.metros / trena.medido : null;
  if (!daTrena) return { ...reguas, trena: "sem" };
  if (!reguas?.escala) return { ...reguas, escala: daTrena, trena: "sozinha" };
  if (Math.abs(daTrena / reguas.escala - 1) > tolerancia) return { ...reguas, trena: "nao-bate" };
  return { ...reguas, escala: daTrena, trena: "confirmou" };
}

// Foto Retrato do iPhone (Johann, 24/12): o arquivo original (HEIC) costuma
// levar junto uma imagem de profundidade. Se o iPhone converter para JPEG no
// envio, ela se perde. Aqui só se confere se veio: procura no começo do
// arquivo as marcas da imagem auxiliar de profundidade.
const MARCAS_DE_PROFUNDIDADE = ["urn:mpeg:hevc:2015:auxid:2", "auxid:2", "aux:depth", "aux:disparity", "GDepth", "DepthMap", "depthData"];
export function lerFotoDeMedida(bytes) {
  const n = Math.min(bytes.length, 4 * 1024 * 1024);
  const texto = new TextDecoder("latin1").decode(bytes.subarray(0, n));
  const tipo = texto.slice(4, 12);
  const formato = /ftypheic|ftypheix|ftypmif1|ftyphevc/.test(tipo) ? "heic" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg" : "outro";
  return { formato, profundidade: MARCAS_DE_PROFUNDIDADE.some((m) => texto.includes(m)) };
}

// Conferência grosseira pela área do cadastro (IPTU/ITBI), combinada com o
// Johann em 24/12: em SP essa área inclui a fração das áreas comuns, então ela
// não corrige a escala (quem faz isso são as réguas). Serve só para pegar
// erro grande, como a planta sair com o dobro do tamanho. A soma dos cômodos
// pode ficar bem abaixo do cadastro (área comum), nunca bem acima.
export function conferirPelaArea(areasDosComodos, areaDoCadastro, { minimo = 0.4, maximo = 1.15 } = {}) {
  const soma = areasDosComodos.reduce((s, a) => s + a, 0);
  if (!soma || !areaDoCadastro) return { razao: null, erroGrande: false };
  const razao = soma / areaDoCadastro;
  return { razao, erroGrande: razao < minimo || razao > maximo };
}

// Altura do celular em relação ao chão, quando há medida (modo AR).
export function avisoDeAltura(alturaM) {
  if (alturaM == null) return null;
  if (alturaM < 1.0) return "suba";
  if (alturaM > 1.75) return "desca";
  return null;
}

export function formatoDoVideo(MR = globalThis.MediaRecorder) {
  const opcoes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  if (!MR?.isTypeSupported) return "";
  return opcoes.find((t) => MR.isTypeSupported(t)) ?? "";
}

export const arredondar = (v, casas = 3) => Math.round(v * 10 ** casas) / 10 ** casas;
