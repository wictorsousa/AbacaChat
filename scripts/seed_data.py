"""Dataset temático para popular o AbacaChat via API do gateway."""

from __future__ import annotations

SPECIAL_USER_HANDLE = "WheU'llRealiseThat?"

SPECIAL_NOTES: list[str] = [
    "Porque esse sentimento não vai embora? Porque?!!!",
    "Doí tanto quando você não está por perto! Imagino como será quando a vida fizer vc se afastar de vez.",
]

USERS: list[dict] = [
    {
        "nickname": "ILoveUSoMuch",
        "handle": SPECIAL_USER_HANDLE,
        "email": "iloveusomuch@abacachat.dev",
        "description": "Why my heart is jumping just to mind that u'll see this by some way?",
        "gender": "PREFER_NOT_TO_SAY",
        "pronouns": "THEY_THEM",
        "interests": ["musica", "arte-design", "filmes-series"],
    },
    {
        "nickname": "Ana Beatriz",
        "handle": "ana.dev",
        "email": "ana@abacachat.dev",
        "description": "Engenheira de sistemas distribuídos, viciada em café coado e grafos.",
        "gender": "FEMALE",
        "pronouns": "SHE_HER",
        "interests": ["sistemas-distribuidos", "programacao", "tecnologia"],
    },
    {
        "nickname": "Lucas Ferreira",
        "handle": "lucas_k8s",
        "email": "lucas@abacachat.dev",
        "description": "Infraestrutura, containers, observabilidade e automação sem drama.",
        "gender": "MALE",
        "pronouns": "HE_HIM",
        "interests": ["tecnologia", "sistemas-distribuidos", "ciencia"],
    },
    {
        "nickname": "Mariana Costa",
        "handle": "mari.pixel",
        "email": "mari@abacachat.dev",
        "description": "Ilustradora e designer de interfaces monocromáticas e pixel art.",
        "gender": "FEMALE",
        "pronouns": "SHE_HER",
        "interests": ["arte-design", "games", "musica"],
    },
    {
        "nickname": "Rafael Souza",
        "handle": "rafa.synth",
        "email": "rafa@abacachat.dev",
        "description": "Trilhas sonoras, synthwave tarde da noite e debates infinitos sobre cinema.",
        "gender": "MALE",
        "pronouns": "HE_HIM",
        "interests": ["musica", "filmes-series", "arte-design"],
    },
    {
        "nickname": "Clara Mendes",
        "handle": "clara.astro",
        "email": "clara@abacachat.dev",
        "description": "Física computacional, astrobiologia e ficção científica hard.",
        "gender": "FEMALE",
        "pronouns": "SHE_HER",
        "interests": ["ciencia", "filmes-series", "programacao"],
    },
    {
        "nickname": "Pedro Henrique",
        "handle": "pedro.indie",
        "email": "pedro@abacachat.dev",
        "description": "Dev de jogos indie, game jams de 48h e áudio procedural.",
        "gender": "MALE",
        "pronouns": "HE_HIM",
        "interests": ["games", "programacao", "musica"],
    },
    {
        "nickname": "Julia Nogueira",
        "handle": "ju.ux",
        "email": "julia@abacachat.dev",
        "description": "Pesquisa de UX, tipografia brutalista e comunidades online saudáveis.",
        "gender": "FEMALE",
        "pronouns": "SHE_HER",
        "interests": ["arte-design", "tecnologia", "ciencia"],
    },
    {
        "nickname": "Caio Ribeiro",
        "handle": "caio.retro",
        "email": "caio@abacachat.dev",
        "description": "Colecionador de consoles antigos, trilhas lo-fi e animes dos anos 90.",
        "gender": "NON_BINARY",
        "pronouns": "THEY_THEM",
        "interests": ["games", "filmes-series", "musica"],
    },
]

# Relações de seguir: (follower_handle, [following_handles...])
FOLLOW_GRAPH: dict[str, list[str]] = {
    SPECIAL_USER_HANDLE: ["mari.pixel", "rafa.synth", "clara.astro", "ju.ux"],
    "ana.dev": ["lucas_k8s", "clara.astro", "pedro.indie", "ju.ux", SPECIAL_USER_HANDLE],
    "lucas_k8s": ["ana.dev", "clara.astro", "rafa.synth", SPECIAL_USER_HANDLE],
    "mari.pixel": ["ju.ux", "rafa.synth", "pedro.indie", "caio.retro", SPECIAL_USER_HANDLE],
    "rafa.synth": ["mari.pixel", "caio.retro", "clara.astro", SPECIAL_USER_HANDLE],
    "clara.astro": ["ana.dev", "lucas_k8s", "rafa.synth", SPECIAL_USER_HANDLE],
    "pedro.indie": ["mari.pixel", "ana.dev", "caio.retro", SPECIAL_USER_HANDLE],
    "ju.ux": ["mari.pixel", "ana.dev", "clara.astro", SPECIAL_USER_HANDLE],
    "caio.retro": ["pedro.indie", "rafa.synth", "mari.pixel", SPECIAL_USER_HANDLE],
}

# Notas além das duas notas obrigatórias do usuário especial
EXTRA_NOTES: list[tuple[str, str, list[tuple[str, str]]]] = [
    (
        "ana.dev",
        "Deploy de sexta passou liso e os eventos SSE estão chegando em menos de 30ms.",
        [("lucas_k8s", "👍"), ("clara.astro", "❤️"), ("pedro.indie", "😮")],
    ),
    (
        "mari.pixel",
        "Testando uma paleta 100% preto e branco hoje — menos cor, mais contraste e foco no texto.",
        [("ju.ux", "❤️"), ("rafa.synth", "👍"), (SPECIAL_USER_HANDLE, "❤️")],
    ),
    (
        "rafa.synth",
        "Ouvindo trilha sonora de Blade Runner na chuva enquanto escrevo os reviews da semana.",
        [("caio.retro", "❤️"), ("clara.astro", "😮"), ("mari.pixel", "👍")],
    ),
    (
        "clara.astro",
        "Nota rápida: se você ainda não leu sobre detecção atmosférica em exoplanetas, vale o mergulho.",
        [("ana.dev", "😮"), ("lucas_k8s", "👍"), ("ju.ux", "❤️")],
    ),
]

SPECIAL_NOTE_REACTIONS: list[list[tuple[str, str]]] = [
    [
        (SPECIAL_USER_HANDLE, "😢"),
        ("ana.dev", "❤️"),
        ("lucas_k8s", "😢"),
        ("mari.pixel", "❤️"),
        ("rafa.synth", "😢"),
        ("clara.astro", "❤️"),
        ("pedro.indie", "😮"),
        ("ju.ux", "❤️"),
        ("caio.retro", "😢"),
    ],
    [
        (SPECIAL_USER_HANDLE, "😢"),
        ("ana.dev", "😢"),
        ("lucas_k8s", "❤️"),
        ("mari.pixel", "😢"),
        ("rafa.synth", "❤️"),
        ("clara.astro", "😢"),
        ("pedro.indie", "❤️"),
        ("ju.ux", "😢"),
        ("caio.retro", "👍"),
    ],
]

COMMUNITIES: list[dict] = [
    {
        "nickname": "Arquitetura & Caos",
        "handle": "arq-caos",
        "description": "Espaço para discutir microsserviços, filas, consistência eventual e histórias reais de produção.",
        "owner": "ana.dev",
        "topics": ["sistemas-distribuidos", "programacao", "tecnologia"],
        "members": ["ana.dev", "lucas_k8s", "clara.astro", "pedro.indie", "ju.ux"],
    },
    {
        "nickname": "Clube do Frame",
        "handle": "clube-frame",
        "description": "Cinema, séries, fotografia, trilhas sonoras e análises sem pressa.",
        "owner": "rafa.synth",
        "topics": ["filmes-series", "arte-design", "musica"],
        "members": ["rafa.synth", "mari.pixel", "clara.astro", "caio.retro", SPECIAL_USER_HANDLE],
    },
    {
        "nickname": "Taverna Pixelada",
        "handle": "taverna-pixel",
        "description": "Desenvolvimento indie, retro gaming, pixel art, shaders e trilhas chiptune.",
        "owner": "pedro.indie",
        "topics": ["games", "programacao", "arte-design"],
        "members": ["pedro.indie", "mari.pixel", "caio.retro", "ana.dev", "rafa.synth"],
    },
    {
        "nickname": "Lab & Café",
        "handle": "lab-cafe",
        "description": "Curiosidades científicas, computação, experimentos e leituras da semana.",
        "owner": "clara.astro",
        "topics": ["ciencia", "tecnologia"],
        "members": ["clara.astro", "ana.dev", "lucas_k8s", "ju.ux"],
    },
    {
        "nickname": "Madrugada em Notas",
        "handle": "madrugada-notas",
        "description": "Diário aberto de músicas, desabafos, rascunhos visuais e pensamentos de madrugada.",
        "owner": "mari.pixel",
        "topics": ["musica", "arte-design"],
        "members": ["mari.pixel", SPECIAL_USER_HANDLE, "rafa.synth", "ju.ux", "caio.retro"],
    },
]

POSTS: list[dict] = [
    {
        "community": "arq-caos",
        "author": "ana.dev",
        "title": "SSE vs WebSocket no gateway: o que funcionou melhor aqui",
        "content": (
            "Para notificações e invalidação de cache em tempo real, Server-Sent Events com reconexão automática "
            "resolveram 90% do caso de uso sem complicar balanceamento nem handshake."
        ),
        "poll": {
            "question": "Qual abordagem você prefere para atualização em tempo real?",
            "options": [
                "SSE no Gateway (simples e via HTTP)",
                "WebSocket bidirecional dedicado",
                "Polling curto com ETag",
            ],
            "expires_days": 14,
            "votes": [
                ("ana.dev", 0),
                ("lucas_k8s", 0),
                ("pedro.indie", 1),
                ("clara.astro", 0),
            ],
        },
        "reactions": [("lucas_k8s", "👍"), ("clara.astro", "❤️"), ("pedro.indie", "😮")],
        "messages": [
            {
                "key": "m1",
                "author": "lucas_k8s",
                "content": "Concordo totalmente. No Kubernetes, SSE com heartbeat a cada 25s passa liso pelos proxies.",
                "reactions": [("ana.dev", "👍"), ("clara.astro", "❤️")],
            },
            {
                "key": "m2",
                "author": "pedro.indie",
                "content": "Para feed e notificações é ótimo mesmo; eu só iria de WebSocket se precisasse de baixa latência bidirecional tipo jogo.",
                "reply_to": "m1",
                "reactions": [("lucas_k8s", "👍")],
            },
            {
                "key": "m3",
                "author": "ana.dev",
                "content": "Exato! Quando a escrita já passa por REST autenticado, o canal SSE vira só o barramento de eventos.",
                "reply_to": "m2",
                "reactions": [("pedro.indie", "❤️"), ("ju.ux", "👍")],
            },
            {
                "key": "m4",
                "author": "ju.ux",
                "content": "Do ponto de vista de UX também ajudou muito: notas e reações aparecem sem o usuário precisar dar F5.",
                "reply_to": "m3",
                "reactions": [("ana.dev", "❤️")],
            },
        ],
    },
    {
        "community": "arq-caos",
        "author": "lucas_k8s",
        "title": "Lições aprendidas ajustando rate limiting no gateway",
        "content": (
            "Colocar limite baixo demais por IP trava até carregamento inicial de perfis e avatares quando o feed "
            "abre várias chamadas em paralelo. Vale medir rajada inicial antes de fechar a janela."
        ),
        "reactions": [("ana.dev", "😂"), ("ju.ux", "👍")],
        "messages": [
            {
                "key": "m1",
                "author": "ana.dev",
                "content": "Aconteceu exatamente isso quando cada card disparava lookup separado antes do cache compartilhado.",
                "reactions": [("lucas_k8s", "😂")],
            },
            {
                "key": "m2",
                "author": "clara.astro",
                "content": "Agrupar buscas por lote ou usar cache em memória no Wall reduz bastante os picos de requisição.",
                "reply_to": "m1",
                "reactions": [("ana.dev", "👍"), ("lucas_k8s", "❤️")],
            },
        ],
    },
    {
        "community": "arq-caos",
        "author": "ana.dev",
        "title": "[Aviso fixado] Boas práticas antes de abrir thread técnica",
        "content": (
            "Post de referência rápida (comentários fechados): inclua versão do serviço, passos para reproduzir "
            "e trecho relevante dos logs antes de pedir diagnóstico."
        ),
        "comment_enabled": False,
        "reactions": [("lucas_k8s", "👍"), ("pedro.indie", "👍")],
        "messages": [],
    },
    {
        "community": "clube-frame",
        "author": "rafa.synth",
        "title": "Qual filme de ficção científica envelheceu melhor visualmente?",
        "content": (
            "Miniaturas práticas, iluminação forte e fotografia em película continuam imbatíveis mesmo décadas depois."
        ),
        "poll": {
            "question": "Qual desses tem a direção de arte mais atemporal?",
            "options": [
                "Blade Runner (1982)",
                "2001: Uma Odisseia no Espaço (1968)",
                "Alien: O Oitavo Passageiro (1979)",
                "A Chegada (2016)",
            ],
            "expires_days": 10,
            "votes": [
                ("rafa.synth", 0),
                ("clara.astro", 1),
                ("mari.pixel", 0),
                ("caio.retro", 2),
                (SPECIAL_USER_HANDLE, 3),
            ],
        },
        "reactions": [("mari.pixel", "❤️"), ("clara.astro", "😮"), (SPECIAL_USER_HANDLE, "❤️")],
        "messages": [
            {
                "key": "m1",
                "author": "clara.astro",
                "content": "2001 ainda parece gravado ontem em termos de enquadramento e silêncio.",
                "reactions": [("rafa.synth", "❤️")],
            },
            {
                "key": "m2",
                "author": "caio.retro",
                "content": "E Alien acertou até o retrofuturismo dos terminais CRT verdes — pura identidade visual.",
                "reply_to": "m1",
                "reactions": [("mari.pixel", "❤️"), ("clara.astro", "👍")],
            },
            {
                "key": "m3",
                "author": SPECIAL_USER_HANDLE,
                "content": "A Chegada me desmonta todas as vezes por causa do jeito como trata memória e tempo.",
                "reply_to": "m1",
                "reactions": [("rafa.synth", "😢"), ("mari.pixel", "❤️")],
            },
        ],
    },
    {
        "community": "clube-frame",
        "author": "caio.retro",
        "title": "[Spoiler pesado] Discussão sobre o episódio final de Severance T2",
        "content": (
            "A escolha nos últimos cinco minutos muda completamente a leitura sobre memória, identidade e culpa "
            "desde a primeira temporada. Quem já assistiu pode abrir a thread abaixo."
        ),
        "sensitive_content": True,
        "reactions": [("rafa.synth", "😮"), ("mari.pixel", "😢")],
        "messages": [
            {
                "key": "m1",
                "author": "rafa.synth",
                "content": "A trilha cortando no último plano foi covardia, fiquei olhando os créditos em silêncio.",
                "sensitive_content": True,
                "reactions": [("caio.retro", "😮")],
            },
            {
                "key": "m2",
                "author": "mari.pixel",
                "content": "E a composição simétrica do corredor vermelho no desfecho ficou absurda.",
                "reply_to": "m1",
                "reactions": [("rafa.synth", "❤️")],
            },
        ],
    },
    {
        "community": "taverna-pixel",
        "author": "pedro.indie",
        "title": "Tema sugerido para a próxima Game Jam de 48h",
        "content": (
            "Quero fechar o protótipo em um fim de semana com escopo bem enxuto e arte 1-bit."
        ),
        "poll": {
            "question": "Qual restrição deixa a jam mais divertida?",
            "options": [
                "Apenas 2 cores (preto e branco)",
                "Somente 1 botão de ação",
                "Mapa inteiro cabe em 1 tela",
            ],
            "expires_days": 7,
            "votes": [
                ("pedro.indie", 0),
                ("mari.pixel", 0),
                ("caio.retro", 2),
                ("ana.dev", 1),
            ],
        },
        "reactions": [("mari.pixel", "❤️"), ("caio.retro", "👍")],
        "messages": [
            {
                "key": "m1",
                "author": "mari.pixel",
                "content": "1-bit preto e branco força você a resolver silhueta e leitura de cenário rapidinho. Top demais!",
                "reactions": [("pedro.indie", "❤️")],
            },
            {
                "key": "m2",
                "author": "ana.dev",
                "content": "Se precisar de uma mão no sistema de leaderboard ou replay em eventos, posso entrar no sábado.",
                "reply_to": "m1",
                "reactions": [("pedro.indie", "😮"), ("mari.pixel", "👍")],
            },
            {
                "key": "m3",
                "author": "caio.retro",
                "content": "E eu fecho uns efeitos chiptune curtinhos se fecharmos no estilo retrô!",
                "reply_to": "m2",
                "reactions": [("pedro.indie", "❤️"), ("ana.dev", "👍")],
            },
        ],
    },
    {
        "community": "taverna-pixel",
        "author": "mari.pixel",
        "title": "Dica rápida: dithering ordenado para sombras em wireframe P&B",
        "content": (
            "Quando não dá para usar cinza ou gradiente suave, matrizes Bayer 4x4 dão profundidade sem perder "
            "a cara impressa de zine."
        ),
        "reactions": [("pedro.indie", "👍"), ("caio.retro", "❤️"), ("rafa.synth", "😮")],
        "messages": [
            {
                "key": "m1",
                "author": "caio.retro",
                "content": "Obra de arte! Lembra muito os jogos de Macintosh antigo e Obra Dinn.",
                "reactions": [("mari.pixel", "❤️")],
            },
        ],
    },
    {
        "community": "lab-cafe",
        "author": "clara.astro",
        "title": "Por que sistemas complexos quase sempre falham nas bordas da integração",
        "content": (
            "Individualmente cada serviço passa nos testes unitários, mas é na latência entre serviços, "
            "idempotência de mensagens e estados parciais que aparecem os comportamentos mais interessantes."
        ),
        "reactions": [("ana.dev", "❤️"), ("lucas_k8s", "👍"), ("ju.ux", "😮")],
        "messages": [
            {
                "key": "m1",
                "author": "lucas_k8s",
                "content": "Por isso teste de integração ponta a ponta depois de subir o cluster vale ouro.",
                "reactions": [("clara.astro", "👍")],
            },
            {
                "key": "m2",
                "author": "ana.dev",
                "content": "E eventos idempotentes salvam vidas quando uma fila reentrega uma mensagem.",
                "reply_to": "m1",
                "reactions": [("clara.astro", "❤️"), ("lucas_k8s", "👍")],
            },
        ],
    },
    {
        "community": "madrugada-notas",
        "author": SPECIAL_USER_HANDLE,
        "title": "Coisas que a gente escreve esperando que alguém encontre por acaso",
        "content": (
            "Às vezes deixar palavras soltas num lugar pequeno parece a única forma honesta de não guardar tudo "
            "sozinho até transbordar."
        ),
        "reactions": [
            ("mari.pixel", "❤️"),
            ("rafa.synth", "😢"),
            ("ju.ux", "❤️"),
            ("caio.retro", "😢"),
        ],
        "messages": [
            {
                "key": "m1",
                "author": "mari.pixel",
                "content": "Tem sentimentos que realmente só cabem quando viram texto ou desenho no meio da madrugada.",
                "reactions": [(SPECIAL_USER_HANDLE, "❤️"), ("ju.ux", "❤️")],
            },
            {
                "key": "m2",
                "author": "rafa.synth",
                "content": "Bota uma música calma para tocar e respira fundo — sempre tem gente lendo com carinho por aqui.",
                "reply_to": "m1",
                "reactions": [(SPECIAL_USER_HANDLE, "😢"), ("mari.pixel", "👍")],
            },
            {
                "key": "m3",
                "author": SPECIAL_USER_HANDLE,
                "content": "Obrigado por responderem. Já ajuda bastante saber que não é só eco.",
                "reply_to": "m2",
                "reactions": [("rafa.synth", "❤️"), ("mari.pixel", "❤️"), ("caio.retro", "❤️")],
            },
        ],
    },
    {
        "community": "madrugada-notas",
        "author": "ju.ux",
        "title": "Playlist silenciosa para quem está acordado depois das 00h",
        "content": (
            "Quais três álbuns vocês recomendam para escrever ou desenhar de madrugada sem perder o foco?"
        ),
        "reactions": [("rafa.synth", "❤️"), ("mari.pixel", "👍"), (SPECIAL_USER_HANDLE, "👍")],
        "messages": [
            {
                "key": "m1",
                "author": "rafa.synth",
                "content": "Nils Frahm — Spaces, Boards of Canada — Music Has the Right to Children e Brian Eno — Apollo.",
                "reactions": [("ju.ux", "❤️"), ("caio.retro", "😮")],
            },
            {
                "key": "m2",
                "author": "caio.retro",
                "content": "Excelente lista! Eu somaria a trilha de Cowboy Bebop nos momentos mais melancólicos.",
                "reply_to": "m1",
                "reactions": [("rafa.synth", "👍"), (SPECIAL_USER_HANDLE, "❤️")],
            },
        ],
    },
]
