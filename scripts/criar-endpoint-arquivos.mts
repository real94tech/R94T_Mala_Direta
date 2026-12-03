/**
 * Cria (uma vez) no Xano o grupo de API "mala-direta-arquivos" com o endpoint POST /arquivo/enviar,
 * que recebe a imagem do corpo ou o anexo da campanha e devolve a URL PÚBLICA do arquivo.
 * Protegido por uma chave: no Xano fica só o SHA-256 dela; a chave mesma fica no servidor (XANO_ARQUIVOS_CHAVE).
 *
 *   XANO_META_TOKEN=... npx tsx scripts/criar-endpoint-arquivos.mts             → mostra o que faria
 *   XANO_META_TOKEN=... npx tsx scripts/criar-endpoint-arquivos.mts --aplicar   → cria
 *   ... --atualizar [--aplicar]                                                  → regrava o endpoint existente
 *
 * O token da Metadata API só é usado aqui, na hora; não vai para o .env nem para a produção.
 * O workspace é o que hospeda o grupo de API de XANO_API_BASE_URL (as tabelas mkt_*).
 */
import { createHash } from "node:crypto";
import "../server/_core/env";

const GRUPO_DE_API = "mala-direta-arquivos";
const CAMINHO = "arquivo/enviar";

const token = process.env.XANO_META_TOKEN ?? "";
const chave = (process.env.XANO_ARQUIVOS_CHAVE ?? "").trim();
const baseDasTabelas = process.env.XANO_API_BASE_URL ?? "";
if (!token || chave.length < 32 || !baseDasTabelas) {
  console.error("Faltam XANO_META_TOKEN (na linha de comando), XANO_ARQUIVOS_CHAVE (≥ 32 caracteres) ou XANO_API_BASE_URL no .env");
  process.exit(1);
}
const instancia = new URL(baseDasTabelas).origin;
const canonicalDasTabelas = baseDasTabelas.match(/api:([^/]+)/)?.[1];
if (!canonicalDasTabelas) {
  console.error("XANO_API_BASE_URL não tem o formato .../api:CANONICAL");
  process.exit(1);
}

function esconder(texto: string) {
  return texto.split(token).join("***").split(chave).join("***");
}

async function meta<T>(metodo: string, caminho: string, corpo?: string): Promise<T> {
  const r = await fetch(`${instancia}/api:meta${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, ...(corpo ? { "Content-Type": "text/x-xanoscript" } : {}) },
    body: corpo,
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${caminho} → ${r.status}: ${esconder(t).slice(0, 800)}`);
  return (t ? JSON.parse(t) : {}) as T;
}

function scriptDoGrupo(): string {
  return `api_group "${GRUPO_DE_API}" {
  swagger = {active: false}
}
`;
}

function scriptDoEndpoint(): string {
  const hash = createHash("sha256").update(chave).digest("hex");
  return `// Recebe a imagem do corpo ou um anexo de campanha da Mala Direta e devolve o arquivo PUBLICO (com url).
// Publico porque o e-mail de quem recebe carrega a imagem pela URL. Usado SO pelo servidor da Mala Direta.
// Substitui o storage da Manus. Criado em 03-12-2026.
query "${CAMINHO}" verb=POST {
  api_group = "${GRUPO_DE_API}"

  input {
    text chave
    file arquivo
  }

  stack {
    precondition (($input.chave|sha256) == "${hash}") {
      error_type = "accessdenied"
      error = "Nao autorizado."
    }

    storage.create_attachment {
      value = $input.arquivo
      access = "public"
      filename = ""
    } as $arquivo
  }

  response = $arquivo

  tags = ["mala-direta"]
}
`;
}

type Grupo = { id: number; name: string; canonical: string };
type Lista<T> = { items?: T[] };

// Acha o workspace das tabelas mkt_* pelo grupo de API que a Mala Direta já usa.
const workspaces = await meta<{ id: number; name: string }[]>("GET", "/workspace");
let workspace: { id: number; name: string } | undefined;
for (const w of workspaces) {
  const grupos = await meta<Lista<Grupo>>("GET", `/workspace/${w.id}/apigroup?per_page=200`);
  if ((grupos.items ?? []).some((g) => g.canonical === canonicalDasTabelas)) {
    workspace = w;
    break;
  }
}
if (!workspace) {
  console.error(`Nenhum workspace tem o grupo de API ${canonicalDasTabelas}.`);
  process.exit(1);
}
console.log(`workspace ${workspace.id} (${workspace.name})`);

const raiz = `/workspace/${workspace.id}`;
const aplicar = process.argv.includes("--aplicar");
const grupos = await meta<Lista<Grupo>>("GET", `${raiz}/apigroup?per_page=200`);
let grupo = (grupos.items ?? []).find((g) => g.name === GRUPO_DE_API);
if (!grupo) {
  console.log(`+ grupo de API novo "${GRUPO_DE_API}"`);
  if (aplicar) grupo = await meta<Grupo>("POST", `${raiz}/apigroup`, scriptDoGrupo());
}

let idDoEndpoint: number | null = null;
if (grupo) {
  const apis = await meta<Lista<{ id: number; name: string; verb: string }>>("GET", `${raiz}/apigroup/${grupo.id}/api?per_page=100`);
  idDoEndpoint = (apis.items ?? []).find((a) => a.name === CAMINHO && a.verb === "POST")?.id ?? null;
}

if (idDoEndpoint && process.argv.includes("--atualizar") && grupo) {
  console.log(`~ endpoint POST /${CAMINHO} (id ${idDoEndpoint}) regravado com o script atual`);
  if (aplicar) await meta("PUT", `${raiz}/apigroup/${grupo.id}/api/${idDoEndpoint}`, scriptDoEndpoint());
}
if (!idDoEndpoint) {
  console.log(`+ endpoint POST /${CAMINHO} (salva imagem/anexo como arquivo público, protegido por chave)`);
  if (aplicar && grupo) await meta("POST", `${raiz}/apigroup/${grupo.id}/api`, scriptDoEndpoint());
}

if (!aplicar) {
  console.log(grupo && idDoEndpoint ? "Nada a fazer." : "\nSimulação. Para criar: acrescente --aplicar");
} else if (grupo) {
  console.log(`✓ pronto. XANO_ARQUIVOS_URL=${instancia}/api:${grupo.canonical}`);
}
