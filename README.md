# Alerta Enchentes Itajubá

Sistema comunitário de monitoramento e alertas de risco de enchentes em Itajubá/MG. Projeto desenvolvido para a disciplina de **Gerência de Software** / **Engenharia de Software** — protótipo universitário (Projeto "Bota pra Fazer").

> ⚠️ **Aviso importante**: Este é um protótipo acadêmico. **Não substitui** os comunicados oficiais da Defesa Civil. Em situação de emergência, ligue **199**.

---

## 📋 Funcionalidades

- **Painel de situação em tempo real** — Faixa superior colorida (verde/amarelo/vermelho) indicando o pior status entre os pontos monitorados
- **Leituras nos pontos de risco** — O painel consulta a cada minuto e exibe medições com menos de duas horas. O potencial de alagamento pela chuva em uma hora aparece em verde abaixo de 20 mm, em amarelo de 20 a menos de 30 mm e em vermelho a partir de 30 mm. Na falta de medição, o painel identifica a estimativa horária municipal do Open-Meteo quando disponível.
- **Avisos oficiais (área administrativa)** — Publicação de alertas por nível (verde/amarelo/vermelho) com atualização automática do status do ponto
- **Relatos da comunidade** — Moradores enviam relatos com bairro, tipo (rua alagada, rio subindo, bueiro entupido, etc.), descrição e foto opcional
- **Meteorologia automatizada** — Integração com **Open-Meteo** (chuva atual, previsão 6h, probabilidade) com cache de 10 min
- **Modo offline** — Relatos ficam salvos no `localStorage` se o servidor estiver indisponível
- **Dark mode automático** — Baseado na preferência do sistema
- **Compartilhamento** — Botão "Copiar mensagem" e "Enviar no WhatsApp" para divulgar a situação
- **Contatos de emergência** — Defesa Civil (199), Bombeiros (193), PM (190) com links diretos para ligação

---

## 🛠️ Stack Tecnológica

| Camada | Tecnologia |
|--------|------------|
| **Frontend** | Next.js 14 (App Router), React 18, TypeScript |
| **Estilos** | CSS customizado (CSS Variables) + TailwindCSS 3 |
| **Backend/API** | Next.js Route Handlers (API Routes) |
| **Persistência** | PostgreSQL (Neon) com Prisma |
| **Meteorologia** | Open-Meteo API (gratuita, sem chave) |
| **Fontes** | Archivo (display), Source Sans 3 (corpo), IBM Plex Mono (monoespaçada) |

---

## 🚀 Como rodar localmente

### Com Docker Compose

Com o Docker em execução, rode na raiz do projeto:

```bash
docker compose up --build
```

Abra [http://localhost:3000](http://localhost:3000). O Compose inicia um PostgreSQL local, cria as tabelas e cadastra os seis pontos de monitoramento. A coleta usa as fontes públicas. O banco fica em um volume que persiste após `docker compose down`. O PostgreSQL fica acessível apenas na rede interna do Compose.

Para usar outra porta ou habilitar os endpoints administrativos, defina `APP_PORT`, `ADMIN_TOKEN` e `CRON_SECRET` conforme necessário no ambiente ou em um arquivo `.env`. A conexão do Compose é configurada automaticamente.

### Sem Docker

### Pré-requisitos
- Node.js 18+ (testado com 20.x)
- npm 9+

### Instalação

```bash
# Clone o repositório
git clone https://github.com/samuel7kye/Alerta-Enchente-Itajub-/ "Site Alerta Enchente"
cd "Site Alerta Enchente"

# Instale dependências
npm install

# Crie .env na raiz e configure DATABASE_URL conforme a seção abaixo

# Rode em desenvolvimento
npm run dev
```

Acesse: **http://localhost:3000**

### Build de produção

```bash
npm run build
npm start
```

---

## ⚙️ Variáveis de ambiente

Crie um arquivo `.env` na raiz:

```env
# Conexão PostgreSQL usada pelo Prisma
DATABASE_URL=postgresql://usuario:senha@host/banco?sslmode=require

# Token para acesso à área administrativa (painel de alertas)
# Gere uma string aleatória segura: openssl rand -hex 32
ADMIN_TOKEN=seu-token-seguro-aqui
```

> **Nota**: Sem `ADMIN_TOKEN`, a área administrativa fica desabilitada (segurança).

---

## 📁 Estrutura do projeto

```
site-alerta-enchente/
├── prisma/
│   ├── schema.prisma      # Modelos PostgreSQL
│   └── init-local.cjs     # Cadastra os pontos de monitoramento
├── src/
│   ├── app/
│   │   ├── api/            # API Routes (backend)
│   │   │   ├── health/     # Health check
│   │   │   ├── status/     # Pontos, alertas, relatos
│   │   │   ├── weather/    # Dados meteorológicos (Open-Meteo)
│   │   │   ├── relatos/    # POST relatos da comunidade
│   │   │   ├── alertas/    # POST alertas (admin)
│   │   │   ├── admin/
│   │   │   │   └── session/ # Autenticação admin
│   │   │   └── pontos/[id]/ # PATCH status do ponto (admin)
│   │   ├── globals.css     # Estilos do painel
│   │   ├── layout.tsx      # Layout raiz + fontes Google Fonts
│   │   └── page.tsx        # Dashboard principal (Client Component)
│   ├── lib/
│   │   ├── prisma.ts       # Cliente PostgreSQL
│   │   └── weather.ts      # Cache + fetch Open-Meteo
│   └── types/
│       └── index.ts        # Tipos TypeScript (Ponto, Alerta, Relato, Weather)
├── package.json
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── next.config.js
├── vercel.json             # Config deploy Vercel
└── .gitignore
```

---

## 🔌 API Endpoints

| Método | Rota | Descrição | Auth |
|--------|------|-----------|------|
| `GET` | `/api/health` | Health check | — |
| `GET` | `/api/status` | Lista pontos, alertas, relatos e últimas leituras por ID do ponto (`leiturasPorPonto`) | — |
| `GET` | `/api/weather` | Dados meteorológicos (cache 10min) | — |
| `POST` | `/api/relatos` | Enviar relato da comunidade | — |
| `POST` | `/api/alertas` | Publicar alerta oficial | Bearer `ADMIN_TOKEN` |
| `POST` | `/api/admin/session` | Validar token admin | Body `{token}` |
| `PATCH` | `/api/pontos/:id` | Atualizar status do ponto | Bearer `ADMIN_TOKEN` |

### Coleta das estações

- O Cemaden publica a chuva horária de São Vicente e Estiva. O painel marca como referência as estações usadas para pontos de outros bairros, a até 5 km.
- A estação ANA Itajubá (61271000) é a referência de nível para os pontos do Rio Sapucaí. O nível aparece nesses cards quando a coleta é recente.
- Com o painel aberto, `/api/status` consulta as fontes com cache de cinco minutos e grava cada amostra nova no PostgreSQL. O cron diário complementa a coleta sem visitas em Production e registra se as fontes retornaram dados recentes. Para testar com o servidor local ligado, use `node scripts/sync-cron.js` com `CRON_SECRET` configurado.

### Exemplo: Enviar relato (fetch)

```js
await fetch('/api/relatos', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    bairro: 'Varginha',
    tipo: 'Rua alagada',
    descricao: 'Água na altura do meio-fio na rua principal',
    foto: 'data:image/jpeg;base64,...' // opcional
  })
});
```

### Exemplo: Publicar alerta (admin)

```js
await fetch('/api/alertas', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${ADMIN_TOKEN}`
  },
  body: JSON.stringify({
    nivel: 'amarelo',        // 'verde' | 'amarelo' | 'vermelho'
    bairro: 'Medicina',
    descricao: 'Chuva forte na cabeceira. Elevação do nível prevista.'
  })
});
```

---

## 🎨 Design System (CSS Variables)

O projeto usa **CSS Variables** no `:root` para tematização completa (light/dark):

```css
:root {
  --bg: #edf2f5;           /* fundo geral */
  --surface: #f8fbfc;      /* cards, modais */
  --ink: #0c2837;          /* texto principal */
  --ink-2: #47606f;        /* texto secundário */
  --line: #c9d7df;         /* bordas */
  --river: #0a6285;        /* cor primária (botões, links) */
  --river-ink: #fff;       /* texto sobre primária */
  --ok: #1f8a57;           /* verde (normal) */
  --warn: #d99100;         /* amarelo (atenção) */
  --red: #c8261f;          /* vermelho (perigo) */
  /* ... variantes de fundo/texto para cada nível */
  --f-display: "Archivo", ...;
  --f-body: "Source Sans 3", ...;
  --f-mono: "IBM Plex Mono", ...;
}
```

Níveis são aplicados via atributo `data-s="normal|atencao|vermelho"` nos containers, que ativam as variáveis `--c`, `--ct`, `--cb` etc. automaticamente.

---

## 🧪 Testando a área administrativa

1. Defina `ADMIN_TOKEN` no `.env.local` (ex: `ADMIN_TOKEN=minha-senha-secreta`)
2. Reinicie o servidor: `npm run dev`
3. Clique em **"Acesso da equipe"** (rodapé da seção "Avisos recentes")
4. Insira o token e clique em **Entrar**
5. O painel "Publicar aviso" aparecerá — você pode:
   - Selecionar nível (amarelo/vermelho/verde)
   - Escolher bairro
   - Escrever mensagem
   - Publicar → atualiza automaticamente o status do ponto e a faixa superior

---

## 📚 Referências e créditos

- **Open-Meteo** — API meteorológica gratuita: https://open-meteo.com/
- **Google Fonts** — Archivo, Source Sans 3, IBM Plex Mono
- **Projeto "Bota pra Fazer"** — Iniciativa acadêmica Itajubá/MG
- **Defesa Civil de Itajubá** — Referência para contatos e procedimentos oficiais

---

## 👥 Autores

- [Repositório no GitHub](https://github.com/samuel7kye/Alerta-Enchente-Itajub-/)

---

## 📄 Licença

Uso educacional / acadêmico. Protótipo não destinado a produção real sem validação dos órgãos competentes.
