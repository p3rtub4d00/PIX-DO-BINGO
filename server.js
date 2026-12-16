const express = require('express');
const path = require('path');
const http = require('http');
const { Server } = require("socket.io");
const session = require('express-session');
const { MercadoPagoConfig, Payment } = require('mercadopago');
const bcrypt = require('bcrypt');
const crypto = require('crypto'); // Módulo nativo para criptografia
const { randomInt } = require('crypto'); // Importando randomInt especificamente
const mongoose = require('mongoose');
const MongoStore = require('connect-mongo');
const { confirmarVendaPix } = require('./lib/confirmar-venda-pix');
const { realizarVendaCambista } = require('./lib/venda-cambista');
const { coletarVencedores, dividirPremio } = require('./lib/empates');
const { intervaloDiaPortoVelho } = require('./lib/periodo-financeiro');
const { congelarPrecoPix, conferirValorPagoPix } = require('./lib/preco-pix');
const { validarIdentificadorEspecial, identificarEspecialPago } = require('./lib/especial-pix');
const { sairAdmin } = require('./lib/logout-admin');
const { iniciarSessaoAdmin } = require('./lib/login-admin');
const { validarVendaManual } = require('./lib/validar-venda-manual');
const { registrarVendaManual } = require('./lib/venda-manual-idempotente');
const { validarConfigValores } = require('./lib/validar-config-valores');
const { validarConfigEspecial } = require('./lib/validar-config-especial');
const { comProtecaoEspecial, protegerEspecialVendido } = require('./lib/proteger-especial-vendido');
const { confirmarComissaoPaga } = require('./lib/confirmar-comissao-paga');
const { realizarRecarga } = require('./lib/realizar-recarga');
const { lerPagina, paginacaoAdmin } = require('./lib/paginacao-admin');
const { filtroBuscaVendas } = require('./lib/busca-vendas');
const { consultarCartelasManuais } = require('./lib/consultar-cartelas-manuais');
const { hashAcesso, podeAcessarVenda, filtroAcesso, telefoneAcesso, filtroTelefone } = require('./lib/acesso-cartelas');
const { codigoManual, vincularManual } = require('./lib/acesso-manual');
const { segredoSessao, prepararAdmin } = require('./lib/credenciais-seguras');
const { criarLimiteAcesso } = require('./lib/limite-acesso');
const { comProtecaoRegular } = require('./lib/proteger-rodada');
const { PADRAO, validarProgramacao, escolherConfiguracao, versaoProgramacao } = require('./lib/programacao-premios');
const { criarGestorMeta, mesmaOferta } = require('./lib/meta-linha');
const { validarWebhookMP } = require('./lib/validar-webhook-mp');
const { criarModelos: criarModelosMP, criarGestorMercadoPago, conferirRecebedor, registrarRotasMercadoPago } = require('./lib/mercadopago-oauth');
const { criarGestorEspeciais, instante: instanteEspecial, podeVender: podeVenderEspecial, publicos: especiaisPublicos } = require('./lib/especiais-agendados');

// --- CONEXÃO COM MONGODB ---
const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
    console.error("ERRO CRÍTICO: A variável de ambiente MONGO_URI não está configurada.");
} else {
    mongoose.connect(MONGO_URI)
        .then(() => console.log('Conectado ao MongoDB com sucesso!'))
        .catch(err => {
            console.error('Erro ao conectar ao MongoDB:', err);
        });
}

// --- DEFINIÇÃO DOS MODELOS (SCHEMAS) ---

// Configurações (Chave-Valor)
const ConfigSchema = new mongoose.Schema({
    chave: { type: String, required: true, unique: true },
    valor: { type: String, default: '' }
});
const Config = mongoose.model('Config', ConfigSchema);

// Contador e ofertas imutáveis de cada rodada regular.
const ControleLinha = mongoose.model('ControleLinha', new mongoose.Schema({
    _id: String, base: Number, consumido: Number, revisao: Number, criadoEm: Date
}));
const OfertaLinha = mongoose.model('OfertaLinha', new mongoose.Schema({
    _id: String, linha: Number, cheia: Number, origem: String, metaCentavos: Number, devolvida: Boolean, preco: Number, nome: String, perfil: String, linha_programada: Number
}));
// Cada especial mantém sua própria oferta e identidade, inclusive o especial legado.
const Especial = mongoose.model('EspecialAgendado', new mongoose.Schema({
    _id: String, nome: String, datahora: String, valor: Number, preco: Number,
    vendas_ativas: Boolean, suspenso: Boolean, status: String, revisao: { type: Number, default: 1 },
    criado_em: { type: Date, default: Date.now }, concluido_em: Date
}));

// Admin
const AdminSchema = new mongoose.Schema({
    usuario: { type: String, required: true, unique: true },
    senha: { type: String, required: true },
    seguranca_bootstrap_hash: String
});
const Admin = mongoose.model('Admin', AdminSchema);

// Cambistas
const CambistaSchema = new mongoose.Schema({
    usuario: { type: String, required: true, unique: true },
    senha: { type: String, required: true },
    saldo_creditos: { type: Number, default: 0 },
    ativo: { type: Boolean, default: true },
    timestamp: { type: Date, default: Date.now }
});
const Cambista = mongoose.model('Cambista', CambistaSchema);

// Vendas
const VendaSchema = new mongoose.Schema({
    sorteio_id: { type: Number, default: 0 }, 
    nome_jogador: { type: String, required: true },
    telefone: String,
    quantidade_cartelas: { type: Number, required: true },
    valor_total: { type: Number, required: true },
    preco_unitario: Number,
    tipo_venda: { type: String, required: true },
    cartelas_json: String,
    payment_id: String,
    mp_conta_id: String,
    manual_pedido_hash: String,
    oferta_aguardada: mongoose.Schema.Types.Mixed,
    especial_atrasado: Boolean,
    acesso_hash: String,
    acessos_hashes: [String],
    tipo_sorteio: { type: String, default: 'regular' },
    sorteio_id_especial: String,
    cambista_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Cambista' },
    timestamp: { type: Date, default: Date.now }
});
VendaSchema.virtual('id').get(function(){ return this._id.toHexString(); });
VendaSchema.set('toJSON', { virtuals: true });
const Venda = mongoose.model('Venda', VendaSchema);

// Vencedores
const VencedorSchema = new mongoose.Schema({
    sorteio_id: { type: String, required: true },
    premio: { type: String, required: true },
    nome: { type: String, required: true },
    telefone: String,
    cartela_id: String,
    valor_premio: Number,
    premio_total: Number,
    quantidade_vencedores: Number,
    numero_decisivo: Number,
    comprovante_emitido_em: Date,
    status_pagamento: { type: String, default: 'Pendente' },
    timestamp: { type: Date, default: Date.now }
});
VencedorSchema.virtual('id').get(function(){ return this._id.toHexString(); });
VencedorSchema.set('toJSON', { virtuals: true });
const Vencedor = mongoose.model('Vencedor', VencedorSchema);

// Comissões
const ComissaoSchema = new mongoose.Schema({
    cambista_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Cambista', required: true },
    venda_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Venda', required: true },
    valor_venda: Number,
    valor_comissao: Number,
    status_pagamento: { type: String, default: 'pendente' },
    timestamp: { type: Date, default: Date.now }
});
ComissaoSchema.virtual('id').get(function(){ return this._id.toHexString(); });
ComissaoSchema.set('toJSON', { virtuals: true });
const Comissao = mongoose.model('Comissao', ComissaoSchema);

// Histórico de Créditos
const TransacaoCreditoSchema = new mongoose.Schema({
    cambista_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Cambista', required: true },
    admin_usuario: String,
    recarga_pedido_hash: String,
    recarga_centavos: Number,
    saldo_apos: Number,
    valor_alteracao: Number,
    tipo: String,
    venda_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Venda' },
    timestamp: { type: Date, default: Date.now }
});
const TransacaoCredito = mongoose.model('TransacaoCredito', TransacaoCreditoSchema);

// Pagamentos Pendentes
const PagamentoPendenteSchema = new mongoose.Schema({
    payment_id: { type: String, required: true, unique: true },
    mp_conta_id: String,
    socket_id: String,
    dados_compra_json: String,
    preco_unitario_centavos: Number,
    valor_total_centavos: Number,
    quantidade_compra: Number,
    acesso_hash: String,
    sorteio_id_especial: String,
    cambista_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Cambista' },
    timestamp: { type: Date, default: Date.now }
});
const PagamentoPendente = mongoose.model('PagamentoPendente', PagamentoPendenteSchema);
const LimiteAcesso = mongoose.model('LimiteAcesso', new mongoose.Schema({
    _id: String, total: Number, expira_em: { type: Date, expires: 0 }
}), 'pix_bingo_limites_acesso');
const SolicitacaoAcesso = mongoose.model('SolicitacaoAcesso', new mongoose.Schema({
    telefone: String, token_hash: String, estado: String,
    expira_em: { type: Date, expires: 0 }, criado_em: { type: Date, default: Date.now }
}), 'pix_bingo_recuperacoes');

// Planos de publicidade
const AdPlanSchema = new mongoose.Schema({
    nome: { type: String, required: true },
    dias: { type: Number, required: true, min: 1 },
    preco: { type: Number, required: true, min: 0 },
    segundos_exibicao: { type: Number, default: 10, min: 3, max: 60 },
    max_imagens: { type: Number, default: 1, min: 1, max: 3 },
    ativo: { type: Boolean, default: true },
    ordem: { type: Number, default: 0 },
    timestamp: { type: Date, default: Date.now }
});
const AdPlan = mongoose.model('AdPlan', AdPlanSchema);

const AdvertisementSchema = new mongoose.Schema({
    upload_acesso_hash: { type: String, select: false },
    empresa: { type: String, required: true },
    responsavel: String,
    whatsapp: String,
    email: String,
    plano_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AdPlan' },
    plano_nome: String,
    duracao_dias: { type: Number, required: true, min: 1 },
    valor_pago: { type: Number, default: 0 },
    segundos_exibicao: { type: Number, default: 10 },
    max_imagens: { type: Number, default: 1 },
    imagens: [{
        nome: String,
        mime: String,
        data: String
    }],
    status: {
        type: String,
        enum: ['pending_payment','awaiting_upload','pending_approval','active','paused','expired','rejected'],
        default: 'pending_payment'
    },
    payment_id: { type: String, index: true },
    mp_conta_id: String,
    payment_status: { type: String, default: 'pending' },
    origem: { type: String, enum: ['self_service','manual'], default: 'self_service' },
    data_inicio: Date,
    data_fim: Date,
    aprovado_em: Date,
    rejeitado_motivo: String,
    impressoes: { type: Number, default: 0 },
    ultima_impressao_em: Date,
    timestamp: { type: Date, default: Date.now }
});
AdvertisementSchema.virtual('id').get(function(){ return this._id.toHexString(); });
AdvertisementSchema.set('toJSON', { virtuals: true });
const Advertisement = mongoose.model('Advertisement', AdvertisementSchema);


// --- NOVO SCHEMA: ESTADO DO JOGO (PERSISTÊNCIA) ---
const GameStateSchema = new mongoose.Schema({
    chave: { type: String, default: 'estado_atual', unique: true },
    estado: String, // 'ESPERANDO', 'JOGANDO_LINHA', 'JOGANDO_CHEIA', etc.
    numero_sorteio: Number,
    numeros_sorteados: [Number],
    numeros_disponiveis: [Number],
    tempo_restante: Number,
    sorteio_especial_em_andamento: { type: Boolean, default: false },
    data_inicio: { type: Date, default: Date.now },
    sorteio_especial_id: String,
    especial_snapshot: mongoose.Schema.Types.Mixed,
    bots: { type: mongoose.Schema.Types.Mixed, default: {} },
    premio_linha_forcado: mongoose.Schema.Types.Mixed,
    sorteio_premio_linha_automatico: mongoose.Schema.Types.Mixed,
    pausa_linha_ate: Number,
    anuncio_linha: mongoose.Schema.Types.Mixed,
    resultado_final: mongoose.Schema.Types.Mixed
});
const GameState = mongoose.model('GameState', GameStateSchema);


const gestorEspeciais = criarGestorEspeciais({ Especial, Venda, PagamentoPendente });

// --- CONFIGURAÇÃO INICIAL DO SERVIDOR ---
const app = express();
app.set('trust proxy', 1);
const limitarLogin = criarLimiteAcesso({ Model: LimiteAcesso, namespace: 'login', obterConta: req => req.body?.usuario });
const limitarRecuperacao = criarLimiteAcesso({ Model: LimiteAcesso, namespace: 'recuperacao',
    obterConta: req => req.body?.telefone, maxIP: 20, maxConta: 3, janelaMs: 60 * 60 * 1000 });
const limitarCodigoManual = criarLimiteAcesso({ Model: LimiteAcesso, namespace: 'codigo-manual',
    obterConta: req => String(req.body?.telefone || '').replace(/\D/g, '').slice(-11) });
const server = http.createServer(app);
const io = new Server(server);
const PORTA = process.env.PORT || 3000;

// Mercado Pago
const gestorMP = criarGestorMercadoPago({ ...criarModelosMP(mongoose) });
async function clienteMP(registro) {
    const contexto = registro ? await gestorMP.paraPagamento(registro) : await gestorMP.paraNovaCobranca();
    const client = new MercadoPagoConfig({ accessToken: contexto.accessToken, options: { timeout: 5000 } });
    return { payment: new Payment(client), contaId: contexto.contaId, contexto };
}
const MERCADOPAGO_WEBHOOK_SECRET = process.env.MERCADOPAGO_WEBHOOK_SECRET;

function formatarDataBR(date) {
    if (!date) return '--';
    return new Date(date).toLocaleString('pt-BR', { timeZone: 'America/Porto_Velho' }); 
}

// --- INICIALIZAÇÃO DE DADOS PADRÃO ---
async function inicializarDados() {
    try {
        await prepararAdmin({ Admin, bcrypt, senhaInicial: process.env.ADMIN_BOOTSTRAP_PASSWORD });

        const configsDefault = [
            { chave: 'premio_linha', valor: '100.00' },
            { chave: 'premio_cheia', valor: '500.00' },
            { chave: 'preco_cartela', valor: '5.00' },
            { chave: 'sorteio_especial_ativo', valor: 'true' },
            { chave: 'sorteio_especial_valor', valor: '1000.00' },
            { chave: 'sorteio_especial_datahora', valor: '' },
            { chave: 'sorteio_especial_preco_cartela', valor: '10.00' },
            { chave: 'duracao_espera', valor: '20' },
            { chave: 'min_bots', valor: '80' },
            { chave: 'max_bots', valor: '150' },
            { chave: 'numero_sorteio_atual', valor: '500' },
            { chave: 'proximo_alvo_linha_global', valor: '250' },
            { chave: 'mostrar_promocao_dashboard', valor: 'false' },
            { chave: 'mensagem_promocional_dashboard', valor: '' }
        ];

        for (const conf of configsDefault) {
            const exists = await Config.findOne({ chave: conf.chave });
            if (!exists) {
                await Config.create(conf);
            }
        }
        const adPlanCount = await AdPlan.countDocuments();
        if (adPlanCount === 0) {
            await AdPlan.insertMany([
                { nome: '30 dias', dias: 30, preco: 99, segundos_exibicao: 10, max_imagens: 1, ativo: true, ordem: 1 },
                { nome: '60 dias', dias: 60, preco: 179, segundos_exibicao: 10, max_imagens: 2, ativo: true, ordem: 2 },
                { nome: '90 dias', dias: 90, preco: 249, segundos_exibicao: 12, max_imagens: 3, ativo: true, ordem: 3 }
            ]);
            console.log('Planos padrão de publicidade criados.');
        }

        console.log('Dados iniciais verificados.');
    } catch (e) {
        console.error('Erro na inicialização:', e.message);
        throw e;
    }
}

// --- MIDDLEWARES ---
const sessionMiddleware = session({
    secret: segredoSessao(process.env.SESSION_SECRET),
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({ 
        mongoUrl: MONGO_URI,
        // Coleção exclusiva: evita índices incompatíveis de outros sistemas no mesmo banco.
        collectionName: 'pix_do_bingo_http_sessions' 
    }),
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 }
});
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);

// Não permite cache HTTP de consultas ou páginas das áreas privadas.
app.use((req, res, next) => {
    if (/^\/(api|admin|cambista|master)(\/|$)/i.test(req.path)) {
        res.set('Cache-Control', 'no-store');
    }
    next();
});

// Webhook
app.post('/webhook-mercadopago', express.raw({ type: 'application/json' }), async (req, res) => {
    try {
        let reqBody;
        try {
            reqBody = JSON.parse(req.body.toString());
        } catch (e) {
            return res.sendStatus(400);
        }

        if (!validarWebhookMP(req, reqBody, MERCADOPAGO_WEBHOOK_SECRET)) return res.sendStatus(401);

        if (reqBody.type === 'payment') {
            const paymentId = reqBody.data.id;
            const pendente = await PagamentoPendente.findOne({ payment_id: paymentId });
            const anuncio = pendente ? null : await Advertisement.findOne({ payment_id: String(paymentId) });
            if (!pendente && !anuncio) return res.sendStatus(200);
            const { payment, contexto } = await clienteMP(pendente || anuncio);
            
            try {
                const pag = await payment.get({ id: paymentId });
                conferirRecebedor(pag, contexto);

                if (pag.status === 'approved') {
                    
                    if (pendente) {
                        const compraConfirmada = conferirValorPagoPix(pendente, pag);
                        const novaVenda = await comProtecaoRegular(() => confirmarVendaPix({
                            paymentId, pendente, Venda, Comissao, PagamentoPendente,
                            criarDadosVenda: async () => {
                                const dadosCompra = JSON.parse(pendente.dados_compra_json);
                                const cambistaId = pendente.cambista_id;
                                
                                let cartelasGeradas = [];
                                const valorTotal = compraConfirmada.valorTotal;
                                let vendaData = {
                                    nome_jogador: dadosCompra.nome,
                                    telefone: dadosCompra.telefone,
                                    quantidade_cartelas: compraConfirmada.quantidade,
                                    preco_unitario: compraConfirmada.precoUnitario,
                                    tipo_venda: 'Online',
                                    acesso_hash: pendente.acesso_hash,
                                    payment_id: paymentId,
                                    mp_conta_id: pendente.mp_conta_id || 'legacy',
                                    cambista_id: cambistaId
                                };

                                if (dadosCompra.tipo_compra === 'especial') {
                                    const especialOriginal = identificarEspecialPago(pendente, pag);
                                    vendaData.tipo_sorteio = 'especial_agendado';
                                    vendaData.sorteio_id_especial = especialOriginal;
                                    vendaData.sorteio_id = 0;
                                    const especial = await Especial.findById(especialOriginal).lean();
                                    if (!especial) throw new Error('Especial não encontrado para conferir o pagamento.');
                                    vendaData.especial_atrasado = especial.status !== 'agendado';
                                    for(let i=0; i<compraConfirmada.quantidade; i++) cartelasGeradas.push({ ...gerarDadosCartela(especialOriginal), premio_linha: 0, premio_cheia: especial.valor });
                                } else {
                                    const alvoAtual = rodadaVenda();
                                    const ofertaPrometida = dadosCompra.oferta || { linha: Number(PREMIO_LINHA), cheia: Number(PREMIO_CHEIA) };
                                    const sorteioAlvo = mesmaOferta(ofertaPrometida, ofertaRodada(alvoAtual)) ? alvoAtual : -1;
                                    vendaData.tipo_sorteio = 'regular';
                                    vendaData.sorteio_id = sorteioAlvo;
                                    if (sorteioAlvo === -1) vendaData.oferta_aguardada = ofertaPrometida;
                                    
                                    if (sorteioAlvo !== -1) for(let i=0; i<compraConfirmada.quantidade; i++) cartelasGeradas.push(gerarCartelaRegular(sorteioAlvo));
                                }

                                vendaData.valor_total = valorTotal;
                                vendaData.cartelas_json = JSON.stringify(cartelasGeradas);
                                return vendaData;
                            }
                        }));
                        console.log(`Venda confirmada #${novaVenda._id} via Webhook.`);
                    } else {
                        if (anuncio && anuncio.payment_status !== 'approved') {
                            anuncio.payment_status = 'approved';
                            anuncio.status = anuncio.imagens?.length ? 'pending_approval' : 'awaiting_upload';
                            anuncio.valor_pago = Number(pag.transaction_amount || anuncio.valor_pago || 0);
                            await anuncio.save();
                            console.log(`Pagamento do anúncio #${anuncio._id} aprovado.`);
                        }
                    }
                }
            } catch(errPayment) {
                console.error("Erro ao processar pagamento no MP:", errPayment.message);
                return res.sendStatus(500);
            }
        }
        res.sendStatus(200);
    } catch (e) {
        console.error('Erro geral no Webhook:', e.message);
        res.sendStatus(e.status === 503 ? 503 : 500);
    }
});

app.use(express.json({ limit: '12mb' }));

// --- VARIÁVEIS GLOBAIS DE MEMÓRIA ---
let PREMIO_LINHA = '100.00', PREMIO_CHEIA = '500.00', PRECO_CARTELA = '5.00';
let DURACAO_ESPERA_ATUAL = 20, MIN_BOTS_ATUAL = 80, MAX_BOTS_ATUAL = 150;
let numeroDoSorteio = 500;
let PRECO_CARTELA_ESPECIAL_ATUAL = '10.00', SORTEIO_ESPECIAL_DATAHORA = '', SORTEIO_ESPECIAL_ATIVO = 'false';
let sorteioEspecialEmAndamento = false;
let especialEmCurso = null;
let listaEspeciais = [];
let resultadoFinalAtual = null;
let jogoInicializado = false;
let PROXIMO_ALVO_LINHA_GLOBAL = 250;
let programacaoPremios = PADRAO;
const ofertasLinha = new Map();
const gestorMeta = criarGestorMeta({ mongoose, Venda, Controle: ControleLinha, Oferta: OfertaLinha });
function registrarOferta(id, oferta) {
    if (!(oferta.linha > 0)) oferta.linha = oferta.linha_programada > 0 ? oferta.linha_programada : Number(PREMIO_LINHA);
    oferta.reservada = oferta.metaCentavos > 0 && !oferta.devolvida;
    ofertasLinha.set(String(id), oferta);
}
function ofertaRodada(id) {
    const oferta = ofertasLinha.get(String(id));
    if (!oferta) throw new Error('Oferta da rodada indisponível. Tente novamente.');
    return oferta;
}
function gerarCartelaRegular(id) {
    const o = ofertaRodada(id);
    return { ...gerarDadosCartela(id), linha_reservada: o.reservada, premio_linha: o.linha, premio_cheia: o.cheia };
}
function precoRodada() { return Number(ofertaRodada(rodadaVenda()).preco ?? PRECO_CARTELA); }
function mesmaCotacao(a, b) {
    return mesmaOferta(a,b) && (b.preco === undefined || Number(a?.preco) === Number(b.preco));
}
function rodadaVenda() { return estadoJogo === 'ESPERANDO' && !sorteioEspecialEmAndamento ? numeroDoSorteio : numeroDoSorteio + 1; }
async function atualizarListaEspeciais() {
    listaEspeciais = await Especial.find({ status: { $ne: 'concluido' } }).sort({ datahora: 1 }).lean();
}
async function migrarEspecialLegado(salvo) {
    const marcador = await Config.findOne({ chave: 'especiais_migrados_v1' });
    if (marcador) return;
    const configs = {}; (await Config.find({})).forEach(c => configs[c.chave] = c.valor);
    const id = configs.sorteio_especial_datahora;
    if (id) await Especial.updateOne({ _id: id }, { $setOnInsert: {
        nome: 'Sorteio especial', datahora: id, valor: Number(configs.sorteio_especial_valor || 1000),
        preco: Number(configs.sorteio_especial_preco_cartela || 10),
        vendas_ativas: configs.sorteio_especial_ativo === 'true',
        suspenso: configs.sorteio_especial_ativo !== 'true' && !(salvo?.sorteio_especial_em_andamento && salvo.sorteio_especial_id === id),
        status: 'agendado', revisao: 1
    } }, { upsert: true });
    await Config.updateOne({ chave: 'especiais_migrados_v1' }, { $set: { valor: 'true' } }, { upsert: true });
}
function configsPublicas(map) {
    const publicas = {};
    for (const chave of ['premio_cheia','preco_cartela','sorteio_especial_ativo','sorteio_especial_datahora',
        'sorteio_especial_valor','sorteio_especial_preco_cartela','mostrar_promocao_dashboard','mensagem_promocional_dashboard']) {
        publicas[chave] = map[chave];
    }
    const proximoEspecial = especiaisPublicos(listaEspeciais)[0];
    const destaque = proximoEspecial;
    Object.assign(publicas, {
        especiais: especiaisPublicos(listaEspeciais),
        especial_em_andamento: especialEmCurso ? { id: String(especialEmCurso._id), nome: especialEmCurso.nome, valor: especialEmCurso.valor } : null,
        sorteio_especial_ativo: proximoEspecial ? 'true' : 'false',
        sorteio_especial_datahora: destaque?.datahora || '',
        sorteio_especial_valor: String(destaque?.valor || 0),
        sorteio_especial_preco_cartela: String(proximoEspecial?.preco || 0)
    });
    const venda = ofertaRodada(rodadaVenda()), atual = ofertaRodada(numeroDoSorteio);
    return { ...publicas, linha_reservada: Boolean(venda.reservada), premio_linha: String(venda.linha), premio_cheia: String(venda.cheia), preco_cartela: String(venda.preco ?? PRECO_CARTELA),
        rodada_oferta: rodadaVenda(), premio_linha_atual: String(atual.linha), premio_cheia_atual: String(atual.cheia) };
}
async function emitirOfertas() {
    const map = {}; (await Config.find({})).forEach(c => map[c.chave] = c.valor);
    io.emit('configAtualizada', configsPublicas(map));
}
async function prepararOferta(id) {
    const c = escolherConfiguracao(programacaoPremios, { linha:Number(PREMIO_LINHA), cheia:Number(PREMIO_CHEIA), preco:Number(PRECO_CARTELA) });
    const oferta = await gestorMeta.preparar(id, PROXIMO_ALVO_LINHA_GLOBAL, c.linha, c.cheia, c);
    registrarOferta(id, oferta);
    await encaminharComprasAguardando(id, oferta);
}
async function encaminharComprasAguardando(id, oferta) {
    const vendas = await Venda.find({ tipo_sorteio: 'regular', sorteio_id: -1 });
    for (const venda of vendas) {
        if (!mesmaOferta(venda.oferta_aguardada, oferta)) continue;
        const cartelas = Array.from({ length: venda.quantidade_cartelas }, () => gerarCartelaRegular(id));
        await Venda.updateOne({ _id: venda._id, sorteio_id: -1 }, { $set: {
            sorteio_id: id, cartelas_json: JSON.stringify(cartelas) }, $unset: { oferta_aguardada: '' } });
    }
}


async function carregarConfiguracoes() {
    try {
        const configs = await Config.find({});
        const map = {};
        configs.forEach(c => map[c.chave] = c.valor);

        PREMIO_LINHA = Number(map.premio_linha) > 0 ? map.premio_linha : '100.00';
        PREMIO_CHEIA = map.premio_cheia || '500.00';
        PRECO_CARTELA = map.preco_cartela || '5.00';
        programacaoPremios = map.programacao_premios ? validarProgramacao(JSON.parse(map.programacao_premios)) : PADRAO;
        DURACAO_ESPERA_ATUAL = parseInt(map.duracao_espera) || 20;
        MIN_BOTS_ATUAL = Number(map.min_bots ?? 80);
        MAX_BOTS_ATUAL = Number(map.max_bots ?? 150);
        numeroDoSorteio = parseInt(map.numero_sorteio_atual) || 500;
        
        SORTEIO_ESPECIAL_ATIVO = map.sorteio_especial_ativo || 'false';
        if (!sorteioEspecialEmAndamento) SORTEIO_ESPECIAL_DATAHORA = map.sorteio_especial_datahora || '';
        PRECO_CARTELA_ESPECIAL_ATUAL = map.sorteio_especial_preco_cartela || '10.00';
        PROXIMO_ALVO_LINHA_GLOBAL = parseFloat(map.proximo_alvo_linha_global || '250') || 250;
        
        console.log(`Configs carregadas. Sorteio Atual: #${numeroDoSorteio}`);
    } catch (err) {
        console.error("Erro ao carregar configurações:", err);
    }
}

// --- FUNÇÃO DE PERSISTÊNCIA ---
async function salvarEstadoJogo({ obrigatorio = false } = {}) {
    try {
        await GameState.findOneAndUpdate(
            { chave: 'estado_atual' },
            {
                estado: estadoJogo,
                numero_sorteio: numeroDoSorteio,
                numeros_sorteados: numerosSorteados,
                numeros_disponiveis: numerosDisponiveis,
                tempo_restante: tempoRestante,
                sorteio_especial_em_andamento: sorteioEspecialEmAndamento,
                sorteio_especial_id: especialEmCurso?._id || SORTEIO_ESPECIAL_DATAHORA,
                especial_snapshot: especialEmCurso,
                bots: Object.fromEntries(Object.entries(jogadores).filter(([, jogador]) => jogador.isBot)),
                premio_linha_forcado: premioLinhaForcado,
                sorteio_premio_linha_automatico: sorteioComPremioLinhaAutomatico,
                pausa_linha_ate: pausaLinhaAte,
                anuncio_linha: anuncioLinhaAtual,
                resultado_final: resultadoFinalAtual
            },
            { upsert: true }
        );
    } catch (e) {
        console.error("Erro ao salvar estado do jogo:", e);
        if (obrigatorio) throw e;
    }
}

// --- ROTAS DE ARQUIVOS ---
app.use(express.static(path.join(__dirname, 'public')));
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/dashboard-real', (req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/anuncie', (req, res) => res.sendFile(path.join(__dirname, 'public', 'anuncie.html')));
app.get('/api/oferta-regular', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ rodada: rodadaVenda(), reservada: ofertaRodada(rodadaVenda()).reservada, linha: ofertaRodada(rodadaVenda()).linha, cheia: ofertaRodada(rodadaVenda()).cheia, preco: precoRodada() });
});
app.get('/ping', (req, res) => res.send('pong'));

function lerCartelasDaVenda(venda) {
    if (!venda) return [];
    if (Array.isArray(venda.cartelas_json)) return venda.cartelas_json;
    if (typeof venda.cartelas_json !== 'string' || !venda.cartelas_json.trim()) return [];

    const parsed = JSON.parse(venda.cartelas_json);
    return Array.isArray(parsed) ? parsed : [];
}

// Fallback HTTP para sala de espera/jogo.
// Evita depender exclusivamente de uma resposta Socket.IO para carregar as cartelas.
app.get('/api/minhas-cartelas/:vendaId', async (req, res) => {
    try {
        if (!hashAcesso(req.headers['x-bingo-acesso'])) return res.status(403).json({ success: false, message: 'Recupere o acesso às cartelas neste aparelho.' });
        const { vendaId } = req.params;
        if (!mongoose.isValidObjectId(vendaId)) {
            return res.status(400).json({ success: false, message: 'ID da venda inválido.' });
        }

        const venda = await Venda.findById(vendaId).lean();
        if (!podeAcessarVenda(venda, req.headers['x-bingo-acesso'])) {
            return res.status(403).json({ success: false, message: 'Compra não autorizada neste aparelho. Solicite recuperação de acesso.' });
        }

        const cartelas = lerCartelasDaVenda(venda);
        if (venda.especial_atrasado) return res.status(409).json({ success: false, message: 'Pix confirmado após o início do especial. Procure a administração para conferência.' });
        const especialCompra = venda.tipo_sorteio === 'especial_agendado' ? await Especial.findById(venda.sorteio_id_especial).lean() : null;
        if (cartelas.length === 0) {
            return res.status(404).json({ success: false, message: 'Nenhuma cartela registrada nesta compra.' });
        }

        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            vendaId: String(venda._id),
            nome: venda.nome_jogador || '',
            telefone: venda.telefone || '',
            quantidade: cartelas.length,
            especial: especialCompra ? { nome: especialCompra.nome, datahora: especialCompra.datahora, valor: especialCompra.valor, status: especialCompra.status } : null,
            sorteioId: venda.tipo_sorteio === 'especial_agendado'
                ? venda.sorteio_id_especial
                : venda.sorteio_id,
            tipoSorteio: venda.tipo_sorteio || 'regular',
            cartelas
        });
    } catch (e) {
        console.error('Erro GET /api/minhas-cartelas/:vendaId:', e.message);
        return res.status(500).json({ success: false, message: 'Erro ao carregar cartelas.' });
    }
});




// --- PUBLICIDADE / AUTOATENDIMENTO ---
function sanitizeImagePayload(image) {
    if (!image || typeof image.data !== 'string') throw new Error('Imagem inválida.');
    const match = image.data.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error('Formato inválido. Use JPG, PNG ou WebP.');

    const mime = match[1];
    const base64 = match[2];
    const bytes = Buffer.byteLength(base64, 'base64');
    if (bytes > 2.5 * 1024 * 1024) throw new Error('Cada imagem deve ter no máximo 2,5 MB.');

    return {
        nome: String(image.nome || 'anuncio').slice(0, 120),
        mime,
        data: `data:${mime};base64,${base64}`
    };
}

async function expirarAnuncios() {
    const agora = new Date();
    await Advertisement.updateMany(
        { status: 'active', data_fim: { $lte: agora } },
        { $set: { status: 'expired' } }
    );
}

async function sincronizarPagamentoAnuncio(anuncio) {
    if (!anuncio?.payment_id || anuncio.payment_status === 'approved') return anuncio;
    try {
        const { payment, contexto } = await clienteMP(anuncio);
        const pag = await payment.get({ id: anuncio.payment_id });
        conferirRecebedor(pag, contexto);
        anuncio.payment_status = pag.status || anuncio.payment_status;
        if (pag.status === 'approved') {
            anuncio.valor_pago = Number(pag.transaction_amount || anuncio.valor_pago || 0);
            anuncio.status = anuncio.imagens?.length ? 'pending_approval' : 'awaiting_upload';
        }
        await anuncio.save();
    } catch (e) {
        console.error('Falha ao sincronizar pagamento de anúncio:', e.message);
    }
    return anuncio;
}

app.get('/api/ads/plans', async (req, res) => {
    try {
        const plans = await AdPlan.find({ ativo: true }).sort({ ordem: 1, dias: 1 }).lean();
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, plans });
    } catch (e) {
        res.status(500).json({ success: false, message: 'Erro ao carregar planos.' });
    }
});

app.post('/api/ads/create-payment', async (req, res) => {
    try {
        const { planId, empresa, responsavel, whatsapp, email } = req.body || {};
        if (!mongoose.isValidObjectId(planId)) return res.status(400).json({ success:false, message:'Plano inválido.' });
        if (!empresa || !responsavel || !whatsapp || !email) {
            return res.status(400).json({ success:false, message:'Preencha empresa, responsável, WhatsApp e e-mail.' });
        }
        if (!process.env.BASE_URL) return res.status(500).json({ success:false, message:'BASE_URL não configurada.' });

        const plano = await AdPlan.findOne({ _id: planId, ativo: true });
        if (!plano) return res.status(404).json({ success:false, message:'Plano não encontrado.' });

        const uploadToken = crypto.randomBytes(32).toString('hex');
        const anuncio = await Advertisement.create({
            upload_acesso_hash: hashAcesso(uploadToken),
            empresa: String(empresa).trim().slice(0,120),
            responsavel: String(responsavel).trim().slice(0,120),
            whatsapp: String(whatsapp).replace(/\D/g,'').slice(0,20),
            email: String(email).trim().toLowerCase().slice(0,160),
            plano_id: plano._id,
            plano_nome: plano.nome,
            duracao_dias: plano.dias,
            valor_pago: plano.preco,
            segundos_exibicao: plano.segundos_exibicao,
            max_imagens: plano.max_imagens,
            status: 'pending_payment',
            payment_status: 'pending',
            origem: 'self_service'
        });

        const { payment, contaId } = await clienteMP();
        const body = {
            transaction_amount: Number(plano.preco),
            description: `Publicidade Pix do Bingo - ${plano.nome}`,
            payment_method_id: 'pix',
            notification_url: `${process.env.BASE_URL}/webhook-mercadopago`,
            external_reference: `ad:${anuncio._id}`,
            payer: {
                email: anuncio.email,
                first_name: anuncio.responsavel
            }
        };
        const response = await payment.create({ body });

        anuncio.payment_id = String(response.id);
        anuncio.mp_conta_id = contaId;
        await anuncio.save();

        res.json({
            success: true,
            adId: String(anuncio._id),
            uploadToken,
            paymentId: String(response.id),
            qrCodeBase64: response.point_of_interaction?.transaction_data?.qr_code_base64 || '',
            qrCodeCopiaCola: response.point_of_interaction?.transaction_data?.qr_code || '',
            plan: { nome: plano.nome, dias: plano.dias, preco: plano.preco, maxImagens: plano.max_imagens }
        });
    } catch (e) {
        console.error('Erro ao criar pagamento de anúncio:', e);
        res.status(500).json({ success:false, message:'Não foi possível gerar o PIX do anúncio.' });
    }
});

app.get('/api/ads/:id/status', async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false});
        let anuncio = await Advertisement.findById(req.params.id);
        if (!anuncio) return res.status(404).json({success:false, message:'Anúncio não encontrado.'});

        anuncio = await sincronizarPagamentoAnuncio(anuncio);
        res.set('Cache-Control', 'no-store');
        res.json({
            success: true,
            status: anuncio.status,
            paymentStatus: anuncio.payment_status,
            maxImages: anuncio.max_imagens,
            empresa: anuncio.empresa,
            dataInicio: anuncio.data_inicio,
            dataFim: anuncio.data_fim,
            rejeitadoMotivo: anuncio.rejeitado_motivo || ''
        });
    } catch (e) {
        res.status(500).json({success:false});
    }
});

app.post('/api/ads/:id/upload', async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false, message:'Anúncio inválido.'});
        let anuncio = await Advertisement.findById(req.params.id).select('+upload_acesso_hash');
        if (!anuncio) return res.status(404).json({success:false, message:'Anúncio não encontrado.'});

        const recebido = hashAcesso(req.headers['x-bingo-anuncio']);
        if (!recebido || !/^[a-f0-9]{64}$/.test(anuncio.upload_acesso_hash || '') ||
            !crypto.timingSafeEqual(Buffer.from(recebido, 'hex'), Buffer.from(anuncio.upload_acesso_hash, 'hex'))) {
            return res.status(403).json({ success:false, message:'Envio não autorizado neste aparelho. Entre em contato com a administração para recuperar o acesso ao anúncio.' });
        }
        anuncio = await sincronizarPagamentoAnuncio(anuncio);
        if (anuncio.payment_status !== 'approved') {
            return res.status(409).json({success:false, message:'O pagamento ainda não foi aprovado.'});
        }

        const imagensRecebidas = Array.isArray(req.body?.images) ? req.body.images : [];
        if (imagensRecebidas.length < 1) return res.status(400).json({success:false, message:'Envie pelo menos uma imagem.'});
        if (imagensRecebidas.length > anuncio.max_imagens) {
            return res.status(400).json({success:false, message:`Seu plano permite até ${anuncio.max_imagens} imagem(ns).`});
        }

        const imagens = imagensRecebidas.map(sanitizeImagePayload);
        anuncio.imagens = imagens;
        anuncio.status = 'pending_approval';
        await anuncio.save();

        res.json({success:true, status:anuncio.status, message:'Material enviado. Agora ele aguarda aprovação do administrador.'});
    } catch (e) {
        res.status(400).json({success:false, message:e.message || 'Erro ao enviar material.'});
    }
});

app.get('/api/ads/active/list', async (req, res) => {
    try {
        await expirarAnuncios();
        const anuncios = await Advertisement.find({
            status: 'active',
            data_inicio: { $lte: new Date() },
            data_fim: { $gt: new Date() },
            'imagens.0': { $exists: true }
        }).sort({ aprovado_em: -1 }).limit(20).lean();

        res.set('Cache-Control', 'no-store');
        res.json({
            success: true,
            ads: anuncios.map(a => ({
                id: String(a._id),
                empresa: a.empresa,
                segundosExibicao: a.segundos_exibicao || 10,
                images: (a.imagens || []).map(img => ({ data: img.data, mime: img.mime, nome: img.nome }))
            }))
        });
    } catch (e) {
        res.status(500).json({success:false, ads:[]});
    }
});

app.post('/api/ads/:id/impression', async (req, res) => {
    try {
        if (mongoose.isValidObjectId(req.params.id)) {
            await Advertisement.updateOne(
                { _id:req.params.id, status:'active' },
                { $inc:{ impressoes:1 }, $set:{ ultima_impressao_em:new Date() } }
            );
        }
        res.json({success:true});
    } catch (e) {
        res.json({success:false});
    }
});

// --- ADMIN PUBLICIDADE ---
app.get('/admin/ads/plans', checkAdmin, async (req, res) => {
    const plans = await AdPlan.find({}).sort({ ordem:1, dias:1 }).lean();
    res.json({success:true, plans});
});

app.post('/admin/ads/plans', checkAdmin, async (req, res) => {
    try {
        const { id, nome, dias, preco, segundosExibicao, maxImagens, ativo, ordem } = req.body || {};
        const payload = {
            nome: String(nome || '').trim(),
            dias: Math.max(1, Number(dias) || 1),
            preco: Math.max(0, Number(preco) || 0),
            segundos_exibicao: Math.min(60, Math.max(3, Number(segundosExibicao) || 10)),
            max_imagens: Math.min(3, Math.max(1, Number(maxImagens) || 1)),
            ativo: ativo !== false,
            ordem: Number(ordem) || 0
        };
        if (!payload.nome) return res.status(400).json({success:false,message:'Nome obrigatório.'});

        let plan;
        if (id && mongoose.isValidObjectId(id)) {
            plan = await AdPlan.findByIdAndUpdate(id, payload, {new:true});
        } else {
            plan = await AdPlan.create(payload);
        }
        res.json({success:true, plan});
    } catch (e) {
        res.status(500).json({success:false,message:e.message});
    }
});

app.get('/admin/ads/list', checkAdmin, async (req, res) => {
    try {
        await expirarAnuncios();
        const ads = await Advertisement.find({}).sort({ timestamp:-1 }).limit(100).lean();
        res.json({success:true, ads});
    } catch (e) {
        res.status(500).json({success:false, ads:[]});
    }
});

app.post('/admin/ads/:id/status', checkAdmin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false});
        const anuncio = await Advertisement.findById(req.params.id);
        if (!anuncio) return res.status(404).json({success:false,message:'Anúncio não encontrado.'});

        const action = String(req.body?.action || '');
        if (action === 'approve') {
            if (!anuncio.imagens?.length) return res.status(400).json({success:false,message:'O anúncio não possui imagem.'});
            const inicio = new Date();
            const fim = new Date(inicio.getTime() + anuncio.duracao_dias * 86400000);
            anuncio.status = 'active';
            anuncio.data_inicio = inicio;
            anuncio.data_fim = fim;
            anuncio.aprovado_em = inicio;
            anuncio.rejeitado_motivo = '';
        } else if (action === 'pause') {
            anuncio.status = 'paused';
        } else if (action === 'resume') {
            if (anuncio.data_fim && anuncio.data_fim <= new Date()) return res.status(409).json({success:false,message:'Anúncio expirado. Prorrogue antes de reativar.'});
            anuncio.status = 'active';
        } else if (action === 'reject') {
            anuncio.status = 'rejected';
            anuncio.rejeitado_motivo = String(req.body?.reason || 'Material não aprovado.').slice(0,300);
        } else {
            return res.status(400).json({success:false,message:'Ação inválida.'});
        }
        await anuncio.save();
        res.json({success:true, ad:anuncio});
    } catch (e) {
        res.status(500).json({success:false,message:e.message});
    }
});

app.post('/admin/ads/:id/extend', checkAdmin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false});
        const dias = Math.max(1, Number(req.body?.days) || 0);
        const anuncio = await Advertisement.findById(req.params.id);
        if (!anuncio) return res.status(404).json({success:false});

        const base = anuncio.data_fim && anuncio.data_fim > new Date() ? anuncio.data_fim : new Date();
        anuncio.data_fim = new Date(base.getTime() + dias * 86400000);
        if (anuncio.status === 'expired' && anuncio.imagens?.length) anuncio.status = 'active';
        await anuncio.save();
        res.json({success:true, ad:anuncio});
    } catch (e) {
        res.status(500).json({success:false,message:e.message});
    }
});

app.post('/admin/ads/manual', checkAdmin, async (req, res) => {
    try {
        const { empresa, responsavel, whatsapp, email, dias, segundosExibicao, images } = req.body || {};
        if (!empresa) return res.status(400).json({success:false,message:'Informe a empresa.'});
        const imagensRecebidas = Array.isArray(images) ? images : [];
        if (!imagensRecebidas.length) return res.status(400).json({success:false,message:'Envie uma imagem.'});
        if (imagensRecebidas.length > 3) return res.status(400).json({success:false,message:'Máximo de 3 imagens.'});

        const imagens = imagensRecebidas.map(sanitizeImagePayload);
        const inicio = new Date();
        const duracao = Math.max(1, Number(dias) || 30);
        const anuncio = await Advertisement.create({
            empresa:String(empresa).trim().slice(0,120),
            responsavel:String(responsavel || 'Admin').trim().slice(0,120),
            whatsapp:String(whatsapp || '').replace(/\D/g,'').slice(0,20),
            email:String(email || '').trim().toLowerCase().slice(0,160),
            plano_nome:'Cadastro manual',
            duracao_dias:duracao,
            valor_pago:0,
            segundos_exibicao:Math.min(60,Math.max(3,Number(segundosExibicao)||10)),
            max_imagens:3,
            imagens,
            status:'active',
            payment_status:'manual',
            origem:'manual',
            data_inicio:inicio,
            data_fim:new Date(inicio.getTime()+duracao*86400000),
            aprovado_em:inicio
        });
        res.json({success:true, ad:anuncio});
    } catch (e) {
        res.status(400).json({success:false,message:e.message});
    }
});

app.delete('/admin/ads/:id', checkAdmin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false});
        await Advertisement.deleteOne({_id:req.params.id});
        res.json({success:true});
    } catch (e) {
        res.status(500).json({success:false});
    }
});

// --- ROTAS ADMIN ---
app.get('/admin/logout', sairAdmin);
app.post('/admin/logout', sairAdmin);

app.post('/admin/login', limitarLogin, async (req, res) => {
    if (typeof req.body?.usuario !== 'string' || typeof req.body?.senha !== 'string' ||
        req.body.usuario.length > 100 || req.body.senha.length > 200) return res.status(401).json({ success: false, message: 'Credenciais inválidas' });
    const { usuario, senha } = req.body;
    try {
        const admin = await Admin.findOne({ usuario });
        if (admin && await bcrypt.compare(senha, admin.senha)) {
            iniciarSessaoAdmin(req, res, usuario);
        } else {
            res.status(401).json({ success: false, message: 'Credenciais inválidas' });
        }
    } catch (e) {
        res.status(500).json({ success: false, message: 'Erro interno' });
    }
});
function checkAdmin(req, res, next) {
    if (req.session?.isAdmin === true) return next();

    const accept = typeof req.headers?.accept === 'string' ? req.headers.accept.toLowerCase() : '';
    const rotaDeDados = /^\/admin\/(api|ads)(\/|$)/i.test(req.path || '');
    const operacao = req.method && req.method !== 'GET' && req.method !== 'HEAD';
    if (req.xhr || rotaDeDados || operacao || accept.includes('json')) {
        return res.status(403).json({ success: false, message: 'Não autorizado' });
    }
    return res.redirect('/admin/login.html');
}

app.get('/admin/session', checkAdmin, (req, res) => res.json({ success: true }));
registrarRotasMercadoPago({ app, checkAdmin, gestor: gestorMP });

app.post('/api/acesso/manual', limitarCodigoManual, async (req, res) => {
    try {
        if (await vincularManual(Venda, req.body, numeroDoSorteio)) return res.json({ success: true });
        res.status(400).json({ success: false, message: 'Confira o telefone e o código da compra recente. Se já usou o código em outro aparelho, solicite a recuperação de acesso.' });
    } catch (error) {
        res.status(error.status === 400 ? 400 : 503).json({ success: false, message: 'Não foi possível vincular a venda manual. Confira o telefone e tente novamente.' });
    }
});

app.post('/api/acesso/solicitar', limitarRecuperacao, async (req, res) => {
    try {
        const token_hash = hashAcesso(req.body?.acessoToken), telefone = telefoneAcesso(req.body?.telefone);
        if (!token_hash) return res.status(400).json({ success: false, message: 'Atualize a página para solicitar acesso.' });
        const id = crypto.createHash('sha256').update(token_hash + ':' + telefone).digest('hex').slice(0, 24);
        await SolicitacaoAcesso.findByIdAndUpdate(id, { $set: { telefone, token_hash, estado: 'solicitado',
            expira_em: new Date(Date.now() + 24 * 60 * 60 * 1000) } }, { upsert: true });
        res.json({ success: true, codigo: id });
    } catch (error) { res.status(error.status === 400 ? 400 : 503).json({ success: false, message: 'Não foi possível solicitar acesso. Confira o telefone e tente novamente.' }); }
});
app.get('/admin/api/acessos', checkAdmin, async (req, res) => {
    try {
        const itens = await SolicitacaoAcesso.find({ estado: 'solicitado', expira_em: { $gt: new Date() } }).sort({ criado_em: -1 }).limit(100);
        res.json({ success: true, solicitacoes: itens.map(x => ({ id: String(x._id), telefone: x.telefone })) });
    } catch { res.status(503).json({ success: false, message: 'Falha ao consultar solicitações.' }); }
});
app.post('/admin/api/acessos/:id/autorizar', checkAdmin, async (req, res) => {
    try {
        if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(400).json({ success: false, message: 'Solicitação inválida.' });
        const item = await SolicitacaoAcesso.findById(req.params.id);
        if (!item || item.estado !== 'solicitado' || new Date(item.expira_em) <= new Date()) return res.status(404).json({ success: false, message: 'Solicitação ausente ou expirada.' });
        await Venda.updateMany({ telefone: filtroTelefone(item.telefone) }, { $addToSet: { acessos_hashes: item.token_hash } });
        await SolicitacaoAcesso.updateOne({ _id: item._id }, { $set: { estado: 'aprovado' } });
        res.json({ success: true });
    } catch { res.status(503).json({ success: false, message: 'Falha ao autorizar acesso.' }); }
});

app.get('/admin/api/programacao-premios', checkAdmin, async (req,res) => {
    try {
        const doc = await Config.findOne({ chave:'programacao_premios' });
        res.set('Cache-Control','no-store');
        res.json({ success:true, programa:doc ? validarProgramacao(JSON.parse(doc.valor)) : PADRAO, versao:versaoProgramacao(doc?.valor) });
    } catch { res.status(503).json({ success:false, message:'Não foi possível consultar as combinações.' }); }
});
app.put('/admin/api/programacao-premios', checkAdmin, async (req,res) => {
    try {
        const programa = validarProgramacao(req.body?.programa);
        await comProtecaoRegular(async () => {
            const doc = await Config.findOne({ chave:'programacao_premios' });
            if (req.body.versao !== versaoProgramacao(doc?.valor)) throw Object.assign(new Error('As combinações mudaram em outra janela. Recarregue antes de salvar.'),{status:409});
            const valor = JSON.stringify(programa);
            if (doc) {
                const r = await Config.updateOne({ _id:doc._id, valor:doc.valor },{ $set:{valor} });
                if (!r.matchedCount) throw Object.assign(new Error('Atualização concorrente. Recarregue as combinações.'),{status:409});
            } else await Config.create({chave:'programacao_premios',valor});
            programacaoPremios = programa;
            res.json({success:true,versao:versaoProgramacao(valor)});
        });
    } catch(e) { res.status(e.status===400?400:e.status===409||e.code===11000?409:503).json({success:false,message:e.status?e.message:'Não foi possível salvar as combinações.'}); }
});

app.get('/api/especiais', async (req, res) => {
    try {
        const lista = await Especial.find({ status: 'agendado' }).lean();
        res.json({ success: true, especiais: especiaisPublicos(lista) });
    } catch { res.status(503).json({ success: false, message: 'Não foi possível consultar os especiais.' }); }
});
app.get('/admin/api/especiais', checkAdmin, async (req, res) => {
    try {
        const [abertos, historico] = await Promise.all([
            Especial.find({ status: { $ne: 'concluido' } }).sort({ datahora: 1 }).limit(200).lean(),
            Especial.find({ status: 'concluido' }).sort({ datahora: -1 }).limit(100).lean()
        ]);
        const especiais = [...abertos, ...historico];
        const ids = especiais.map(e => e._id);
        const vendas = await Venda.aggregate([{ $match: { tipo_sorteio: 'especial_agendado', sorteio_id_especial: { $in: ids } } },
            { $group: { _id: '$sorteio_id_especial', cartelas: { $sum: '$quantidade_cartelas' }, valor: { $sum: '$valor_total' },
                atrasados: { $sum: { $cond: ['$especial_atrasado', 1, 0] } } } }]);
        const pendencias = await Venda.find({ tipo_sorteio: 'especial_agendado', especial_atrasado: true, sorteio_id_especial: { $in: ids } }).select('sorteio_id_especial nome_jogador telefone valor_total').limit(100).lean();
        res.json({ success: true, especiais: especiais.map(e => ({ ...e, pendencias: pendencias.filter(p => p.sorteio_id_especial === e._id), vendas: vendas.find(v => v._id === e._id) || { cartelas: 0, valor: 0, atrasados: 0 } })) });
    } catch { res.status(503).json({ success: false, message: 'Não foi possível consultar os especiais.' }); }
});
for (const method of ['post', 'put', 'delete']) {
    app[method](method === 'post' ? '/admin/api/especiais' : '/admin/api/especiais/:id', checkAdmin, async (req, res) => {
        try {
            await comProtecaoEspecial(async () => {
                if (method === 'delete') await gestorEspeciais.excluir(req.params.id);
                else await gestorEspeciais.salvar(req.body, method === 'put' ? req.params.id : null);
                await atualizarListaEspeciais();
            });
            await emitirOfertas();
            res.json({ success: true });
        } catch (e) { res.status([400,404,409].includes(e.status) ? e.status : 503).json({ success: false, message: e.status ? e.message : 'Não foi possível salvar o especial.' }); }
    });
}

app.get('/admin/premios-e-preco', checkAdmin, async (req, res) => {
    const configs = await Config.find({});
    const map = {};
    configs.forEach(c => map[c.chave] = c.valor);
    res.json(map);
});

app.post('/admin/premios-e-preco', checkAdmin, async (req, res) => {
    try {
        await comProtecaoEspecial(async () => {
        if (Object.hasOwn(req.body || {}, 'programacao_premios')) throw Object.assign(new Error('Use a área de combinações para alterar a programação.'), { status:400 });
        if (Object.keys(req.body || {}).some(k => k.startsWith('sorteio_especial_'))) throw Object.assign(new Error('Gerencie os especiais na nova seção Sorteios especiais agendados. Atualize o painel.'), { status: 400 });
        const dados = validarConfigEspecial(validarConfigValores(req.body), {
            ativo: SORTEIO_ESPECIAL_ATIVO, datahora: SORTEIO_ESPECIAL_DATAHORA,
            emAndamento: sorteioEspecialEmAndamento
        });
        await protegerEspecialVendido({ dados, dataAtual: SORTEIO_ESPECIAL_DATAHORA, Venda, PagamentoPendente, Config });
        for (const [chave, valor] of Object.entries(dados)) {
            await Config.findOneAndUpdate({ chave }, { valor: String(valor) }, { upsert: true });
        }
        await carregarConfiguracoes();
        
        const novasConfigs = await Config.find({});
        const map = {};
        novasConfigs.forEach(c => map[c.chave] = c.valor);
        io.emit('configAtualizada', configsPublicas(map));
        
        res.json({ success: true });
        });
    } catch (e) {
        res.status(e.status === 400 ? 400 : 500).json({ success: false, message: e.message });
    }
});

app.post('/admin/gerar-cartelas', checkAdmin, async (req, res) => {
    try {
        const venda = await comProtecaoRegular(async () => {
        const dados = validarVendaManual(req.body, precoRodada());
        return registrarVendaManual({
            Venda, usuario: req.session.usuario, pedidoId: req.headers['idempotency-key'], dados,
            criarDados: () => {
                if (sorteioEspecialEmAndamento) {
                    const error = new Error('Sorteio Especial em andamento'); error.status = 400; throw error;
                }
                const sorteioAlvo = estadoJogo === 'ESPERANDO' ? numeroDoSorteio : numeroDoSorteio + 1;
                if (!mesmaCotacao(req.body.oferta, ofertaRodada(sorteioAlvo))) throw Object.assign(new Error('Os prêmios mudaram. Confira a oferta antes de vender.'), { status: 400 });
                const cartelas = Array.from({ length: dados.quantidade }, () => gerarCartelaRegular(sorteioAlvo));
                return { sorteio_id: sorteioAlvo, nome_jogador: dados.nome, telefone: dados.telefone,
                    quantidade_cartelas: dados.quantidade, valor_total: dados.valorTotal,
                    tipo_venda: 'Manual', tipo_sorteio: 'regular', cartelas_json: JSON.stringify(cartelas) };
            }
        });
        });
        const cartelas = JSON.parse(venda.cartelas_json);
        const manualPlayerId = `db_${venda._id}`;
        const sorteioAlvoAtual = estadoJogo === 'ESPERANDO' ? numeroDoSorteio : numeroDoSorteio + 1;
        if (!sorteioEspecialEmAndamento && venda.sorteio_id === sorteioAlvoAtual && !jogadores[manualPlayerId]) {
            jogadores[manualPlayerId] = { vendaId: String(venda._id), nome: venda.nome_jogador,
                telefone: venda.telefone, isManual: true, cartelas };
            io.emit('contagemJogadores', getContagemJogadores());
        }
        const codigo = venda.acesso_hash ? null : codigoManual(venda);
        return res.json(codigo ? cartelas.map(c => ({ ...c, codigoManual: codigo })) : cartelas);
    } catch (error) {
        if (![400, 409, 503].includes(error.status)) console.error('Erro ao gerar cartelas manuais:', error.message);
        return res.status([400, 409, 503].includes(error.status) ? error.status : 503).json({
            success: false, message: error.status ? error.message : 'Não foi possível confirmar a venda. Tente novamente com os mesmos dados.'
        });
    }
});

app.get('/admin/api/vendas', checkAdmin, async (req, res) => {
    try {
    const paginaPedida = lerPagina(req.query);
    const periodo = req.query.periodo ?? 'todas';
    if (!['todas', '30dias'].includes(periodo)) {
        return res.status(400).json({ success: false, message: 'Período de vendas inválido.' });
    }
    const filtro = { ...filtroBuscaVendas(req.query.busca), ...(periodo === '30dias'
        ? { timestamp: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } : {}) };
    const [resumo] = await Venda.aggregate([
        { $match: filtro },
        { $group: { _id: null, totalRegistros: { $sum: 1 },
            total: { $sum: '$valor_total' }, qtd: { $sum: '$quantidade_cartelas' } } }
    ]);
    const paginacao = paginacaoAdmin(paginaPedida, resumo?.totalRegistros || 0);
    const vendas = await Venda.find(filtro).sort({ timestamp: -1, _id: -1 })
        .skip((paginacao.pagina - 1) * paginacao.porPagina).limit(paginacao.porPagina)
        .select('timestamp sorteio_id tipo_sorteio sorteio_id_especial especial_atrasado nome_jogador telefone quantidade_cartelas valor_total tipo_venda');
    const formatadas = vendas.map(v => ({
        ...v.toObject(),
        data_formatada: formatarDataBR(v.timestamp),
        sorteio_id: v.tipo_sorteio === 'especial_agendado' ? v.sorteio_id_especial : v.sorteio_id
    }));
    
    const total = resumo?.total || 0;
    const qtd = resumo?.qtd || 0;
    
    res.json({ success: true, vendas: formatadas, totais: { faturamento_total: total, cartelas_total: qtd }, paginacao });
    } catch (error) {
        res.status(error.status === 400 ? 400 : 503).json({ success: false,
            message: error.status === 400 ? error.message : 'Não foi possível carregar as vendas. Tente novamente.' });
    }
});

app.get('/admin/api/vendas/:id/cartelas', checkAdmin, async (req, res) => {
    try {
        res.json(await consultarCartelasManuais({ Venda, id: req.params.id }));
    } catch (error) {
        const status = [400, 404, 409].includes(error.status) ? error.status : 503;
        if (status === 503) console.error('Falha ao consultar cartelas para reimpressão:', error.message);
        res.status(status).json({ success: false, message: status === 503
            ? 'Não foi possível carregar as cartelas. Tente novamente.' : error.message });
    }
});

app.post('/admin/api/vendas/limpar', checkAdmin, (req, res) => {
    // Bloqueia também páginas antigas que ainda tentem apagar o histórico.
    res.status(410).json({ success: false, message: 'A exclusão de vendas foi desativada. Atualize o painel e use o filtro para ocultar vendas antigas.' });
});

app.get('/admin/api/vencedores', checkAdmin, async (req, res) => {
    const vencedores = await Vencedor.find().sort({ timestamp: -1 });
    const formatados = vencedores.map(v => ({
        ...v.toObject(),
        data_formatada: formatarDataBR(v.timestamp),
        id: v._id 
    }));
    res.json({ success: true, vencedores: formatados });
});

app.post('/admin/api/vencedor/pagar', checkAdmin, async (req, res) => {
    const pago = await Vencedor.findOneAndUpdate(
        { _id: req.body.id, status_pagamento: 'Pendente' }, { status_pagamento: 'Pago' });
    if (!pago) return res.status(409).json({ success: false, message: 'Não há pagamento pendente.' });
    res.json({ success: true });
});

app.post('/admin/api/vencedores/limpar', checkAdmin, async (req, res) => {
    const r = await Vencedor.deleteMany({});
    res.json({ success: true, changes: r.deletedCount });
});

app.get('/admin/api/cambistas', checkAdmin, async (req, res) => {
    const lista = await Cambista.find().sort({ usuario: 1 });
    const formatados = lista.map(c => ({...c.toObject(), id: c._id}));
    res.json({ success: true, cambistas: formatados });
});

app.post('/admin/api/cambistas/criar', checkAdmin, async (req, res) => {
    try {
        const hash = await bcrypt.hash(req.body.senha, 10);
        const novo = await Cambista.create({ usuario: req.body.usuario, senha: hash });
        res.json({ success: true, id: novo._id });
    } catch(e) {
        res.status(400).json({ success: false, message: 'Erro ou usuário já existe' });
    }
});

app.post('/admin/api/cambistas/toggle-status', checkAdmin, async (req, res) => {
    const cambista = await Cambista.findById(req.body.cambistaId);
    if (!cambista) return res.status(404).json({ success: false });
    cambista.ativo = !cambista.ativo;
    await cambista.save();
    res.json({ success: true, novoStatus: cambista.ativo });
});

app.post('/admin/api/cambistas/adicionar-creditos', checkAdmin, async (req, res) => {
    try {
        res.json(await realizarRecarga({ mongoose, Cambista, TransacaoCredito,
            body: req.body, usuario: req.session.usuario, pedidoId: req.headers['idempotency-key'] }));
    } catch (error) {
        const status = [400, 404, 409].includes(error.status) ? error.status : 503;
        if (status === 503) console.error('Falha ao confirmar recarga:', error.message);
        res.status(status).json({ success: false, message: status !== 503
            ? error.message : 'Não foi possível confirmar a recarga. Confira o saldo e o histórico antes de tentar novamente.' });
    }
});
app.get('/admin/api/comissoes', checkAdmin, async (req, res) => {
    try {
    const paginaPedida = lerPagina(req.query);
    const [resumo] = await Comissao.aggregate([
        { $group: { _id: null, totalRegistros: { $sum: 1 }, totalPendente: {
            $sum: { $cond: [{ $eq: ['$status_pagamento', 'pendente'] }, '$valor_comissao', 0] }
        } } }
    ]);
    const paginacao = paginacaoAdmin(paginaPedida, resumo?.totalRegistros || 0);
    const comissoes = await Comissao.find()
        .populate('cambista_id', 'usuario')
        .populate('venda_id', 'nome_jogador')
        .sort({ timestamp: -1, _id: -1 })
        .skip((paginacao.pagina - 1) * paginacao.porPagina).limit(paginacao.porPagina);
        
    const formatadas = comissoes.map(c => ({
        id: c._id,
        valor_venda: c.valor_venda,
        valor_comissao: c.valor_comissao,
        status_pagamento: c.status_pagamento,
        data_formatada: formatarDataBR(c.timestamp),
        nome_jogador: c.venda_id ? c.venda_id.nome_jogador : 'Desconhecido',
        cambista_usuario: c.cambista_id ? c.cambista_id.usuario : 'Removido'
    }));
    
    res.json({ success: true, comissoes: formatadas, totalPendente: resumo?.totalPendente || 0, paginacao });
    } catch (error) {
        res.status(error.status === 400 ? 400 : 503).json({ success: false,
            message: error.status === 400 ? error.message : 'Não foi possível carregar as comissões. Tente novamente.' });
    }
});

app.post('/admin/api/comissao/pagar', checkAdmin, async (req, res) => {
    try {
        res.json(await confirmarComissaoPaga({ Comissao, id: req.body?.id }));
    } catch (error) {
        const status = [400, 404, 409].includes(error.status) ? error.status : 503;
        if (status === 503) console.error('Falha ao confirmar comissão:', error.message);
        res.status(status).json({ success: false, message: status === 503
            ? 'Não foi possível confirmar a comissão. Atualize a listagem e tente novamente.' : error.message });
    }
});

// --- ROTAS CAMBISTA (CORRIGIDO PARA LER O BODY) ---
function checkCambista(req, res, next) {
    if (req.session.isCambista) next();
    else res.status(403).json({ success: false });
}

app.get('/cambista/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'cambista', 'login.html')));
app.get('/cambista/login.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'cambista', 'login.html')));
app.use('/cambista', express.static(path.join(__dirname, 'public', 'cambista')));

app.post('/cambista/login', limitarLogin, async (req, res) => {
    if (typeof req.body?.usuario !== 'string' || typeof req.body?.senha !== 'string' ||
        req.body.usuario.length > 100 || req.body.senha.length > 200) return res.status(401).json({ success: false, message: 'Credenciais inválidas' });
    const { usuario, senha } = req.body;
    try {
        const cambista = await Cambista.findOne({ usuario, ativo: true });
        if (cambista && await bcrypt.compare(senha, cambista.senha)) {
            req.session.isCambista = true;
            req.session.cambistaId = cambista._id;
            req.session.cambistaUsuario = usuario;
            res.json({ success: true });
        } else {
            res.status(401).json({ success: false, message: 'Credenciais inválidas' });
        }
    } catch(e) {
        res.status(500).json({ success: false, message: 'Erro interno' });
    }
});

app.get('/cambista/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/cambista/login.html');
});

app.get('/cambista/painel.html', checkCambista, (req, res) => res.sendFile(path.join(__dirname, 'public', 'cambista', 'painel.html')));

app.get('/cambista/meu-status', checkCambista, async (req, res) => {
    const c = await Cambista.findById(req.session.cambistaId);
    const o = ofertaRodada(rodadaVenda());
    res.json({ success: true, usuario: c.usuario, saldo: c.saldo_creditos, precoCartela: precoRodada(), oferta: { reservada: o.reservada, linha: o.linha, cheia: o.cheia, preco: precoRodada() } });
});

app.post('/cambista/gerar-cartelas', checkCambista, async (req, res) => {
    try {
        const { quantidade, nome, telefone } = req.body || {};
        const resultado = await comProtecaoRegular(() => realizarVendaCambista({
            mongoose, Cambista, Venda, TransacaoCredito,
            quantidade, nome, telefone, precoCartela: precoRodada(),
            cambistaId: req.session.cambistaId,
            usuario: req.session.cambistaUsuario,
            obterRodada: () => {
                if (sorteioEspecialEmAndamento) return null;
                const id = rodadaVenda();
                if (!mesmaCotacao(req.body.oferta, ofertaRodada(id))) throw Object.assign(new Error('Os prêmios mudaram. Confira a oferta antes de vender.'), { status: 400 });
                return id;
            },
            gerarDadosCartela: gerarCartelaRegular
        }));
        // Não adiciona o socket do cambista como jogador: a rodada carrega a venda do banco.
        res.json({ success: true, ...resultado });
    } catch (e) {
        const status = [400, 403, 503].includes(e.status) ? e.status : 500;
        if (status === 500) console.error('Erro na venda do cambista:', e.message);
        res.status(status).json({
            success: false,
            message: status === 500
                ? 'Não foi possível concluir a venda. Atualize o saldo e o histórico antes de tentar novamente.'
                : e.message
        });
    }
});

app.get('/cambista/minhas-comissoes', checkCambista, async (req, res) => {
    const comissoes = await Comissao.find({ cambista_id: req.session.cambistaId })
        .populate('venda_id', 'nome_jogador')
        .sort({ timestamp: -1 });
        
    const formatadas = comissoes.map(c => ({
        ...c.toObject(),
        data_formatada: formatarDataBR(c.timestamp),
        nome_jogador: c.venda_id ? c.venda_id.nome_jogador : '?'
    }));
    
    const pendentes = await Comissao.aggregate([
        { $match: { cambista_id: new mongoose.Types.ObjectId(req.session.cambistaId), status_pagamento: 'pendente' } },
        { $group: { _id: null, total: { $sum: '$valor_comissao' } } }
    ]);
    
    res.json({ success: true, comissoes: formatadas, totalPendente: pendentes[0] ? pendentes[0].total : 0 });
});


// --- LÓGICA DO JOGO (SOCKET.IO) ---

const { participantesVirtuais } = require('./lib/demonstracao');

const TEMPO_ENTRE_NUMEROS = 5000;
const MAX_VENCEDORES_HISTORICO = 10;
const MIN_CARTELAS_POR_BOT = 1, MAX_CARTELAS_POR_BOT = 5;
const LIMITE_FALTANTES_QUASELA = 5, MAX_JOGADORES_QUASELA = 5;

let estadoJogo = "ESPERANDO";
let tempoRestante = 20;
let intervaloSorteio = null;
let numerosDisponiveis = [];
let numerosSorteados = [];
let jogadores = {};
let sorteioComPremioLinhaAutomatico = null;
let premioLinhaForcado = null;
let sorteioEmProcessamento = false;
let pausaLinhaAte = 0;
let anuncioLinhaAtual = null;


function gerarIdUnico() { return Math.random().toString(36).substring(2, 6); }

// --- RNG SEGURO (Substituindo Math.random) ---
function gerarNumerosAleatorios(qtd, min, max) { 
    const nums = new Set(); 
    // Garante que não trava se o intervalo for menor que a qtd pedida
    if (max - min + 1 < qtd) return []; 
    
    while(nums.size < qtd) {
        // randomInt gera um inteiro criptograficamente seguro: [min, max)
        nums.add(randomInt(min, max + 1)); 
    }
    return Array.from(nums); 
}


function gerarDadosCartela(sId) {
    const c = [];
    const cols = [
        gerarNumerosAleatorios(5, 1, 15), gerarNumerosAleatorios(5, 16, 30),
        gerarNumerosAleatorios(4, 31, 45), gerarNumerosAleatorios(5, 46, 60),
        gerarNumerosAleatorios(5, 61, 75)
    ];
    for(let i=0; i<5; i++) {
        const linha = [];
        for(let j=0; j<5; j++) {
            if(j===2 && i===2) linha.push("FREE");
            else if(j===2) linha.push(cols[j][i>2?i-1:i]);
            else linha.push(cols[j][i]);
        }
        c.push(linha);
    }
    return { c_id: gerarIdUnico(), s_id: sId, data: c };
}
function checarVencedorLinha(cartelaData, sorteados) { 
    const c = cartelaData.data; const s = new Set(sorteados); s.add("FREE");
    for(let i=0; i<5; i++) if(c[i].every(n => s.has(n))) return true; 
    for(let i=0; i<5; i++) if(c.every(l => s.has(l[i]))) return true;
    if(c.every((l,i) => s.has(l[i]))) return true;
    if(c.every((l,i) => s.has(l[4-i]))) return true;
    return false; 
}
function checarVencedorCartelaCheia(cartelaData, sorteadosSet) {
    const c = cartelaData.data; const s = new Set(sorteadosSet); s.add("FREE");
    for(let i=0; i<5; i++) for(let j=0; j<5; j++) if(!s.has(c[i][j])) return false;
    return true;
}function contarFaltantesParaCheia(cartelaData, sSet) {
    let f = 0; const c = cartelaData.data;
    for(let i=0; i<5; i++) for(let j=0; j<5; j++) if(c[i][j]!=="FREE" && !sSet.has(c[i][j])) f++;
    return f;
}

function getContagemJogadores() {
    const arr = Object.values(jogadores);
    return { total: arr.length, reais: arr.filter(j => !j.isBot).length,
        demonstracao: arr.length > 0 && arr.every(j => j.demonstracao) };
}

async function getUltimosVencedores() {
    const recentes = await Vencedor.find().sort({ timestamp: -1 }).limit(MAX_VENCEDORES_HISTORICO);
    if (!recentes.length) return [];
    // Não corta um empate com muitas cartelas no limite do histórico.
    const ultimaRodada = String(recentes[0].sorteio_id);
    const atuais = await Vencedor.find({ sorteio_id: ultimaRodada }).sort({ timestamp: -1 });
    const v = atuais.concat(recentes.filter(x => String(x.sorteio_id) !== ultimaRodada));
    return v.map(x => ({ sorteioId: x.sorteio_id, premio: x.premio, nome: x.nome,
        valor: x.valor_premio, quantidadeVencedores: x.quantidade_vencedores, cartelaId: x.cartela_id }));
}


async function getAdminStatusData() {
    const idSorteioAtual = sorteioEspecialEmAndamento ? SORTEIO_ESPECIAL_DATAHORA : numeroDoSorteio;

    const statusData = {
        estado: estadoJogo,
        sorteioAtual: idSorteioAtual,
        tempoRestante: (estadoJogo === 'ESPERANDO') ? tempoRestante : null,
        jogadoresReais: getContagemJogadores().reais,
        vendasProximoSorteio: { qtd_cartelas: 0, valor_total: 0 },
        receitaDoDia: 0,
        metaLinha: { ...await gestorMeta.status(PROXIMO_ALVO_LINHA_GLOBAL), comprasAguardando: await Venda.countDocuments({ sorteio_id: -1, tipo_sorteio: 'regular' }) },
        proximoSorteioId: 0
    };

    try {
        let proximoSorteioId = 0;
        let matchCriteria = {};

        if (sorteioEspecialEmAndamento) {
            proximoSorteioId = idSorteioAtual;
            matchCriteria = { tipo_sorteio: 'especial_agendado', sorteio_id_especial: idSorteioAtual };
        } else {
            proximoSorteioId = (estadoJogo === 'ESPERANDO') ? numeroDoSorteio : numeroDoSorteio + 1;
            matchCriteria = { tipo_sorteio: 'regular', sorteio_id: proximoSorteioId };
        }
        statusData.proximoSorteioId = proximoSorteioId;

        const vendasRes = await Venda.aggregate([
            { $match: matchCriteria },
            { $group: { _id: null, qtd: { $sum: "$quantidade_cartelas" }, total: { $sum: "$valor_total" } } }
        ]);

        if (vendasRes.length > 0) {
            statusData.vendasProximoSorteio = { 
                qtd_cartelas: vendasRes[0].qtd, 
                valor_total: vendasRes[0].total 
            };
        }

        const { inicio, fimExclusivo } = intervaloDiaPortoVelho();

        const receitaRes = await Venda.aggregate([
            { $match: { timestamp: { $gte: inicio, $lt: fimExclusivo } } },
            { $group: { _id: null, total: { $sum: "$valor_total" } } }
        ]);

        if (receitaRes.length > 0) {
            statusData.receitaDoDia = receitaRes[0].total;
        }

    } catch (error) {        console.error("Erro ao calcular status do admin:", error);
    }

    return statusData;
}

// Loop Principal
let preparandoRodada = false;
setInterval(async () => {
    if (!jogoInicializado || preparandoRodada) return;
    preparandoRodada = true;
    try {
    await verificarSorteioEspecial();
    if (estadoJogo === "ESPERANDO" && !sorteioEspecialEmAndamento) {
        tempoRestante--;
        if (tempoRestante % 5 === 0) salvarEstadoJogo(); // Salva periodicamente na espera
        
        if (tempoRestante <= 0) {
            try {
                await comProtecaoRegular(async () => {
                const vendas = await Venda.find({ tipo_sorteio: 'regular', sorteio_id: numeroDoSorteio });
                if (!vendas.length && (!MIN_BOTS_ATUAL || !MAX_BOTS_ATUAL)) {
                    tempoRestante = DURACAO_ESPERA_ATUAL;
                    return;
                }
                await gestorMeta.devolverSemVendas(numeroDoSorteio);
                if (ofertaRodada(numeroDoSorteio).reservada) {
                    registrarOferta(numeroDoSorteio, await OfertaLinha.findById(String(numeroDoSorteio)).lean());
                }
                await prepararOferta(numeroDoSorteio + 1);
                estadoJogo = 'JOGANDO_LINHA';
                await emitirOfertas();
                io.emit('iniciarJogo');
                await iniciarNovaRodada(vendas);
                });
            } catch (e) { console.error('Falha ao preparar rodada:', e.message); }
        } else {
            io.emit('cronometroUpdate', { tempo: tempoRestante, sorteioId: numeroDoSorteio, estado: estadoJogo });
        }
    } else {
        const idAtual = sorteioEspecialEmAndamento ? SORTEIO_ESPECIAL_DATAHORA : numeroDoSorteio;
        io.emit('estadoJogoUpdate', { sorteioId: idAtual, sorteioNome: especialEmCurso?.nome, estado: estadoJogo });
    }
    } catch (e) { console.error('Falha no ciclo da rodada:', e.message); }
    finally { preparandoRodada = false; }
}, 1000);

async function verificarSorteioEspecial() {
    if (sorteioEspecialEmAndamento || estadoJogo !== 'ESPERANDO') return;
    await comProtecaoRegular(() => comProtecaoEspecial(async () => {
        if (sorteioEspecialEmAndamento || estadoJogo !== 'ESPERANDO') return;
        const lista = await Especial.find({ status: 'agendado', suspenso: { $ne: true } }).sort({ datahora: 1 }).lean();
        for (const especial of lista.filter(e => instanteEspecial(e) <= Date.now())) {
            await iniciarSorteioEspecial(especial);
            if (sorteioEspecialEmAndamento) break;
        }
    }));
}

async function iniciarSorteioEspecial(especial) {
    const vendas = await Venda.find({ tipo_sorteio: 'especial_agendado', sorteio_id_especial: especial._id, especial_atrasado: { $ne: true } });
    if (!vendas.length && (!MIN_BOTS_ATUAL || !MAX_BOTS_ATUAL)) return;
    await prepararOferta(numeroDoSorteio + 1);
    const novosJogadores = {};
    for (const v of vendas) novosJogadores[`especial_${v._id}`] = {
        vendaId: String(v._id), nome: v.nome_jogador, telefone: v.telefone,
        isManual: true, cartelas: JSON.parse(v.cartelas_json)
    };
    for (const participante of participantesVirtuais(novosJogadores, MIN_BOTS_ATUAL, MAX_BOTS_ATUAL)) {
        const cartelas = Array.from({ length: 3 }, () => gerarDadosCartela(especial._id));
        novosJogadores[`bot_${gerarIdUnico()}`] = { ...participante, isBot: true, cartelas };
    }
    const anterior = { jogadores, estadoJogo, numerosDisponiveis, numerosSorteados,
        pausaLinhaAte, anuncioLinhaAtual, SORTEIO_ESPECIAL_DATAHORA };
    const reservado = await Especial.findOneAndUpdate({ _id: especial._id, status: 'agendado' },
        { $set: { status: 'em_andamento', vendas_ativas: false } }, { new: true });
    if (!reservado) return;
    especialEmCurso = especial;
    SORTEIO_ESPECIAL_DATAHORA = especial._id;
    pausaLinhaAte = 0;
    anuncioLinhaAtual = null;
    sorteioEspecialEmAndamento = true;
    sorteioComPremioLinhaAutomatico = null;
    premioLinhaForcado = null;
    estadoJogo = 'JOGANDO_CHEIA';
    jogadores = novosJogadores;
    numerosDisponiveis = Array.from({ length: 75 }, (_, i) => i + 1);
    numerosSorteados = [];
    try { await salvarEstadoJogo({ obrigatorio: true }); }
    catch (e) {
        ({ jogadores, estadoJogo, numerosDisponiveis, numerosSorteados, pausaLinhaAte,
            anuncioLinhaAtual, SORTEIO_ESPECIAL_DATAHORA } = anterior);
        sorteioEspecialEmAndamento = false; especialEmCurso = null;
        await Especial.updateOne({ _id: especial._id, status: 'em_andamento' }, { $set: { status: 'agendado' } });
        throw e;
    }
    await atualizarListaEspeciais().catch(e => console.error('Falha ao atualizar lista de especiais:', e.message));
    await emitirOfertas().catch(e => console.error('Falha ao divulgar especial:', e.message));
    io.emit('iniciarJogo');
    io.emit('estadoJogoUpdate', { sorteioId: especial._id, sorteioNome: especial.nome, estado: estadoJogo });
    io.emit('contagemJogadores', getContagemJogadores());
    io.emit('atualizarQuaseLa', []);
    if (intervaloSorteio) clearInterval(intervaloSorteio);
    intervaloSorteio = setInterval(sortearNumero, TEMPO_ENTRE_NUMEROS);
}

// --- FUNÇÃO CORRIGIDA: LÊ DO BANCO PARA INCLUIR CAMBISTAS/ONLINE ---
async function iniciarNovaRodada(vendasDoSorteio) {
    if (sorteioEspecialEmAndamento) return;

    sorteioComPremioLinhaAutomatico = null;
    premioLinhaForcado = null;
    pausaLinhaAte = 0;
    anuncioLinhaAtual = null;
    
    numerosDisponiveis = Array.from({length:75}, (_,i)=>i+1);
    numerosSorteados = [];
    if(intervaloSorteio) clearInterval(intervaloSorteio);
    
    // 1. Limpa jogadores antigos, mas tenta manter conexões socket ativas se estiverem no sorteio certo
    const jogadoresConectados = {};
    for(const id in jogadores) {
        if(!jogadores[id].isBot && !jogadores[id].isManual) {
             if(jogadores[id].cartelas && jogadores[id].cartelas[0] && jogadores[id].cartelas[0].s_id == numeroDoSorteio) {
                 jogadoresConectados[id] = jogadores[id];
             }
        }
    }
    jogadores = jogadoresConectados;

    console.log(`Iniciando Rodada #${numeroDoSorteio}. Carregando cartelas do banco...`);

    // 2. RECUPERAÇÃO DO BANCO DE DADOS
        vendasDoSorteio.forEach(venda => {
            const vendaId = String(venda._id);
            const jaConectado = Object.values(jogadores).some(j => !j.isBot && j.vendaId === vendaId);

            if (!jaConectado) {
                const cartelas = JSON.parse(venda.cartelas_json);
                const playerKey = `db_${venda._id}`;
                
                jogadores[playerKey] = {
                    vendaId,
                    nome: venda.nome_jogador,
                    telefone: venda.telefone,
                    isManual: true, // Gerenciado pelo servidor (inclui cambistas)
                    cartelas: cartelas
                };
            }
        });
        console.log(`${vendasDoSorteio.length} vendas carregadas do banco para o jogo.`);
    for (const participante of participantesVirtuais(jogadores, MIN_BOTS_ATUAL, MAX_BOTS_ATUAL)) {
        const bC = [];
        const qtdCartelasBot = gerarNumerosAleatorios(1, MIN_CARTELAS_POR_BOT, MAX_CARTELAS_POR_BOT)[0] || MIN_CARTELAS_POR_BOT;
        for(let k=0; k<qtdCartelasBot; k++) bC.push(gerarDadosCartela(numeroDoSorteio));

        jogadores[`bot_${gerarIdUnico()}`] = { ...participante, isBot: true, cartelas: bC };
    }

    // SALVA O ESTADO
    await salvarEstadoJogo();

    io.emit('estadoJogoUpdate', { sorteioId: numeroDoSorteio, estado: estadoJogo });
    io.emit('contagemJogadores', getContagemJogadores());
    io.emit('atualizarQuaseLa', []);
    
    setTimeout(() => { intervaloSorteio = setInterval(sortearNumero, TEMPO_ENTRE_NUMEROS); }, 5000);
}

async function sortearNumero() {
    if (sorteioEmProcessamento || Date.now() < pausaLinhaAte) return;
    sorteioEmProcessamento = true;

    try {
    if (estadoJogo !== "JOGANDO_LINHA" && estadoJogo !== "JOGANDO_CHEIA") {
        if (intervaloSorteio) {
            clearInterval(intervaloSorteio);
            intervaloSorteio = null;
        }
        return;
    }

    if(numerosDisponiveis.length === 0) {
        if (intervaloSorteio) {
            clearInterval(intervaloSorteio);
            intervaloSorteio = null;
        }
        terminarRodada(null);
        return;
    }

    const idSorteio = sorteioEspecialEmAndamento ? SORTEIO_ESPECIAL_DATAHORA : numeroDoSorteio;
    const indiceSorteado = randomInt(0, numerosDisponiveis.length);
    const num = numerosDisponiveis.splice(indiceSorteado, 1)[0];

    numerosSorteados.push(num);
    io.emit('novoNumeroSorteado', num);
    
    // --- PERSISTÊNCIA CRÍTICA: SALVA A CADA PEDRA ---
    await salvarEstadoJogo();
    
    const sSet = new Set(numerosSorteados);

    
    if (estadoJogo === 'JOGANDO_LINHA') {
        const premioDaRodada = ofertaRodada(idSorteio).linha;
        const elegiveis = !ofertaRodada(idSorteio).reservada ? jogadores : Object.fromEntries(Object.entries(jogadores).filter(([,j]) => !j.isBot));
        const vencedores = premioDaRodada > 0 ? coletarVencedores(elegiveis, idSorteio,
            cartela => checarVencedorLinha(cartela, numerosSorteados)) : [];
        if (vencedores.length) {
            pausaLinhaAte = Date.now() + 15000;
            await premiarCartelasEmpatadas(idSorteio, 'Linha', vencedores, premioDaRodada);
            estadoJogo = 'JOGANDO_CHEIA';
            await salvarEstadoJogo();
            io.emit('estadoJogoUpdate', { sorteioId: idSorteio, estado: estadoJogo });
            return;
        }
    }

    if (estadoJogo === 'JOGANDO_CHEIA') {
        const vencedores = coletarVencedores(jogadores, idSorteio,
            cartela => checarVencedorCartelaCheia(cartela, sSet));
        if (vencedores.length) {
            let premioTotal = sorteioEspecialEmAndamento ? 0 : ofertaRodada(idSorteio).cheia;
            if (sorteioEspecialEmAndamento) {
                if (!especialEmCurso) throw new Error('Oferta do especial em andamento indisponível.');
                premioTotal = especialEmCurso.valor;
            }
            const premiados = await premiarCartelasEmpatadas(idSorteio, 'Cartela Cheia', vencedores, premioTotal);
            clearInterval(intervaloSorteio);
            intervaloSorteio = null;
            estadoJogo = 'ANUNCIANDO_VENCEDOR';
            const linhas = jogadores[vencedores[0].sid]?.demonstracao
                ? Object.values(jogadores).flatMap(j => j.linhasDemo || [])
                : await Vencedor.find({ sorteio_id: idSorteio, premio: 'Linha' }).lean();
            const vencedoresLinha = linhas.map(v => ({
                nome: v.nome, cartelaId: v.cartela_id,
                valor: v.valor_premio ?? (sorteioEspecialEmAndamento ? 0 : ofertaRodada(idSorteio).linha)
            }));
            const duracaoTelaFinalMs = 25000;
            resultadoFinalAtual = {
                sorteioId: idSorteio,
                vencedores: premiados,
                vencedoresLinha,
                premioTotal,
                // Campos anteriores mantidos para páginas que ainda estejam em cache.
                vencedor: {
                    nome: premiados.map(v => v.nome).join(', '), premio: 'Cartela Cheia',
                    valor: premioTotal, cartelaId: premiados.map(v => v.cartelaId).join(', ')
                },
                vencedorLinha: vencedoresLinha.length ? {
                    nome: vencedoresLinha.map(v => v.nome).join(', '),
                    cartelaId: vencedoresLinha.map(v => v.cartelaId).join(', '),
                    valor: vencedoresLinha.reduce((total, v) => total + v.valor, 0)
                } : null,
                participantes: getContagemJogadores().total,
                numerosSorteados: [...numerosSorteados],
                encerradoEm: new Date().toISOString(),
                exibirAte: Date.now() + duracaoTelaFinalMs,
                duracaoSegundos: 25
            };
            await salvarEstadoJogo();
            io.emit('estadoJogoUpdate', { sorteioId: idSorteio, estado: estadoJogo });
            io.emit('resultadoFinalRodada', resultadoFinalAtual);
            setTimeout(() => {
                terminarRodada({}, null, { notificarVencedor: false });
            }, duracaoTelaFinalMs);
            return;
        }
    }

    const perto = [];
    for(const sid in jogadores) {
        if(!jogadores[sid].cartelas) continue;
        for(const c of jogadores[sid].cartelas) {
            if(c.s_id != idSorteio) continue;
            const f = contarFaltantesParaCheia(c, sSet);
            if(f > 0 && f <= LIMITE_FALTANTES_QUASELA) perto.push({ nome: jogadores[sid].nome, faltam: f });
        }
    }
    io.emit('atualizarQuaseLa', perto.sort((a,b)=>a.faltam-b.faltam).slice(0, MAX_JOGADORES_QUASELA));
    } finally {
        sorteioEmProcessamento = false;
    }
}

async function premiarCartelasEmpatadas(sorteioId, premio, vencedores, premioTotal) {
    const partes = dividirPremio(vencedores, premioTotal);
    if (!partes.length) return [];
    // Upsert por rodada, prêmio e cartela evita duplicar registros numa repetição.
    const demonstracao = partes.every(v => v.isBot && jogadores[v.sid]?.demonstracao);
    if (demonstracao && premio === 'Linha') {
        for (const v of partes) {
            const participante = jogadores[v.sid];
            (participante.linhasDemo ||= []).push({ nome: v.nome, cartela_id: v.cartela.c_id, valor_premio: v.valor });
        }
    }
    if (!demonstracao) await Vencedor.bulkWrite(partes.map(v => ({
        updateOne: {
            filter: { _id: crypto.createHash('sha256')
                .update(JSON.stringify([String(sorteioId), premio, v.chave])).digest('hex').slice(0, 24) },
            update: { $setOnInsert: {
                sorteio_id: String(sorteioId), premio, nome: v.nome, telefone: v.telefone,
                cartela_id: v.cartela.c_id, valor_premio: v.valor,
                premio_total: v.premioTotal, quantidade_vencedores: partes.length,
                numero_decisivo: numerosSorteados[numerosSorteados.length - 1],
                status_pagamento: v.isBot ? 'Virtual' : 'Pendente', timestamp: new Date()
            } },
            upsert: true
        }
    })));
    const resumo = partes.map(v => ({
        nome: v.nome, cartelaId: v.cartela.c_id, valor: v.valor,
        quantidadeVencedores: partes.length
    }));
    const anuncio = { sorteioId, premio, vencedores: resumo,
        nome: [...new Set(resumo.map(v => v.nome))].join(', '),
        numerosSorteados: [...numerosSorteados], pausaAte: premio === 'Linha' ? pausaLinhaAte : null };
    if (premio === 'Linha') anuncioLinhaAtual = anuncio;
    io.emit('anuncioPremio', anuncio);
    const porSocket = new Map();
    for (const v of partes) {
        if (v.isBot || v.isManual || !io.sockets.sockets.has(v.sid)) continue;
        if (!porSocket.has(v.sid)) porSocket.set(v.sid, []);
        porSocket.get(v.sid).push(v);
    }
    const evento = premio === 'Linha' ? 'voceGanhouLinha' : 'voceGanhouCartelaCheia';
    for (const [sid, minhas] of porSocket) {
        const primeira = minhas[0];
        io.to(sid).emit(evento, {
            nome: primeira.nome,
            cartelaGanhadora: primeira.cartela, indiceCartela: primeira.indiceCartela,
            premioValor: (minhas.reduce((total, v) => total + v.valorCentavos, 0) / 100).toFixed(2),
            quantidadeVencedores: partes.length,
            cartelasPremiadas: minhas.map(v => ({
                cartelaGanhadora: v.cartela, indiceCartela: v.indiceCartela, valor: v.valor
            }))
        });
    }
    io.except([...porSocket.keys()]).emit(premio === 'Linha' ? 'alguemGanhouLinha' : 'alguemGanhouCartelaCheia', {
        nome: [...new Set(partes.map(v => v.nome))].join(', '),
        quantidadeVencedores: partes.length, vencedores: resumo, premioTotal: Number(premioTotal)
    });
    if (demonstracao) {
        io.emit('resultadoDemonstracao', { premio, vencedores: resumo });
        return resumo;
    }
    const historico = await getUltimosVencedores();
    io.emit('atualizarVencedores', historico, { sorteioId, premio, vencedores: resumo });
    return resumo;
}

async function terminarRodada(vencedor, socketId, opcoes = {}) {
    return comProtecaoRegular(() => concluirRodada(vencedor, socketId, opcoes));
}
async function concluirRodada(vencedor, socketId, { notificarVencedor = true } = {}) {
    if (intervaloSorteio) {
        clearInterval(intervaloSorteio);
        intervaloSorteio = null;
    }

    if (vencedor && notificarVencedor) {
        if(socketId && io.sockets.sockets.get(socketId)) {
            io.to(socketId).emit('voceGanhouCartelaCheia', vencedor);
            io.sockets.sockets.get(socketId).broadcast.emit('alguemGanhouCartelaCheia', { nome: vencedor.nome });
        } else {
            io.emit('alguemGanhouCartelaCheia', { nome: vencedor.nome });
        }
    } else if (!vencedor) {
        io.emit('jogoTerminouSemVencedor');
    }

    if(sorteioEspecialEmAndamento) {
        await Especial.updateOne({ _id: especialEmCurso._id }, { $set: { status: 'concluido', vendas_ativas: false, concluido_em: new Date() } });
        sorteioEspecialEmAndamento = false;
        especialEmCurso = null;
        SORTEIO_ESPECIAL_DATAHORA = '';
        await atualizarListaEspeciais();
    } else {
        numeroDoSorteio++;
        await Config.findOneAndUpdate({ chave: 'numero_sorteio_atual' }, { valor: String(numeroDoSorteio) }, { upsert: true });
    }
    
    jogadores = {};
    io.emit('contagemJogadores', getContagemJogadores());
    resultadoFinalAtual = null;
    pausaLinhaAte = 0;
    anuncioLinhaAtual = null;
    tempoRestante = DURACAO_ESPERA_ATUAL;
    estadoJogo = "ESPERANDO";
    await emitirOfertas();
    await salvarEstadoJogo(); // Salva que voltou para espera

    io.emit('estadoJogoUpdate', { sorteioId: numeroDoSorteio, estado: estadoJogo });
    io.emit('atualizarQuaseLa', []);
}

// Recarrega a sessão no banco em cada consulta para respeitar expiração e revogação.
async function socketTemSessaoAdmin(socket) {
    const request = socket.request;
    if (typeof request?.session?.reload !== 'function') return false;
    try {
        await new Promise((resolve, reject) => {
            request.session.reload(error => error ? reject(error) : resolve());
        });
        const sessao = request.session;
        const expiraEm = new Date(sessao?.cookie?.expires).getTime();
        return sessao?.isAdmin === true && Number.isFinite(expiraEm) && expiraEm > Date.now();
    } catch (e) {
        return false;
    }
}

// IO Connection
io.on('connection', async (socket) => {
    const idAtual = sorteioEspecialEmAndamento ? SORTEIO_ESPECIAL_DATAHORA : numeroDoSorteio;
    const cont = getContagemJogadores();
    const ultimos = await getUltimosVencedores();
    const configs = await Config.find({});
    const configMap = {}; configs.forEach(c => configMap[c.chave] = c.valor);

    socket.emit('estadoInicial', {
        sorteioId: idAtual,
        sorteioNome: especialEmCurso?.nome,
        estado: estadoJogo,
        tempoRestante: (estadoJogo==='ESPERANDO' && !sorteioEspecialEmAndamento) ? tempoRestante : 0,
        jogadoresOnline: cont.total,
        demonstracao: cont.demonstracao,
        jogadoresReais: cont.reais,
        ultimosVencedores: ultimos,
        anuncioLinha: anuncioLinhaAtual,
        numerosSorteados: numerosSorteados, // Manda o histórico para quem reconecta
        resultadoFinal: resultadoFinalAtual && Number(resultadoFinalAtual.exibirAte) > Date.now()
            ? resultadoFinalAtual
            : null,
        configuracoes: configsPublicas(configMap)
    });

    socket.on('criarPagamento', async (dados, cb) => {
        const { nome, telefone, quantidade, refCode } = dados;
        let cambistaIdParaSalvar = null;

        if (refCode) {
            const cambista = await Cambista.findOne({ usuario: refCode, ativo: true });
            if (cambista) cambistaIdParaSalvar = cambista._id;
        }

        try {
            const acessoHash = hashAcesso(dados.acessoToken);
            if (!acessoHash) return cb({success:false, message:'Atualize a página para proteger o acesso à sua compra.'});
            if(!process.env.BASE_URL) return cb({success:false, message:'URL base não configurada'});
            const ofertaCompra = { ...ofertaRodada(rodadaVenda()), rodada: rodadaVenda() };
            if (!mesmaCotacao(dados.oferta, ofertaCompra)) return cb({ success: false,
                message: 'Os prêmios da rodada mudaram. Confira os valores e tente novamente.' });
            const precoSalvo = congelarPrecoPix(quantidade, ofertaCompra.preco ?? PRECO_CARTELA);
            const total = precoSalvo.valor_total_centavos / 100;
            
            const { payment, contaId } = await clienteMP();
            const body = {
                transaction_amount: total,
                description: `Compra ${quantidade} cartelas`,
                payment_method_id: 'pix',
                notification_url: `${process.env.BASE_URL}/webhook-mercadopago`,
                payer: { email: `jogador_${telefone}@bingo.com`, first_name: nome }
            };
            const response = await payment.create({ body });
            const pid = response.id.toString();
            
            dados.tipo_compra = 'regular';
            
            await PagamentoPendente.updateOne(
                { payment_id: pid },
                { mp_conta_id: contaId, socket_id: socket.id, dados_compra_json: JSON.stringify({ nome, telefone, quantidade, refCode, tipo_compra: dados.tipo_compra, oferta: ofertaCompra }), acesso_hash: acessoHash, cambista_id: cambistaIdParaSalvar, ...precoSalvo },
                { upsert: true }
            );
            
            cb({ success: true, qrCodeBase64: response.point_of_interaction.transaction_data.qr_code_base64, qrCodeCopiaCola: response.point_of_interaction.transaction_data.qr_code, paymentId: pid });
        } catch(e) { console.error(e); cb({success:false}); }
    });

    socket.on('criarPagamentoEspecial', async (dados, cb) => {
        const { nome, telefone, quantidade, refCode } = dados;
        let cambistaIdParaSalvar = null;

        if (refCode) {
            const cambista = await Cambista.findOne({ usuario: refCode, ativo: true });
            if (cambista) cambistaIdParaSalvar = cambista._id;
        }

        try {
            await comProtecaoEspecial(async () => {
            const acessoHash = hashAcesso(dados.acessoToken);
            if (!acessoHash) return cb({success:false, message:'Atualize a página para proteger o acesso à sua compra.'});
            if(!process.env.BASE_URL) return cb({success:false, message:'URL base não configurada'});
            const especialId = validarIdentificadorEspecial(dados.especialId);
            const especial = await Especial.findById(especialId).lean();
            if (!podeVenderEspecial(especial)) return cb({ success: false, message: 'As vendas deste especial estão fechadas. Atualize a página.' });
            if (Number(dados.ofertaEspecial?.valor) !== especial.valor || Number(dados.ofertaEspecial?.preco) !== especial.preco || dados.ofertaEspecial?.datahora !== especial.datahora) return cb({ success: false, message: 'O especial mudou. Confira os valores e tente novamente.' });
            const especialOriginal = especial._id;
            const precoSalvo = congelarPrecoPix(quantidade, especial.preco);
            const total = precoSalvo.valor_total_centavos / 100;
            
            const { payment, contaId } = await clienteMP();
            const body = {
                transaction_amount: total,
                description: `${especial.nome} - ${quantidade} cartelas`,
                metadata: { tipo_compra: 'especial', sorteio_id_especial: especialOriginal },
                payment_method_id: 'pix',
                notification_url: `${process.env.BASE_URL}/webhook-mercadopago`,
                payer: { email: `jogador_${telefone}@bingo.com`, first_name: nome }
            };
            const response = await payment.create({ body });
            const pid = response.id.toString();
            
            dados.tipo_compra = 'especial';
            
            await PagamentoPendente.updateOne(
                { payment_id: pid },
                { mp_conta_id: contaId, socket_id: socket.id, dados_compra_json: JSON.stringify({ nome, telefone, quantidade, refCode, tipo_compra: dados.tipo_compra }), acesso_hash: acessoHash, cambista_id: cambistaIdParaSalvar,
                    sorteio_id_especial: especialOriginal, ...precoSalvo },
                { upsert: true }
            );
            
            cb({ success: true, qrCodeBase64: response.point_of_interaction.transaction_data.qr_code_base64, qrCodeCopiaCola: response.point_of_interaction.transaction_data.qr_code, paymentId: pid });
            });
        } catch(e) { console.error(e); cb({success:false}); }
    });
    
    socket.on('checarMeuPagamento', async (data) => {
        if (!hashAcesso(data?.acessoToken)) return;
        const v = await Venda.findOne({ payment_id: data.paymentId });
        if(podeAcessarVenda(v, data.acessoToken)) socket.emit('pagamentoAprovado', { vendaId: v.id, nome: v.nome_jogador, telefone: v.telefone, aguardandoRodada: v.sorteio_id === -1 || v.especial_atrasado === true, especialAtrasado: v.especial_atrasado === true });
    });

    socket.on('buscarCartelasPorTelefone', async (data, cb) => {
        try {
        const privado = filtroAcesso(data?.acessoToken);
        const telefone = telefoneAcesso(data?.telefone);
        const token_hash = hashAcesso(data.acessoToken);
        // Cartelas manuais podem ser acompanhadas apenas com o telefone cadastrado.
        // O vínculo por aparelho continua sendo exigido nas rotas da sala.
        await Venda.updateMany({ telefone: filtroTelefone(telefone), tipo_venda: 'Manual',
            tipo_sorteio: 'regular', acessos_hashes: { $ne: token_hash } },
            { $addToSet: { acessos_hashes: token_hash } });
        const vendas = await Venda.find({ 
            telefone: filtroTelefone(telefone),
            $and: [privado],
            $or: [
                { tipo_venda: 'Manual', tipo_sorteio: 'regular' },
                { tipo_sorteio: 'especial_agendado' },
                { tipo_sorteio: 'regular', sorteio_id: { $gte: numeroDoSorteio - 5 } },
                { tipo_sorteio: 'regular', sorteio_id: -1 }
            ]
        }).sort({ timestamp: -1 }).limit(20);
        
        const formatadas = vendas.map(v => ({
            id: v.id,
            emAndamento: v.tipo_sorteio === 'regular' && v.sorteio_id === numeroDoSorteio &&
                !sorteioEspecialEmAndamento && estadoJogo.startsWith('JOGANDO'),
            sorteio_id: v.sorteio_id,
            sorteio_id_especial: v.sorteio_id_especial,
            especialNome: listaEspeciais.find(e => e._id === v.sorteio_id_especial)?.nome,
            quantidade_cartelas: v.quantidade_cartelas,
            data_formatada: formatarDataBR(v.timestamp),
            nome_jogador: v.nome_jogador,
            tipo_sorteio: v.tipo_sorteio,
            aguardandoRodada: v.sorteio_id === -1 || v.especial_atrasado === true, especialAtrasado: v.especial_atrasado === true
        }));
        
        const proximo = (estadoJogo==="ESPERANDO" && !sorteioEspecialEmAndamento) ? numeroDoSorteio : numeroDoSorteio+1;
        cb({ success: true, vendas: formatadas, proximoSorteioId: proximo });
        } catch (error) { cb({ success: false, message: 'Não foi possível consultar suas compras. Recupere o acesso neste aparelho.' }); }
    });
    
    // Apenas o titular com acesso à venda pode registrar a emissão do comprovante.
    socket.on('registrarComprovantePremio', async (data, cb) => {
        if (typeof cb !== 'function') return;
        try {
            const telefone = telefoneAcesso(data?.telefone);
            const privado = filtroAcesso(data?.acessoToken);
            if (!mongoose.isValidObjectId(data?.premioId)) throw new Error('Prêmio inválido');
            const vendas = await Venda.find({ telefone: filtroTelefone(telefone), ...privado }).select('cartelas_json');
            const ids = vendas.flatMap(v => lerCartelasDaVenda(v).map(c => String(c.c_id)));
            const premio = await Vencedor.findOneAndUpdate({
                _id: data.premioId, telefone: filtroTelefone(telefone), cartela_id: { $in: ids },
                comprovante_emitido_em: null
            }, { $set: { comprovante_emitido_em: new Date() } }, { new: true });
            if (premio) return cb({ success: true });
            const existente = await Vencedor.findOne({ _id: data.premioId, telefone: filtroTelefone(telefone), cartela_id: { $in: ids } });
            cb({ success: Boolean(existente?.comprovante_emitido_em) });
        } catch (error) { cb({ success: false }); }
    });

    socket.on('checarMeusPremios', async (data, cb) => {
        try {
        const telefone = telefoneAcesso(data?.telefone), privado = filtroAcesso(data?.acessoToken);
        const vendas = await Venda.find({ telefone: filtroTelefone(telefone), ...privado }).select('cartelas_json');
        const ids = vendas.flatMap(v => lerCartelasDaVenda(v).map(c => String(c.c_id)));
        const p = await Vencedor.find({ telefone: filtroTelefone(telefone), cartela_id: { $in: ids } }).sort({ timestamp: -1 });
        const formatados = p.map(x => ({...x.toObject(), data_formatada: formatarDataBR(x.timestamp)}));
        if(formatados.length > 0) cb({ success: true, premios: formatados });
        else cb({ success: false });
        } catch (error) { cb({ success: false, message: 'Não foi possível consultar seus prêmios. Recupere o acesso neste aparelho.' }); }
    });
    
    socket.on('buscarMinhasCartelas', async (data = {}) => {
        try {
            if (!hashAcesso(data?.acessoToken)) { socket.emit('cartelasNaoEncontradas'); return; }
            const v = await Venda.findById(data.vendaId);
            if (!podeAcessarVenda(v, data.acessoToken)) {
                socket.emit('cartelasNaoEncontradas');
                return;
            }


            if (v.especial_atrasado) { socket.emit('cartelasNaoEncontradas'); return; }
            const especialCompra = v.tipo_sorteio === 'especial_agendado' ? await Especial.findById(v.sorteio_id_especial).lean() : null;
            const cartelas = lerCartelasDaVenda(v);
            if (cartelas.length === 0) {
                socket.emit('cartelasNaoEncontradas');
                return;
            }

            socket.data.vendaId = String(v._id);
            socket.data.acessoToken = data.acessoToken;

            socket.emit('cartelasEncontradas', {
                cartelas,
                especial: especialCompra ? { nome: especialCompra.nome, datahora: especialCompra.datahora, valor: especialCompra.valor, status: especialCompra.status } : null,
                nome: v.nome_jogador || '',
                telefone: v.telefone || '',
                vendaId: String(v._id)
            });
        } catch (e) {
            console.error('Erro ao buscarMinhasCartelas:', e.message);
            socket.emit('cartelasNaoEncontradas');
        }
    });

    // A participação usa exclusivamente a venda persistida, nunca cartelas do navegador.
    socket.on('registerPlayer', async (p = {}) => {
        try {
            const vendaId = p?.vendaId || socket.data.vendaId;
            if (typeof vendaId !== 'string' || !mongoose.isValidObjectId(vendaId)) {
                socket.emit('cartelasNaoEncontradas');
                return;
            }

            const venda = await Venda.findById(vendaId);
            if (!podeAcessarVenda(venda, p?.acessoToken || socket.data.acessoToken)) {
                socket.emit('cartelasNaoEncontradas');
                return;
            }

            // Verifica a rodada após a consulta, pois ela pode mudar durante o acesso ao banco.
            const valido = sorteioEspecialEmAndamento ? SORTEIO_ESPECIAL_DATAHORA : numeroDoSorteio;
            const tipoCorreto = sorteioEspecialEmAndamento
                ? venda.tipo_sorteio === 'especial_agendado' && venda.sorteio_id_especial === valido
                : venda.tipo_sorteio === 'regular' && venda.sorteio_id === valido;
            const cartelas = lerCartelasDaVenda(venda);
            if (venda.especial_atrasado || !tipoCorreto || cartelas.length === 0 || cartelas.some(c => !c || String(c.s_id) !== String(valido))) {
                socket.emit('cartelaAntiga');
                return;
            }
            if (!socket.connected) return;
            for (const j of Object.values(jogadores)) {
                if (j.isBot && j.demonstracao) {
                    j.nome += '';
                    j.demonstracao = false;
                }
            }

            // Mantém a compra anterior quando a mesma conexão abre outra venda.
            const anterior = jogadores[socket.id];
            if (anterior && !anterior.isBot && anterior.vendaId && anterior.vendaId !== vendaId) {
                jogadores[`db_${anterior.vendaId}`] = { ...anterior, isManual: true };
            }
            // A mesma venda participa uma única vez, mesmo ao reconectar ou abrir outra aba.
            for (const [id, jogador] of Object.entries(jogadores)) {
                if (!jogador.isBot && jogador.vendaId === vendaId) delete jogadores[id];
            }
            jogadores[socket.id] = {
                vendaId,
                nome: venda.nome_jogador,
                telefone: venda.telefone,
                cartelas
            };
            io.emit('contagemJogadores', getContagemJogadores());
        } catch (e) {
            console.error('Erro ao registrar cartelas da venda:', e.message);
            socket.emit('cartelasNaoEncontradas');
        }
    });
    
    socket.on('getAdminStatus', async () => {
        try {
            if (!await socketTemSessaoAdmin(socket)) {
                socket.emit('adminStatusUpdate', { error: 'Acesso restrito. Entre com uma conta de administrador.' });
                return;
            }
            const statusData = await getAdminStatusData();
            // Também impede resposta após expiração/revogação durante a consulta.
            if (!await socketTemSessaoAdmin(socket) || !socket.connected) return;
            socket.emit('adminStatusUpdate', statusData);
        } catch (e) {
            console.error("Erro ao processar getAdminStatus:", e);
            socket.emit('adminStatusUpdate', { error: 'Não foi possível consultar o status administrativo.' });
        }
    });
    
    socket.on('disconnect', () => {
        const jogador = jogadores[socket.id];
        if (jogador) {
            // A compra continua participando após fechar a página.
            if (!jogador.isBot && jogador.vendaId) {
                jogadores[`db_${jogador.vendaId}`] = { ...jogador, isManual: true };
            }
            delete jogadores[socket.id];
            io.emit('contagemJogadores', getContagemJogadores());
        }
    });
});

// Recupera primeiro as vendas; nenhum número é sorteado durante esta etapa.
async function recuperarPartidaSalva(salvo) {
    if (!salvo || !salvo.estado) return;
    const estadosValidos = ['ESPERANDO', 'JOGANDO_LINHA', 'JOGANDO_CHEIA', 'ANUNCIANDO_VENCEDOR'];
    if (!estadosValidos.includes(salvo.estado)) throw new Error('Estado salvo desconhecido.');

    const especial = Boolean(salvo.sorteio_especial_em_andamento);
    const especialId = salvo.sorteio_especial_id || SORTEIO_ESPECIAL_DATAHORA;
    if (especial && !especialId) throw new Error('Identificador do sorteio especial ausente.');
    const sorteioId = especial ? especialId : salvo.numero_sorteio;
    const filtro = especial
        ? { tipo_sorteio: 'especial_agendado', sorteio_id_especial: especialId, especial_atrasado: { $ne: true } }
        : { tipo_sorteio: 'regular', sorteio_id: salvo.numero_sorteio };
    const vendas = await Venda.find(filtro);
    const recuperados = {};
    for (const venda of vendas) {
        const cartelas = lerCartelasDaVenda(venda);
        if (!cartelas.length || cartelas.some(c => !c || String(c.s_id) !== String(sorteioId))) {
            throw new Error(`Cartelas inválidas na recuperação da venda ${venda._id}.`);
        }
        recuperados[`db_${venda._id}`] = {
            vendaId: String(venda._id), nome: venda.nome_jogador,
            telefone: venda.telefone, isManual: true, cartelas
        };
    }
    // Restaura os mesmos bots e cartelas, sem gerar novos participantes.
    for (const [id, bot] of Object.entries(salvo.estado === 'ESPERANDO' ? {} : (salvo.bots || {}))) {
        if (bot && bot.isBot && id.startsWith('bot_')) {
            bot.demonstracao = vendas.length === 0;
            if (!bot.demonstracao && !bot.nome?.endsWith(' (virtual)')) {
                bot.nome = (bot.nome || 'Participante ' + id.slice(4)) + ' ';
            }
            recuperados[id] = bot;
        }
    }

    jogadores = recuperados;
    estadoJogo = salvo.estado;
    numeroDoSorteio = salvo.numero_sorteio;
    numerosSorteados = salvo.numeros_sorteados || [];
    numerosDisponiveis = salvo.numeros_disponiveis ||
        Array.from({ length: 75 }, (_, i) => i + 1).filter(n => !numerosSorteados.includes(n));
    tempoRestante = salvo.tempo_restante ?? DURACAO_ESPERA_ATUAL;
    sorteioEspecialEmAndamento = especial;
    if (especial) {
        especialEmCurso = salvo.especial_snapshot || await Especial.findById(especialId).lean();
        if (!especialEmCurso) throw new Error('Oferta do especial salvo não encontrada.');
        SORTEIO_ESPECIAL_DATAHORA = especialId;
        await Especial.updateOne({ _id: especialId }, { $set: { status: 'em_andamento', vendas_ativas: false } });
        await atualizarListaEspeciais();
    }
    premioLinhaForcado = null; // Nunca retoma direcionamento de números de versões antigas.
    sorteioComPremioLinhaAutomatico = salvo.sorteio_premio_linha_automatico ?? null;
    pausaLinhaAte = Number(salvo.pausa_linha_ate) || 0;
    anuncioLinhaAtual = salvo.anuncio_linha || null;
    resultadoFinalAtual = salvo.resultado_final || null;

    if (intervaloSorteio) clearInterval(intervaloSorteio);
    intervaloSorteio = null;
    if (estadoJogo === 'JOGANDO_LINHA' || estadoJogo === 'JOGANDO_CHEIA') {
        intervaloSorteio = setInterval(sortearNumero, TEMPO_ENTRE_NUMEROS);
    } else if (estadoJogo === 'ANUNCIANDO_VENCEDOR') {
        const restante = Math.max(0, (Number(resultadoFinalAtual?.exibirAte) || 0) - Date.now());
        setTimeout(() => {
            // A premiação já foi registrada antes do reinício; não a registra novamente.
            terminarRodada(resultadoFinalAtual?.vencedor || {}, null, { notificarVencedor: false });
        }, restante);
    }
    console.log(`Partida recuperada: ${vendas.length} vendas, ${numerosSorteados.length} números preservados.`);
}

async function inicializarMetaLinha(salvo) {
    const atual = salvo?.numero_sorteio || numeroDoSorteio;
    await gestorMeta.inicializar([atual], PREMIO_LINHA, PREMIO_CHEIA);
    // Congela o preço antigo das ofertas anteriores antes de permitir novas combinações.
    await OfertaLinha.updateMany({ preco: { $exists: false } }, { $set: { preco:Number(PRECO_CARTELA) } });
    for (const id of [atual, atual + 1]) {
        const oferta = await OfertaLinha.findById(String(id)).lean();
        if (oferta) registrarOferta(id, oferta);
    }
    if (!ofertasLinha.has(String(atual))) await prepararOferta(atual);
    if (salvo && salvo.estado !== 'ESPERANDO' && !ofertasLinha.has(String(atual + 1))) await prepararOferta(atual + 1);
    if (!salvo || salvo.estado === 'ESPERANDO') await encaminharComprasAguardando(atual, ofertaRodada(atual));
    if (ofertasLinha.has(String(atual + 1))) await encaminharComprasAguardando(atual + 1, ofertaRodada(atual + 1));
}

// Inicialização
(async () => {
    await inicializarDados();
    await carregarConfiguracoes();
    const salvo = await GameState.findOne({ chave: 'estado_atual' });
    await migrarEspecialLegado(salvo);
    // Uma reserva interrompida antes do checkpoint ainda não iniciou o sorteio.
    const especialSalvo = salvo?.sorteio_especial_em_andamento ? salvo.sorteio_especial_id : null;
    await Especial.updateMany({ status: 'em_andamento', ...(especialSalvo ? { _id: { $ne: especialSalvo } } : {}) },
        { $set: { status: 'agendado', vendas_ativas: false } });
    await atualizarListaEspeciais();
    await inicializarMetaLinha(salvo);
    await recuperarPartidaSalva(salvo);
    jogoInicializado = true;
    await expirarAnuncios().catch(e => console.error('Falha ao expirar anúncios:', e.message));
    // Um único agendamento por processo, independente de quantas vezes o painel salvar.
    setInterval(() => expirarAnuncios().catch(e => console.error('Falha ao expirar anúncios:', e.message)), 60000);
    server.listen(PORTA, '0.0.0.0', () => console.log(`Servidor Mongo rodando em 0.0.0.0:${PORTA}`));
})().catch(e => {
    console.error('Falha ao recuperar partida; sorteio não iniciado:', e.message);
    process.exit(1);
});



