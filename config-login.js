// Login do Entre Aqui (Supabase). Só a prévia lê este arquivo.
// A chave abaixo é a pública (publishable): pode ficar no site, quem protege
// os dados são as regras do banco. Nunca cole aqui a chave "secret".
// As atualizações do site nunca mudam este arquivo.
// ligar: partes pesadas, desligadas até você decidir.
// google: true quando o acesso do Google existir no Supabase.
// codigoNoEmail: true quando o e-mail próprio (SMTP) mandar o código.
// modelos3d: endereço público do Cloudflare R2, quando existir.
window.ENTRE_AQUI_LOGIN = {
  supabase: {
    url: "https://yzkuwhdmjkwtkbzwwuax.supabase.co",
    chavePublica: "sb_publishable_EYxKkIHxb2Op3yjY7T4vhA_FThbyKjt",
  },
  ligar: { envio3d: false, iaVideo: false },
  google: false,
  codigoNoEmail: false,
  modelos3d: "",
};
