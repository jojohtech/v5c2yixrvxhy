// Envio do vídeo da câmera guiada para o TESTE do 3D (Johann, 28/12: "nessa
// primeiro teste não vai direto ao anúncio... vários modelos 3D, e a gente
// vai ter que analisar qual é o melhor").
//
// O plano grátis do Supabase aceita no máximo 50 MB por arquivo, e uma casa
// inteira passa disso. Então o vídeo vai em partes de até 20 MB, em
// fila-3d/<id>/001-de-003.mp4...; a GPU junta (ferramentas/fila3d/).
// Só aparece para quem entrou na conta no Entre Aqui neste aparelho.

export const TAMANHO_DA_PARTE = 20 * 1024 * 1024;
export const GUARDADOS = "entreaqui:videos-3d";

export function config() {
  const c = globalThis.ENTRE_AQUI_LOGIN?.supabase;
  return c?.url && c?.chavePublica ? { url: c.url.replace(/\/$/, ""), chave: c.chavePublica } : null;
}

// Entrou na conta neste aparelho? (a sessão do Supabase fica no navegador)
export function temConta(armazenamento = globalThis.localStorage) {
  try {
    for (let i = 0; i < armazenamento.length; i++) {
      const k = armazenamento.key(i);
      if (/^sb-.+-auth-token$/.test(k ?? "") && JSON.parse(armazenamento.getItem(k) ?? "null")?.access_token) return true;
    }
  } catch {}
  return false;
}

export function extensao(tipo) {
  return /mp4/.test(tipo) ? "mp4" : /quicktime/.test(tipo) ? "mov" : "webm";
}

// Tipo sem os codecs: o balde só aceita video/mp4, video/webm ou video/quicktime.
export const tipoBase = (tipo) => (/mp4/.test(tipo) ? "video/mp4" : /quicktime/.test(tipo) ? "video/quicktime" : "video/webm");

// [{ de, ate, nome }] para um vídeo de `tamanho` bytes.
export function partes(tamanho, ext, porParte = TAMANHO_DA_PARTE) {
  const total = Math.max(1, Math.ceil(tamanho / porParte));
  if (total > 999) throw new Error("vídeo grande demais");
  const tres = (n) => String(n).padStart(3, "0");
  return Array.from({ length: total }, (_, i) => ({
    de: i * porParte,
    ate: Math.min(tamanho, (i + 1) * porParte),
    nome: `${tres(i + 1)}-de-${tres(total)}.${ext}`,
  }));
}

export const novoId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function guardar(item, armazenamento = globalThis.localStorage) {
  try {
    const lista = JSON.parse(armazenamento.getItem(GUARDADOS) ?? "[]");
    armazenamento.setItem(GUARDADOS, JSON.stringify([...(Array.isArray(lista) ? lista : []), item].slice(-20)));
  } catch {}
}

// Manda as partes (o site só pode PÔR arquivo no balde, sem trocar: nada de
// upsert). aoAndar({ parte, total }) a cada parte. Devolve o id.
export async function mandar(video, { aoAndar = () => {}, nome = "", fetch: buscar = globalThis.fetch, id = novoId() } = {}) {
  const c = config();
  if (!c) throw new Error("o servidor do 3D não está ligado");
  const ext = extensao(video.type);
  const lista = partes(video.size, ext);
  for (const [i, p] of lista.entries()) {
    aoAndar({ parte: i + 1, total: lista.length });
    let erro = null;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try {
        const r = await buscar(`${c.url}/storage/v1/object/fila-3d/${id}/${p.nome}`, {
          method: "POST",
          headers: { apikey: c.chave, Authorization: `Bearer ${c.chave}`, "Content-Type": tipoBase(video.type) },
          body: video.slice(p.de, p.ate, tipoBase(video.type)),
        });
        // 409: a parte já chegou numa tentativa anterior (a resposta se perdeu).
        if (r.ok || r.status === 409) {
          erro = null;
          break;
        }
        erro = new Error(`o servidor recusou a parte ${i + 1} (${r.status})`);
        if (r.status < 500) break; // recusa de verdade: não adianta repetir
      } catch (e) {
        erro = e;
      }
    }
    if (erro) throw erro;
  }
  guardar({ id, quando: new Date().toISOString(), teste: true, nome: String(nome).slice(0, 60) });
  return id;
}
