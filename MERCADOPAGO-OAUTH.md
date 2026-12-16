# Conectar a conta Mercado Pago de cada instalação

Cada locatário tem sua instalação e seu próprio banco MongoDB. No painel administrativo,
a seção **Conta de recebimento · Mercado Pago** permite conectar, reconectar e desconectar
a conta. O locatário autoriza diretamente no Mercado Pago, sem fornecer token ou senha ao operador.
O futuro Master é uma etapa separada; esta mudança não cria provisionamento nem cobrança de mensalidades.

Decisão para a próxima etapa: criar o Master em outro repositório GitHub e outro serviço Render,
usando o Master do ClubeOn como referência. A gestão de publicidade será exclusiva do Master,
sem acesso pelo administrador locatário. Essa migração será feita junto da criação do Master;
o fluxo atual de anúncios fica preservado nesta entrega. A conta que receberá os anúncios após
a migração e a comunicação entre Master e instalações precisam ser definidas nessa etapa.

## Configuração inicial pelo responsável técnico

Configure em cada instalação no Render:

- `BASE_URL`: URL HTTPS pública dessa instalação, sem barra final.
- `MERCADOPAGO_CLIENT_ID`: ID da aplicação da plataforma.
- `MERCADOPAGO_CLIENT_SECRET`: segredo dessa aplicação.
- `MERCADOPAGO_TOKEN_ENCRYPTION_KEY`: segredo aleatório forte de pelo menos 32 caracteres,
  exclusivo da instalação; mantenha cópia protegida junto do backup do banco.
- `MERCADOPAGO_REDIRECT_URI` (opcional): por padrão, usa
  `BASE_URL` + `/api/oauth/mercadopago/callback`. Se informado, deve corresponder exatamente a essa URL.
- `MERCADOPAGO_WEBHOOK_SECRET`: assinatura das notificações da aplicação, já usada pelo servidor.

Na aplicação do Mercado Pago, cadastre a URL exata de callback de cada instalação,
habilite OAuth Authorization Code com PKCE e configure notificações de pagamento em
`BASE_URL` + `/webhook-mercadopago`. Depois o locatário conecta sua conta no painel.
A configuração técnica inicial por instalação continua necessária; trocas de locatário/conta
ocorrem pelo painel, sem substituir tokens no Render.

Use a mesma aplicação que já assina os webhooks desta instalação. Se optar por outra aplicação,
é preciso planejar também a migração do segredo de webhook: substituir a assinatura enquanto
há pagamentos pendentes da aplicação anterior pode impedir a confirmação automática deles.

Referências oficiais:
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/additional-content/security/oauth/creation
- https://www.mercadopago.com.br/developers/en/reference/authentication/oauth/_oauth_token/post

## Segurança e pagamentos em andamento

- State aleatório, vinculado à sessão administrativa, descartado atomicamente e válido por dez minutos.
- PKCE S256 e tokens criptografados com AES-256-GCM em coleções próprias, fora de `Config`.
- As operações de conexão/desconexão exigem sessão administrativa e token CSRF.
- Renovação automática com bloqueio no MongoDB para evitar reutilizar simultaneamente refresh tokens.
- Cada Pix novo registra `mp_conta_id`. A consulta e o webhook usam essa conta,
  mesmo após troca/desconexão, e conferem o recebedor retornado pelo Mercado Pago.
- Desconectar interrompe novas cobranças. As autorizações históricas ficam protegidas no banco
  para confirmar os Pix pendentes. Para revogar o acesso também no Mercado Pago, aguarde resolver
  os pagamentos pendentes e remova a autorização nos aplicativos conectados da conta.
- Na primeira atualização, instalações sem estado OAuth continuam usando
  `MERCADOPAGO_ACCESS_TOKEN`. Após conectar ou desconectar, não há retorno automático a essa credencial.
- Pix anteriores à atualização continuam usando o token legado. Não remova esse token enquanto
  houver pagamentos legados aguardando confirmação.
- Não copie banco, chave de criptografia nem token legado de um locatário para outro.

## Validação

Execute `node --test`. Os testes usam respostas simuladas e não movimentam dinheiro.
A validação externa precisa concluir a autorização com uma conta Mercado Pago e conferir
uma cobrança de teste, a assinatura do webhook e sua confirmação. Passar os testes locais
não comprova homologação nem habilitação da atividade pelo provedor.
