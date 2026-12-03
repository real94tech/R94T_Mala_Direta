import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storagePut } from "./storage";

const URL_DO_GRUPO = "https://xano.exemplo.io/api:abc123";
const CHAVE = "c".repeat(64);

describe("storagePut (arquivos no Xano)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.XANO_ARQUIVOS_URL = `${URL_DO_GRUPO}/`;
    process.env.XANO_ARQUIVOS_CHAVE = CHAVE;
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    delete process.env.XANO_ARQUIVOS_URL;
    delete process.env.XANO_ARQUIVOS_CHAVE;
  });

  it("envia o arquivo com a chave para o endpoint do Xano e devolve a URL pública", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: "https://xano.exemplo.io/vault/x/imagem.png", path: "/vault/x/imagem.png" }), { status: 200 })
    );

    const resultado = await storagePut("campaigns/23/images/abc-banner.png", Buffer.from("png"), "image/png");

    expect(resultado).toEqual({ key: "campaigns/23/images/abc-banner.png", url: "https://xano.exemplo.io/vault/x/imagem.png" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endereco, opcoes] = fetchMock.mock.calls[0];
    expect(endereco).toBe(`${URL_DO_GRUPO}/arquivo/enviar`);
    expect(opcoes.method).toBe("POST");
    const form = opcoes.body as FormData;
    expect(form.get("chave")).toBe(CHAVE);
    const arquivo = form.get("arquivo") as File;
    expect(arquivo.name).toBe("abc-banner.png");
    expect(arquivo.type).toBe("image/png");
    expect(await arquivo.text()).toBe("png");
  });

  it("monta a URL pela origem do Xano quando a resposta só traz o caminho", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ path: "/vault/x/anexo.pdf" }), { status: 200 }));

    const { url } = await storagePut("campaigns/23/attachments/abc-anexo.pdf", Buffer.from("pdf"), "application/pdf");

    expect(url).toBe("https://xano.exemplo.io/vault/x/anexo.pdf");
  });

  it("falha com mensagem clara quando o Xano recusa o envio, sem vazar a chave", async () => {
    fetchMock.mockResolvedValue(new Response(`{"message":"Nao autorizado. ${CHAVE}"}`, { status: 403 }));

    const erro = await storagePut("k.png", Buffer.from("x"), "image/png").catch(e => e as Error);

    expect(erro).toBeInstanceOf(Error);
    expect(erro.message).toContain("Não foi possível salvar o arquivo (403)");
    expect(erro.message).not.toContain(CHAVE);
  });

  it("falha quando a resposta não traz endereço do arquivo", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));

    await expect(storagePut("k.png", Buffer.from("x"), "image/png")).rejects.toThrow("não devolveu o endereço");
  });

  it("avisa quando o armazenamento não está configurado", async () => {
    delete process.env.XANO_ARQUIVOS_CHAVE;

    await expect(storagePut("k.png", Buffer.from("x"), "image/png")).rejects.toThrow("XANO_ARQUIVOS_URL e XANO_ARQUIVOS_CHAVE");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
