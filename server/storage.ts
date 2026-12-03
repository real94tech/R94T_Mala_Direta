// Arquivos da campanha (imagem do corpo e anexos) ficam no storage do Xano, como PÚBLICOS:
// o e-mail de quem recebe carrega a imagem por essa URL e o nodemailer baixa o anexo por ela.
// O upload passa pelo endpoint POST /arquivo/enviar do grupo de API "mala-direta-arquivos",
// protegido por uma chave cujo SHA-256 fica no Xano (ver scripts/criar-endpoint-arquivos.mts).
// Substitui o storage da Manus (forge.manus.ai) em 03/12/2026.

import "./_core/env"; // garante o .env carregado antes de ler process.env

const CAMINHO_DO_ENVIO = "arquivo/enviar";

function lerConfig(): { urlDoGrupo: string; chave: string } {
  const urlDoGrupo = (process.env.XANO_ARQUIVOS_URL ?? "").trim().replace(/\/+$/, "");
  const chave = (process.env.XANO_ARQUIVOS_CHAVE ?? "").trim();
  if (!urlDoGrupo || !chave) {
    throw new Error("Armazenamento de arquivos não configurado: defina XANO_ARQUIVOS_URL e XANO_ARQUIVOS_CHAVE.");
  }
  return { urlDoGrupo, chave };
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream"
): Promise<{ key: string; url: string }> {
  const { urlDoGrupo, chave } = lerConfig();
  const key = relKey.replace(/^\/+/, "");
  const nomeDoArquivo = key.split("/").pop() || "arquivo";

  const form = new FormData();
  form.append("chave", chave);
  form.append("arquivo", new Blob([data as BlobPart], { type: contentType }), nomeDoArquivo);

  const resposta = await fetch(`${urlDoGrupo}/${CAMINHO_DO_ENVIO}`, { method: "POST", body: form });
  if (!resposta.ok) {
    const detalhe = (await resposta.text().catch(() => resposta.statusText)).split(chave).join("***").slice(0, 300);
    throw new Error(`Não foi possível salvar o arquivo (${resposta.status}): ${detalhe}`);
  }

  const corpo = (await resposta.json().catch(() => ({}))) as { url?: string; path?: string };
  const url = corpo.url || (corpo.path ? new URL(corpo.path, urlDoGrupo).toString() : "");
  if (!url) throw new Error("O Xano não devolveu o endereço do arquivo salvo.");
  return { key, url };
}
