/**
 * StyleAI — script.js (refatorado)
 *
 * Principais melhorias aplicadas:
 *  1. IIFE — evita poluição do escopo global com variáveis e funções avulsas.
 *  2. Remoção total de onclicks inline no HTML — eventos registrados aqui.
 *  3. cancelAnimationFrame — previne múltiplos loops paralelos se init() for
 *     chamado mais de uma vez antes de isRunning = true.
 *  4. Criação de elementos via DOM API em vez de innerHTML — evita XSS
 *     em projetos que possam receber dados externos no futuro.
 *  5. Refs cacheadas — querySelector chamado uma vez no init, não a cada frame.
 *  6. updatePredictionBar atualiza aria-valuenow para acessibilidade.
 *  7. showQuizQuestion gera botões via createElement — sem onclick em strings.
 *  8. @keyframes fadeSlideIn movido para style.css — sem injeção de <style> dinâmico.
 *  9. Separação clara de responsabilidades em funções pequenas e nomeadas.
 */

(function () {
    'use strict';

    // ===== CONFIG =====
    // ATENÇÃO: não use "URL" como nome — sobrescreve o construtor nativo URL()
    // e quebra o Teachable Machine internamente.
    const MODEL_URL = 'https://teachablemachine.withgoogle.com/models/eLXB4tpVI/';

    // ===== ESTADO =====
    let model = null;
    let webcam = null;
    let maxPredictions = 0;
    let isRunning = false;
    let currentStyle = null;
    let rafId = null; // ID do requestAnimationFrame — permite cancelamento seguro

    // ===== REFS DO DOM (cacheadas — não reconsultadas a cada frame) =====
    const refs = {
        startBtn: null,
        webcamPlaceholder: null,
        webcamContainer: null,
        scannerOverlay: null,
        styleBadge: null,
        styleIcon: null,
        styleText: null,
        suggestionCards: null,
        valCasual: null,
        valSporty: null,
        valFormal: null,
        fillCasual: null,
        fillSporty: null,
        fillFormal: null,
        predCasual: null,
        predSporty: null,
        predFormal: null,
        barCasual: null,
        barSporty: null,
        barFormal: null,
    };

    // ===== BANCO DE SUGESTÕES =====
    const fashionSuggestions = {
        casual: {
            icon: '👕',
            label: 'Estilo Casual',
            color: '#34d399',
            suggestions: [
                {
                    title: '🧢 Street Style Brasileiro',
                    desc: 'Jeans slim + camiseta lisa + tênis branco. Joga um boné por cima e tá pronto pra rua. Simples, mas funciona demais.',
                    tags: ['Jeans Slim', 'Tênis Branco', 'Boné'],
                },
                {
                    title: '🧥 Jogo de Camadas',
                    desc: 'Temperatura caiu? Camisa xadrez aberta sobre camiseta + jaqueta jeans. Relógio e pulseira de couro fecham o look.',
                    tags: ['Jaqueta Jeans', 'Camisa Xadrez', 'Acessórios'],
                },
                {
                    title: '👟 Rolê de Fim de Semana',
                    desc: 'Calça jogger + camiseta oversized + sneaker chunky. Conforto total sem perder o estilo — ideal pra shopping ou cinema.',
                    tags: ['Jogger', 'Oversized', 'Sneaker'],
                },
                {
                    title: '🎨 Cores que Combinam',
                    desc: 'Tons terrosos (bege, marrom, verde oliva) passam uma vibe relax. Branco + azul marinho é clássico e nunca erra.',
                    tags: ['Terrosos', 'Branco', 'Azul Marinho'],
                },
            ],
        },
        esportiva: {
            icon: '🏃',
            label: 'Estilo Esportivo',
            color: '#38bdf8',
            suggestions: [
                {
                    title: '🏋️ Treino com Atitude',
                    desc: 'Bermuda ou legging dry-fit + regata respirável + tênis de corrida. Tecido que seca rápido é essencial no calor brasileiro.',
                    tags: ['Dry-Fit', 'Tênis Running', 'Legging'],
                },
                {
                    title: '🧤 Athleisure na Rua',
                    desc: 'Quer sair da academia direto pro rolê? Moletom cropped + calça cargo + chunky sneaker. Esportivo, mas estiloso.',
                    tags: ['Moletom', 'Cargo', 'Chunky Sneaker'],
                },
                {
                    title: '🎒 Acessórios que Completam',
                    desc: 'Pochete transversal, fone bluetooth no pescoço, óculos esportivos. Funcionais E estilosos — o combo perfeito.',
                    tags: ['Pochete', 'Fone BT', 'Óculos'],
                },
                {
                    title: '🎨 Cores que Funcionam',
                    desc: 'Preto total com detalhes neon (verde limão, laranja) dá um visual futurista. Cinza monocromático também é certeiro.',
                    tags: ['Preto', 'Neon', 'Cinza'],
                },
            ],
        },
        formal: {
            icon: '👔',
            label: 'Estilo Formal',
            color: '#a78bfa',
            suggestions: [
                {
                    title: '🤵 Elegância Clássica',
                    desc: 'Blazer bem cortado + camisa social + sapato oxford. Gravata slim pra eventos. Menos é mais — foque no caimento perfeito.',
                    tags: ['Blazer', 'Camisa Social', 'Oxford'],
                },
                {
                    title: '👗 Social sem Exagero',
                    desc: 'Blazer sobre camiseta de qualidade + calça chino + mocassim. Perfeito pra jantar ou reunião que não pede terno completo.',
                    tags: ['Chino', 'Mocassim', 'Camiseta Premium'],
                },
                {
                    title: '💎 Detalhes que Elevam',
                    desc: 'Relógio analógico, cinto de couro que combina com o sapato, e um perfume discreto. São os detalhes que fazem a diferença.',
                    tags: ['Relógio', 'Cinto Couro', 'Perfume'],
                },
                {
                    title: '🎨 Paleta Sofisticada',
                    desc: 'Azul marinho, cinza chumbo, preto — a base. Toque de bordô ou verde esmeralda na gravata/lenço pra ter personalidade.',
                    tags: ['Marinho', 'Cinza', 'Bordô'],
                },
            ],
        },
    };

    // ===== MAPEAMENTO DE CLASSES =====
    /**
     * Normaliza o nome da classe retornada pelo modelo para a chave interna.
     * O Teachable Machine pode retornar nomes variados dependendo de como
     * o modelo foi treinado (ex: "Casual", "casual wear", "sport").
     */
    function mapClassName(className) {
        const lower = className.toLowerCase().trim();
        if (lower.includes('casual')) return 'casual';
        if (lower.includes('esportiv') || lower.includes('sport')) return 'esportiva';
        if (lower.includes('formal')) return 'formal';
        return lower;
    }

    // ===== SVG ICONS (reutilizáveis) =====
    const ICONS = {
        loading: `<svg class="spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>`,
        error: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
        play: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
        pause: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`,
    };

    // ===== STATUS DO BOTÃO =====
    /**
     * Atualiza o conteúdo do botão de câmera (ícone + texto).
     * Usa innerHTML apenas para injetar SVG estático e confiável — sem input do usuário.
     */
    function setStatus(message, iconKey) {
        const icon = ICONS[iconKey] || '';
        // Texto sanitizado via textContent em seguida — apenas o ícone vai por innerHTML
        refs.startBtn.innerHTML = `${icon}<span></span>`;
        refs.startBtn.querySelector('span').textContent = message;
    }

    // ===== INICIALIZAR / PAUSAR =====
    async function init() {
        // Se já está rodando, pausa a câmera
        if (isRunning) {
            stopWebcam();
            return;
        }

        refs.startBtn.disabled = true;
        setStatus('Carregando modelo de IA...', 'loading');

        try {
            const modelFileURL = MODEL_URL + 'model.json';
            const metadataFileURL = MODEL_URL + 'metadata.json';

            // Carrega o modelo (pesado — feito apenas uma vez)
            if (!model) {
                model = await tmImage.load(modelFileURL, metadataFileURL);
                maxPredictions = model.getTotalClasses();
            }

            setStatus('Acessando câmera...', 'loading');

            // Configura webcam com dimensão maior para melhor reconhecimento
            webcam = new tmImage.Webcam(400, 400, /* flip */ true);
            await webcam.setup({ facingMode: 'user' });
            await webcam.play();

            isRunning = true;

            // Mostra câmera, oculta placeholder
            refs.webcamPlaceholder.classList.add('hidden');
            refs.scannerOverlay.classList.add('active');

            refs.webcamContainer.innerHTML = '';
            refs.webcamContainer.appendChild(webcam.canvas);

            refs.startBtn.disabled = false;
            setStatus('Pausar Câmera', 'pause');

            // Inicia o loop de predição
            rafId = window.requestAnimationFrame(loop);

        } catch (err) {
            console.error('[StyleAI] Erro ao inicializar:', err);
            refs.startBtn.disabled = false;

            const message = resolveErrorMessage(err);
            setStatus(message, 'error');

            // Permite nova tentativa após 3 s
            setTimeout(() => {
                setStatus('Tentar Novamente', 'play');
                refs.startBtn.disabled = false;
            }, 3000);
        }
    }

    /**
     * Para a webcam e reseta o estado visual de forma limpa.
     */
    function stopWebcam() {
        if (rafId) {
            window.cancelAnimationFrame(rafId); // BUGFIX: cancela o loop antes de parar
            rafId = null;
        }
        webcam.stop();
        isRunning = false;

        setStatus('Ativar Câmera', 'play');
        refs.scannerOverlay.classList.remove('active');
        refs.webcamPlaceholder.classList.remove('hidden');
        refs.webcamContainer.innerHTML = '';
        resetDetectedStyle();
    }

    /**
     * Traduz o erro técnico para uma mensagem amigável ao usuário.
     */
    function resolveErrorMessage(err) {
        const name = err.name || '';
        const message = err.message || '';

        if (name === 'NotAllowedError' || message.includes('Permission')) {
            return 'Câmera bloqueada — permita o acesso';
        }
        if (name === 'NotFoundError') {
            return 'Nenhuma câmera encontrada';
        }
        if (message.includes('fetch') || message.includes('network') || message.includes('Failed')) {
            return 'Erro de rede — verifique sua conexão';
        }
        return 'Erro — clique para tentar de novo';
    }

    // ===== LOOP DE PREDIÇÃO =====
    async function loop() {
        if (!isRunning) return; // guarda dupla contra chamadas residuais
        webcam.update();
        await predict();
        rafId = window.requestAnimationFrame(loop);
    }

    // ===== PREDIÇÃO & ATUALIZAÇÃO DA UI =====
    async function predict() {
        const prediction = await model.predict(webcam.canvas);

        let bestIndex = 0;
        let bestProb = 0;
        const classKeys = [];

        for (let i = 0; i < maxPredictions; i++) {
            const { probability, className } = prediction[i];
            const key = mapClassName(className);
            classKeys.push(key);

            if (probability > bestProb) {
                bestProb = probability;
                bestIndex = i;
            }

            updatePredictionBar(key, probability);
        }

        // Remove destaque anterior
        document.querySelectorAll('.prediction-item').forEach(el => el.classList.remove('active'));

        const bestKey = classKeys[bestIndex];
        const keyToId = { casual: 'pred-casual', esportiva: 'pred-sporty', formal: 'pred-formal' };
        const activeEl = document.getElementById(keyToId[bestKey]);
        if (activeEl) activeEl.classList.add('active');

        // Atualiza estilo detectado apenas quando muda e está acima do limiar
        if (bestProb > 0.5 && bestKey !== currentStyle) {
            currentStyle = bestKey;
            updateDetectedStyle(bestKey);
            updateSuggestions(bestKey);
        } else if (bestProb <= 0.5 && currentStyle !== null) {
            currentStyle = null;
            resetDetectedStyle();
        }
    }

    // ===== BARRA DE PROBABILIDADE =====
    /**
     * Mapeia chave interna para IDs dos elementos de progresso.
     * Também atualiza aria-valuenow para acessibilidade.
     */
    function updatePredictionBar(key, prob) {
        const percent = Math.round(prob * 100);
        const keyMap = { casual: 'casual', esportiva: 'sporty', formal: 'formal' };
        const mapped = keyMap[key] || key;

        const valEl = refs[`val${capitalize(mapped)}`];
        const fillEl = refs[`fill${capitalize(mapped)}`];
        const barEl = refs[`bar${capitalize(mapped)}`];

        if (valEl) valEl.textContent = `${percent}%`;
        if (fillEl) fillEl.style.width = `${percent}%`;
        if (barEl) barEl.setAttribute('aria-valuenow', percent);
    }

    function capitalize(str) {
        return str.charAt(0).toUpperCase() + str.slice(1);
    }

    // ===== ESTILO DETECTADO =====
    function updateDetectedStyle(key) {
        const data = fashionSuggestions[key];
        if (!data) return;

        refs.styleBadge.style.borderColor = data.color + '33';
        refs.styleBadge.style.background = data.color + '10';
        refs.styleIcon.textContent = data.icon;
        refs.styleText.textContent = `Detectado: ${data.label}`;
        refs.styleText.style.color = data.color;
    }

    function resetDetectedStyle() {
        refs.styleBadge.style.borderColor = '';
        refs.styleBadge.style.background = '';
        refs.styleIcon.textContent = '🔍';
        refs.styleText.textContent = 'Analisando...';
        refs.styleText.style.color = '';
    }

    // ===== SUGESTÕES =====
    /**
     * Cria os cards de sugestão via DOM API — sem innerHTML com dados externos.
     * A animação fadeSlideIn está definida no style.css (não mais injetada aqui).
     */
    function updateSuggestions(key) {
        const data = fashionSuggestions[key];
        if (!data) return;

        // Limpa com método DOM seguro
        refs.suggestionCards.replaceChildren();

        data.suggestions.forEach((sug, idx) => {
            const card = document.createElement('div');
            card.className = 'suggestion-card';
            card.style.cssText = `animation: fadeSlideIn 0.4s ease ${idx * 0.1}s both;`;

            const title = document.createElement('h4');
            title.textContent = sug.title;

            const desc = document.createElement('p');
            desc.textContent = sug.desc;

            const tagsWrapper = document.createElement('div');
            tagsWrapper.className = 'sug-tags';

            sug.tags.forEach(tagText => {
                const tag = document.createElement('span');
                tag.className = 'sug-tag';
                tag.textContent = tagText;
                tagsWrapper.appendChild(tag);
            });

            card.append(title, desc, tagsWrapper);
            refs.suggestionCards.appendChild(card);
        });
    }

    // ===== QUIZ =====
    const quizQuestions = [
        {
            question: 'Qual ambiente te atrai mais?',
            options: [
                { text: '🏖️ Praia & natureza', value: 'casual' },
                { text: '🏟️ Estádio & academia', value: 'sporty' },
                { text: '🏛️ Galeria & restaurante', value: 'formal' },
            ],
        },
        {
            question: 'Qual programa de sábado te define?',
            options: [
                { text: '🏖️ Parque, praia ou trilha', value: 'casual' },
                { text: '🏟️ Jogo, corrida ou treino', value: 'sporty' },
                { text: '🍷 Jantar, exposição ou teatro', value: 'formal' },
            ],
        },
        {
            question: 'Qual item nunca sai da sua mochila/bolsa?',
            options: [
                { text: '🧢 Boné e óculos escuros', value: 'casual' },
                { text: '⌚ Smartwatch e garrafa d\'água', value: 'sporty' },
                { text: '💼 Agenda e perfume', value: 'formal' },
            ],
        },
        {
            question: 'Qual calçado tem mais no seu armário?',
            options: [
                { text: '👟 Tênis de lona / sapatênis', value: 'casual' },
                { text: '🏃 Tênis de corrida / chuteira', value: 'sporty' },
                { text: '👞 Sapato social / salto', value: 'formal' },
            ],
        },
    ];

    let quizStep = 0;
    let quizScores = { casual: 0, sporty: 0, formal: 0 };

    /**
     * Renderiza a pergunta atual gerando botões via createElement.
     * BUGFIX original: as opções eram geradas com onclick="answerQuiz('...')" em strings,
     * o que é má prática. Aqui usamos addEventListener corretamente.
     */
    function showQuizQuestion(step) {
        const q = quizQuestions[step];
        const questionText = document.getElementById('quiz-q-text');
        const optionsContainer = document.getElementById('quiz-options');

        questionText.textContent = q.question;
        optionsContainer.replaceChildren();

        q.options.forEach(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'quiz-option';
            btn.textContent = opt.text;
            btn.addEventListener('click', () => answerQuiz(opt.value));
            optionsContainer.appendChild(btn);
        });
    }

    function answerQuiz(value) {
        // Aceita 'sporty' ou 'esportiva' conforme contexto
        const normalizedValue = value === 'esportiva' ? 'sporty' : value;
        if (normalizedValue in quizScores) {
            quizScores[normalizedValue]++;
        }

        quizStep++;

        if (quizStep < quizQuestions.length) {
            showQuizQuestion(quizStep);
        } else {
            showQuizResult();
        }
    }

    function showQuizResult() {
        // Encontra a chave com maior pontuação
        const maxKey = Object.keys(quizScores).reduce((a, b) =>
            quizScores[a] >= quizScores[b] ? a : b
        );

        const results = {
            casual: {
                icon: '👕',
                text: 'Seu estilo é Casual! Você prioriza conforto e autenticidade. Peças versáteis e de boa qualidade são o seu caminho.',
            },
            sporty: {
                icon: '🏃',
                text: 'Seu estilo é Esportivo! Praticidade e movimento definem você. O athleisure moderno é a sua cara.',
            },
            formal: {
                icon: '👔',
                text: 'Seu estilo é Formal! Elegância e atenção aos detalhes te acompanham. Peças bem cortadas são a sua marca registrada.',
            },
        };

        const result = results[maxKey];

        document.getElementById('quiz-question').classList.add('hidden');
        document.getElementById('quiz-result').classList.remove('hidden');

        const iconEl = document.getElementById('quiz-result-icon');
        const textEl = document.getElementById('quiz-result-text');

        iconEl.textContent = result.icon;
        textEl.textContent = result.text;
    }

    function resetQuiz() {
        quizStep = 0;
        quizScores = { casual: 0, sporty: 0, formal: 0 };

        document.getElementById('quiz-question').classList.remove('hidden');
        document.getElementById('quiz-result').classList.add('hidden');

        showQuizQuestion(0);
    }

    // ===== NAVBAR SCROLL ATIVO =====
    function initNavScroll() {
        const sections = document.querySelectorAll('section[id]');
        const navLinks = document.querySelectorAll('.nav-link');

        window.addEventListener('scroll', () => {
            let current = '';
            sections.forEach(section => {
                if (window.scrollY >= section.offsetTop - 150) {
                    current = section.getAttribute('id');
                }
            });

            navLinks.forEach(link => {
                const href = link.getAttribute('href').substring(1);
                const isActive = href === current || (current === '' && href === 'home');
                link.classList.toggle('active', isActive);
                link.setAttribute('aria-current', isActive ? 'page' : 'false');
            });
        }, { passive: true }); // passive melhora performance do scroll
    }

    // ===== SMOOTH SCROLL =====
    function initSmoothScroll() {
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', function (e) {
                e.preventDefault();
                const target = document.querySelector(this.getAttribute('href'));
                if (target) {
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
        });
    }

    // ===== HAMBURGER MENU =====
    function initMobileMenu() {
        const toggle = document.getElementById('nav-toggle');
        const navLinks = document.getElementById('nav-links');
        if (!toggle || !navLinks) return;

        toggle.addEventListener('click', () => {
            const isOpen = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', String(!isOpen));
            toggle.setAttribute('aria-label', isOpen ? 'Abrir menu' : 'Fechar menu');
            navLinks.classList.toggle('open', !isOpen);
        });

        // Fecha o menu ao clicar em um link
        navLinks.querySelectorAll('.nav-link').forEach(link => {
            link.addEventListener('click', () => {
                toggle.setAttribute('aria-expanded', 'false');
                toggle.setAttribute('aria-label', 'Abrir menu de navegação');
                navLinks.classList.remove('open');
            });
        });
    }

    // ===== INTERSECTION OBSERVER (animações de entrada) =====
    function initScrollAnimations() {
        const observerOptions = { threshold: 0.1, rootMargin: '0px 0px -50px 0px' };

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                    // Após animar, desconecta para não desperdiçar recursos
                    observer.unobserve(entry.target);
                }
            });
        }, observerOptions);

        const animatedElements = document.querySelectorAll('.tip-card, .about-step, .scanner-panel');
        animatedElements.forEach(el => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(30px)';
            el.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
            observer.observe(el);
        });
    }

    // ===== CACHE DAS REFS DO DOM =====
    function cacheRefs() {
        refs.startBtn = document.getElementById('start-btn');
        refs.webcamPlaceholder = document.getElementById('webcam-placeholder');
        refs.webcamContainer = document.getElementById('webcam-container');
        refs.scannerOverlay = document.getElementById('scanner-overlay');
        refs.styleBadge = document.getElementById('style-badge');
        refs.styleIcon = document.getElementById('style-icon');
        refs.styleText = document.getElementById('style-text');
        refs.suggestionCards = document.getElementById('suggestion-cards');

        refs.valCasual = document.getElementById('val-casual');
        refs.valSporty = document.getElementById('val-sporty');
        refs.valFormal = document.getElementById('val-formal');

        refs.fillCasual = document.getElementById('fill-casual');
        refs.fillSporty = document.getElementById('fill-sporty');
        refs.fillFormal = document.getElementById('fill-formal');

        // Referências às barras de progresso (para aria-valuenow)
        refs.barCasual = document.querySelector('#pred-casual .pred-bar');
        refs.barSporty = document.querySelector('#pred-sporty .pred-bar');
        refs.barFormal = document.querySelector('#pred-formal .pred-bar');
    }

    // ===== INICIALIZAÇÃO PRINCIPAL =====
    document.addEventListener('DOMContentLoaded', () => {
        cacheRefs();

        // Registra clique do botão da câmera via addEventListener (não onclick no HTML)
        refs.startBtn.addEventListener('click', init);

        // Registra botão de reset do quiz (não onclick no HTML)
        const resetQuizBtn = document.getElementById('reset-quiz-btn');
        if (resetQuizBtn) resetQuizBtn.addEventListener('click', resetQuiz);

        // Inicializa módulos
        initSmoothScroll();
        initNavScroll();
        initMobileMenu();
        initScrollAnimations();
        showQuizQuestion(0);
    });

})(); // fim da IIFE — nada vaza para o escopo global