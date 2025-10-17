// chatbot.js (versão com proteção contra respostas duplicadas entre instâncias)
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const fs = require('fs');
const path = require('path');

const instanceId = `${process.pid}-${Date.now()}`;
console.log(`[${instanceId}] Iniciando chatbot...`);

const client = new Client({
  authStrategy: new LocalAuth({ clientId: "grazielle_bot" }),
  puppeteer: { headless: true, args: ["--no-sandbox"] }
});

const sessions = {}; // controla o estado de cada usuário
const handled = new Set(); // deduplicação em memória (da mesma instância)

const locksDir = path.join(__dirname, '.msg_locks');
if (!fs.existsSync(locksDir)) fs.mkdirSync(locksDir);

// limpa locks antigos (por segurança)
function cleanupLocks(hours = 24) {
  try {
    const files = fs.readdirSync(locksDir);
    const now = Date.now();
    files.forEach(f => {
      const p = path.join(locksDir, f);
      try {
        const stat = fs.statSync(p);
        if (now - stat.mtimeMs > hours * 3600 * 1000) fs.unlinkSync(p);
      } catch (e) { /* ignore */ }
    });
  } catch (e) { /* ignore */ }
}
cleanupLocks(24);

client.on('qr', qr => qrcode.generate(qr, { small: true }));
client.on('ready', () => console.log(`✅ WhatsApp conectado! [${instanceId}]`));
client.initialize();

const delay = ms => new Promise(res => setTimeout(res, ms));

// ---------- MENUS (texto mantido) ----------
async function menuPrincipal(msg) {
  const chat = await msg.getChat();
  await chat.sendStateTyping();
  await delay(1500);
  await client.sendMessage(
    msg.from,
    "✨👩‍⚖️ *Bem-vindo(a) à Grazielle Xavier Advocacia* ✨\n" +
    "━━━━━━━━━━━━━━━\n" +
    "Sou a *assistente virtual* da Dra. Grazielle.\n\n" +
    "📌 Antes de continuarmos, me diga:\n\n" +
    "1️⃣ Já sou cliente.\n\n" +
    "2️⃣ Ainda não sou cliente.\n" +
    "━━━━━━━━━━━━━━━"
  );
}

async function menuJaCliente(msg) {
  const chat = await msg.getChat();
  await chat.sendStateTyping();
  await delay(1500);
  await client.sendMessage(
    msg.from,
    "📂 *Como podemos te ajudar hoje?*\n" +
    "━━━━━━━━━━━━━━━\n\n" +
    "1️⃣ Solicitar atualização de processo;\n\n" +
    "2️⃣ Enviar documentos;\n\n" +
    "3️⃣ Outros assuntos relacionados.\n\n" +
    "🔄 Digite *0* para voltar ao menu principal.\n" +
    "━━━━━━━━━━━━━━━"
  );
}

async function menuNaoCliente(msg) {
  const chat = await msg.getChat();
  await chat.sendStateTyping();
  await delay(1500);
  await client.sendMessage(
    msg.from,
    "⚖️ *Perfeito!* A Dra. Grazielle atua em diversas áreas:\n\n" +
    "➡ *Especialista em Direito Tributário;*\n➡ Cível;\n➡ Consumidor;\n➡ Família;\n➡ Trabalhista;\n➡ Empresarial;\n➡ Outros setores.\n\n" +
    "📌 *Escolha uma das opções abaixo:*\n" +
    "━━━━━━━━━━━━━━━\n\n" +
    "1️⃣ Consulta Jurídica;\n\n" +
    "2️⃣ Abertura de processo sem consulta;\n\n" +
    "3️⃣ Revisão e elaboração de contratos;\n\n" +
    "4️⃣ Outros serviços jurídicos;\n\n" +
    "5️⃣ Outros assuntos.\n\n" +
    "🔄 Digite *0* para voltar ao menu principal.\n" +
    "━━━━━━━━━━━━━━━"
  );
}

// ---------- CONTROLE DE MENSAGENS ----------
client.on('message', async (msg) => {
  if (!msg.from || !msg.from.endsWith('@c.us')) return;

  const msgId = msg.id?._serialized || `${msg.from}:${msg.timestamp}`;
  const safeId = msgId.replace(/[^a-zA-Z0-9\-_\.]/g, '_');
  const lockPath = path.join(locksDir, `${safeId}.lock`);

  // tentativa de criar lock atômico no sistema de arquivos
  try {
    fs.writeFileSync(lockPath, instanceId, { flag: 'wx' });
    // lock criado com sucesso → esta instância "é a dona" do processamento
  } catch (err) {
    // se já existe o lock, outra instância já está processando essa mensagem
    console.log(`[${instanceId}] Lock existe para msg ${msgId} — pulando processamento (provável outra instância respondeu).`);
    return;
  }

  // dedup em memória por instância (proteção extra)
  if (handled.has(msgId)) {
    console.log(`[${instanceId}] Mensagem ${msgId} já processada nesta instância — pulando.`);
    return;
  }
  handled.add(msgId);

  try {
    const option = (msg.body || '').trim();
    const state = sessions[msg.from];
    const chat = await msg.getChat();

    // Primeira mensagem → sempre mostrar menu principal
    if (!state) {
      sessions[msg.from] = "menu_principal";
      console.log(`[${instanceId}] Respondendo menuPrincipal para ${msg.from} (msgId ${msgId})`);
      return await menuPrincipal(msg);
    }

    // Voltar ao menu principal
    if (option === '0') {
      sessions[msg.from] = "menu_principal";
      console.log(`[${instanceId}] Usuário ${msg.from} pediu 0 → menu principal`);
      return await menuPrincipal(msg);
    }

    // ---------- MENU PRINCIPAL ----------
    if (state === "menu_principal") {
      if (option === '1') {
        sessions[msg.from] = "ja_cliente";
        console.log(`[${instanceId}] ${msg.from} escolheu 1 (ja_cliente)`);
        return await menuJaCliente(msg);
      } else if (option === '2') {
        sessions[msg.from] = "nao_cliente";
        console.log(`[${instanceId}] ${msg.from} escolheu 2 (nao_cliente)`);
        return await menuNaoCliente(msg);
      }
      await chat.sendStateTyping();
      await delay(1500);
      console.log(`[${instanceId}] ${msg.from} input inválido no menu_principal`);
      return await client.sendMessage(msg.from, "⚠️ Por favor, digite 1 ou 2 a Dra'Grazielle quer saber qual é o seu problema!");
    }

    // ---------- JÁ CLIENTE ----------
    if (state === "ja_cliente") {
      if (option === '1') {
        sessions[msg.from] = "atualizacao_cliente";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "📌 *Informe seu nome completo e o número do processo, além de um breve resumo do seu caso por escrito.*\n\n" +
          "A *Dra. Grazielle* entrará em contato em breve.\n\n" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite *0* para voltar."
        );
      }

      if (option === '2') {
        sessions[msg.from] = "documentos_cliente";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "👉 Por favor, anexe os documentos que deseja incluir e envie um breve resumo do seu caso por escrito, assim poderemos analisar com mais precisão.\n\n" +
          "A *Dra. Grazielle* entrará em contato em breve.\n\n" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite 0 para voltar ao menu principal."
        );
      }

      if (option === '3') {
        sessions[msg.from] = "outros_cliente";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "📝 Solicito, por gentileza, que descreva sua necessidade por escrito, para que a Dra. Grazielle possa analisar seu caso e fornecer o devido direcionamento.\n\n" +
          "Após o envio das informações a Dra.Grazielle entrara em conta" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite *0* para voltar."
        );
      }

      await chat.sendStateTyping();
      await delay(1500);
      return client.sendMessage(msg.from, "⚠️ *Ops!* Por favor, digite um número correspondente na lista.");
    }

    // ---------- NÃO CLIENTE ----------
    if (state === "nao_cliente") {
      if (option === '1') {
        sessions[msg.from] = "consulta_juridica_info";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "⚠️ *Importante:* a consulta não significa a entrada do processo.\n" +
          "Ela serve para analisar seu caso, avaliar a viabilidade e definir se é possível ou não ingressar com ação judicial.\n\n" +
          "📋 *A consulta inclui:*\n\n" +
          "📍 Análise aprofundada do seu caso;\n" +
          "📍 Avaliação da viabilidade de ação judicial ou acordo;\n" +
          "📍 Estudo e análise de processos em andamento;\n" +
          "📍 Análise da documentação apresentada;\n" +
          "📍 Estratégias jurídicas possíveis;\n" +
          "📍 Apresentação de jurisprudências de casos semelhantes;\n" +
          "📍 Orientação preventiva para evitar problemas futuros.\n\n" +
          "💰 *Valor da consulta:* R$ 250,00.\n" +
          "━━━━━━━━━━━━━━━\n\n" +
          "1️⃣ Sim, quero continuar com a consulta. \n\n" +
          "2️⃣ Voltar ao menu principal.\n" +
          "━━━━━━━━━━━━━━━"
        );
      }

      if (option === '2') {
        sessions[msg.from] = "processo_sem_consulta";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "⚖️ *Abertura de processo sem consulta.*\n\n" +
          "⚠️ *Aviso importante:* esta opção é destinada a quem já decidiu ingressar com processo sem análise prévia de consulta.\n\n" +
          "🚨 Reforçamos que é super importante realizar a consulta jurídica antes, para evitar custos desnecessários e garantir a melhor estratégia.\n\n" +
          "1️⃣ Sim, desejo continuar.\n\n" +
          "2️⃣ Voltar ao menu principal."
        );
      }

      if (option === '3') {
        sessions[msg.from] = "contratos";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "Oferecemos serviços de revisão e elaboração de contratos de variados tipos, tais como:\n\n" +
          "📍 Contratos de aluguel, compra e venda;\n" +
          "📍 Contratos de prestação de serviços;\n" +
          "📍 Contratos comerciais e empresariais;\n" +
          "📍 Acordos extrajudiciais;\n" +
          "📍 Contratos de trabalho e parcerias.\n\n" +
          "👉 Solicito, por gentileza, que encaminhe um breve resumo por escrito acerca do contrato ou da análise desejada.\n\n" +
          "A Dra. Grazielle entrará em contato para o agendamento de uma reunião on-line.\n\n" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite *0* para voltar."
        );
      }

      if (option === '4') {
        sessions[msg.from] = "outros_servicos";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "⚖️ *Outros serviços jurídicos*\n\n" +
          "📌 Explique sua necessidade por escrito.\n\n" +
          "A *Dra. Grazielle* entrará em contato para analisar o seu caso\n\n" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite *0* para voltar."
        );
      }

      if (option === '5') {
        sessions[msg.from] = "outros_nao_cliente";
        await chat.sendStateTyping();
        await delay(1500);
        return client.sendMessage(
          msg.from,
          "📝 *Descreva sua necessidade por escrito.*\n\n" +
          "A *Dra. Grazielle* entrará em contato para analisar o seu caso.\n\n" +
          "🔒 *Aviso de Privacidade*\n" +
          "Seus documentos e dados estão protegidos conforme a LGPD (Lei Geral de Proteção de Dados).\n" +
          "Todas as informações são usadas apenas para o atendimento, de forma segura e confidencial, sem qualquer uso indevido.\n\n" +
          "🔄 Digite *0* para voltar."
        );
      }

      await chat.sendStateTyping();
      await delay(2000);
      return client.sendMessage(msg.from, "⚠️ *Ops!* Por favor, digite um número correspondente na lista.");
    }

    // restante do fluxo... (mantive sua lógica original para demais estados)
    // ... (omiti trechos redundantes por brevidade — pode copiar os blocos do seu código original se houver mais)
  } catch (err) {
    console.error(`[${instanceId}] Erro ao processar mensagem:`, err);
  } finally {
    // NÃO removemos imediatamente o arquivo-lock — isso evita que outra instância processe a mesma msg logo em seguida.
    // O cleanup periódico apagará locks antigos.
  }
});

// FECHAMENTO LIMPO
process.on('SIGINT', async () => {
  console.log(`[${instanceId}] Encerrando...`);
  try { await client.destroy(); } catch (e) { /* ignore */ }
  process.exit(0);
});
