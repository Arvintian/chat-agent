// ============================================================
// Pure markdown renderer for thinking content (no KaTeX, no Mermaid, no copy)
// ============================================================
const thinkingRenderer = new marked.Renderer();
thinkingRenderer.link = function (href, title, text) {
    if (typeof href === 'object') {
        const { href: url, title: linkTitle, text: linkText } = href;
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer"' +
            (linkTitle ? ' title="' + linkTitle + '"' : '') + '>' + linkText + '</a>';
    }
    return '<a href="' + href + '" target="_blank" rel="noopener noreferrer"' +
        (title ? ' title="' + title + '"' : '') + '>' + text + '</a>';
};
const thinkingMarked = new marked.Marked({ renderer: thinkingRenderer, breaks: true, gfm: true });

// Configure marked.js with syntax highlighting
const renderer = new marked.Renderer();

// Override link renderer to open links in new window
renderer.link = function (href, title, text) {
    if (typeof href === 'object') {
        // marked.js v4+ passes an object with href, title, text properties
        const { href: url, title: linkTitle, text: linkText } = href;
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer"' +
            (linkTitle ? ' title="' + linkTitle + '"' : '') + '>' + linkText + '</a>';
    } else {
        // Fallback for older versions
        return '<a href="' + href + '" target="_blank" rel="noopener noreferrer"' +
            (title ? ' title="' + title + '"' : '') + '>' + text + '</a>';
    }
};

marked.setOptions({
    breaks: true,
    gfm: true,
    renderer: renderer
});
const { markedHighlight } = globalThis.markedHighlight;
marked.use(markedHighlight({
    emptyLangClass: 'hljs',
    langPrefix: 'hljs language-',
    highlight(code, lang, info) {
        const language = hljs.getLanguage(lang) ? lang : 'plaintext';
        return hljs.highlight(code, { language }).value;
    }
}));
// Register marked-katex-extension for inline math ($...$ delimiters) only.
// $$...$$ (display math), \[...\] and \(...\) are handled by custom extensions below.
// We rely on our displayKatex for $$ blocks because marked-katex-extension's blockKatex
// has issues with some markdown edge cases.
marked.use(markedKatex({ throwOnError: false, nonStandard: true }));

// Custom block-level tokenizer for $$...$$ display math
// Handles both multi-line ($$\n...\n$$) and inline-ish ($$ ... $$) forms.
// Uses a preprocessor approach: converts $$...$$ to a known safe token,
// then renders via KaTeX in the renderer.
const displayKatex = {
    name: 'displayKatex',
    level: 'block',
    start(src) { return src.indexOf('$$'); },
    tokenizer(src) {
        // Match both forms:
        // 1. $$\ncontent\n$$  (standard multi-line)
        // 2. $$ content $$     (content on same line as delimiters)
        const match = /^\$\$[ \t]*\n?([\s\S]*?)\n?[ \t]*\$\$/.exec(src);
        if (!match) return;
        // Validate that we actually captured content between $$ delimiters
        // Avoid matching empty $$ $$ or edge cases with no content
        const math = match[1].trim();
        if (!math) return;
        return {
            type: 'displayKatex',
            raw: match[0],
            text: math
        };
    },
    renderer(token) {
        try {
            return katex.renderToString(token.text, { displayMode: true, throwOnError: false }) + '\n';
        } catch (e) {
            return '<pre class="katex-error">' + escapeHtml(token.text) + '</pre>';
        }
    }
};

// Custom block-level tokenizer for \[...\] display math
const bracketLatexDisplay = {
    name: 'bracketLatexDisplay',
    level: 'block',
    start(src) { return src.indexOf('\\['); },
    tokenizer(src) {
        const match = /^\\\[([\s\S]*?)\\\]/.exec(src);
        if (match) {
            return {
                type: 'bracketLatexDisplay',
                raw: match[0],
                text: match[1].trim()
            };
        }
    },
    renderer(token) {
        try {
            return katex.renderToString(token.text, { displayMode: true, throwOnError: false }) + '\n';
        } catch (e) {
            return '<pre class="katex-error">' + escapeHtml(token.text) + '</pre>';
        }
    }
};

// Custom inline tokenizer for \(...\) inline math
const bracketLatexInline = {
    name: 'bracketLatexInline',
    level: 'inline',
    start(src) { return src.indexOf('\\('); },
    tokenizer(src) {
        const match = /^\\\(([\s\S]*?)\\\)/.exec(src);
        if (match) {
            return {
                type: 'bracketLatexInline',
                raw: match[0],
                text: match[1].trim()
            };
        }
    },
    renderer(token) {
        try {
            return katex.renderToString(token.text, { displayMode: false, throwOnError: false });
        } catch (e) {
            return '<span class="katex-error">' + escapeHtml(token.text) + '</span>';
        }
    }
};

// Register custom extensions after marked-katex-extension so they take priority.
// Order: displayKatex ($$) and bracketLatexDisplay (\[) handle block math,
// bracketLatexInline (\() handles inline bracket math,
// marked-katex-extension's inlineKatex ($) handles standard inline math.
marked.use({ extensions: [displayKatex, bracketLatexDisplay, bracketLatexInline] });

// Mermaid is lazy-loaded on first use to avoid blocking page load.
// The ~2MB mermaid.min.js is only fetched when a mermaid diagram is actually rendered.
let mermaidReady = false;
let mermaidLoadPromise = null;

async function loadMermaid() {
    if (mermaidReady) return;
    if (mermaidLoadPromise) return mermaidLoadPromise;

    mermaidLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/mermaid/mermaid.min.js';
        script.onload = () => {
            mermaid.initialize({
                startOnLoad: false,
                theme: 'default',
                securityLevel: 'loose',
                flowchart: {
                    useMaxWidth: true,
                    htmlLabels: false,
                    curve: 'basis'
                },
                themeVariables: {
                    primaryColor: '#667eea',
                    primaryTextColor: '#333',
                    primaryBorderColor: '#667eea',
                    lineColor: '#666',
                    secondaryColor: '#f5f5f5',
                    tertiaryColor: '#e8f0fe'
                }
            });
            mermaidReady = true;
            resolve();
        };
        script.onerror = () => {
            mermaidLoadPromise = null;
            reject(new Error('Failed to load mermaid'));
        };
        document.head.appendChild(script);
    });

    return mermaidLoadPromise;
}

// Custom marked.js extension for mermaid code blocks
// Transforms ```mermaid blocks into <pre class="mermaid"> elements
const mermaidExtension = {
    name: 'mermaid',
    level: 'block',
    start(src) { return src.indexOf('```mermaid'); },
    tokenizer(src) {
        const match = /^```mermaid\s*\n([\s\S]*?)\n\s*```/.exec(src);
        if (!match) return;
        const mermaidCode = match[1];
        if (!mermaidCode || !mermaidCode.trim()) return;
        return {
            type: 'mermaid',
            raw: match[0],
            text: mermaidCode
        };
    },
    renderer(token) {
        // Use a unique ID for each mermaid diagram
        const id = 'mermaid-' + Math.random().toString(36).substr(2, 9);
        return '<pre class="mermaid" id="' + id + '">' + escapeHtml(token.text) + '</pre>';
    }
};

marked.use({ extensions: [mermaidExtension] });

// Streaming-dedicated instance: identical to `marked` except it does NOT include
// markedHighlight. hljs highlighting of the whole (growing) content on every
// streaming chunk is the single biggest per-chunk cost, so highlighting is
// deferred to the final full re-render in finalizeStreaming(). Everything else
// (KaTeX, mermaid placeholders, breaks/gfm, link renderer) stays the same.
const streamRenderer = new marked.Renderer();
streamRenderer.link = renderer.link;
const streamMarked = new marked.Marked({ renderer: streamRenderer, breaks: true, gfm: true });
streamMarked.use(markedKatex({ throwOnError: false, nonStandard: true }));
streamMarked.use({ extensions: [displayKatex, bracketLatexDisplay, bracketLatexInline] });
streamMarked.use({ extensions: [mermaidExtension] });

// Helper function to render mermaid diagrams in a container element.
// Lazily loads mermaid.min.js on first use (~2MB, only fetched when needed).
function renderMermaidDiagrams(container) {
    if (!container) return;
    const mermaidElements = container.querySelectorAll('pre.mermaid');
    if (mermaidElements.length === 0) return;

    // Use requestAnimationFrame to ensure DOM is settled
    requestAnimationFrame(async () => {
        // First, add export buttons to any already-rendered mermaid diagrams
        mermaidElements.forEach(el => {
            if (el.querySelector('svg')) {
                addMermaidExportButton(el);
            }
        });

        try {
            await loadMermaid(); // lazy-load mermaid on first use
            await mermaid.run({ nodes: Array.from(mermaidElements) });
            // Add export buttons after successful rendering
            mermaidElements.forEach(el => {
                addMermaidExportButton(el);
            });
        } catch (e) {
            console.error('Mermaid rendering error:', e);
            // For each failed element, show error
            mermaidElements.forEach(el => {
                if (el.querySelector('svg')) return; // already rendered
                el.classList.add('mermaid-error');
                el.innerHTML = '<div class="mermaid-error-msg">⚠️ Mermaid rendering failed: ' + escapeHtml(e.message || 'Unknown error') + '</div>';
            });
        }
    });
}

// Add copy/export buttons to a rendered mermaid diagram
function addMermaidExportButton(preElement) {
    // Skip if already has export button
    if (preElement.querySelector('.mermaid-export-btn')) return;

    const svg = preElement.querySelector('svg');
    if (!svg) return;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'mermaid-copy-btn';
    copyBtn.title = 'Copy diagram to clipboard';
    copyBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
    `;
    copyBtn.onclick = function (e) {
        e.stopPropagation();
        e.preventDefault();
        copyMermaidToClipboard(preElement, copyBtn);
    };

    const exportBtn = document.createElement('button');
    exportBtn.className = 'mermaid-export-btn';
    exportBtn.title = 'Export as PNG';
    exportBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
    `;
    exportBtn.onclick = function (e) {
        e.stopPropagation();
        e.preventDefault();
        exportMermaidToPNG(preElement);
    };

    preElement.style.position = 'relative';
    preElement.appendChild(copyBtn);
    preElement.appendChild(exportBtn);
}

// Render the mermaid diagram SVG to a canvas (white background, 2x scale).
// Resolves with the canvas so it can be used for download or clipboard copy.
function renderMermaidToCanvas(preElement) {
    return new Promise(function (resolve, reject) {
        const svg = preElement.querySelector('svg');
        if (!svg) {
            reject(new Error('No diagram to render'));
            return;
        }

        try {
            // Clone the SVG to avoid modifying the displayed one
            const svgClone = svg.cloneNode(true);

            // Get SVG dimensions - prefer viewBox for accurate sizing
            const viewBox = svg.viewBox?.baseVal;
            let width, height;
            if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
                width = viewBox.width;
                height = viewBox.height;
            } else {
                const svgRect = svg.getBoundingClientRect();
                width = svgRect.width || svg.getAttribute('width') || 800;
                height = svgRect.height || svg.getAttribute('height') || 600;
            }

            // Set explicit dimensions and viewBox on clone for canvas rendering
            svgClone.setAttribute('width', width);
            svgClone.setAttribute('height', height);
            svgClone.setAttribute('viewBox', `0 0 ${width} ${height}`);

            // Ensure text elements have explicit fill color for proper canvas rendering
            const textElements = svgClone.querySelectorAll('text');
            textElements.forEach(el => {
                if (!el.getAttribute('fill')) {
                    el.setAttribute('fill', '#333');
                }
            });

            // Serialize SVG to string
            const serializer = new XMLSerializer();
            let svgString = serializer.serializeToString(svgClone);

            // Prepend XML declaration for proper encoding
            svgString = '<?xml version="1.0" encoding="UTF-8"?>\n' + svgString;

            // Encode SVG string to base64 data URI to avoid tainted canvas issues
            const svgBase64 = btoa(unescape(encodeURIComponent(svgString)));
            const dataUri = 'data:image/svg+xml;base64,' + svgBase64;

            // Create canvas and draw
            const canvas = document.createElement('canvas');
            const scale = 2; // 2x for retina quality
            canvas.width = width * scale;
            canvas.height = height * scale;
            const ctx = canvas.getContext('2d');
            ctx.scale(scale, scale);

            // Set white background
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);

            const img = new Image();
            // Set crossOrigin to anonymous to avoid tainting
            img.crossOrigin = 'anonymous';
            img.onload = function () {
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas);
            };
            img.onerror = function () {
                reject(new Error('Failed to render diagram image'));
            };
            img.src = dataUri;
        } catch (e) {
            reject(e);
        }
    });
}

// Export mermaid diagram as PNG (download)
async function exportMermaidToPNG(preElement) {
    let canvas;
    try {
        canvas = await renderMermaidToCanvas(preElement);
    } catch (e) {
        console.error('Mermaid export error:', e);
        showToast('Export failed: ' + (e.message || 'Unknown error'), true);
        return;
    }

    canvas.toBlob(function (blob) {
        if (!blob) {
            showToast('Failed to export diagram', true);
            return;
        }
        const downloadUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = 'mermaid-diagram-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(downloadUrl);
        showToast('Diagram exported as PNG', false);
    }, 'image/png');
}

// Copy the mermaid diagram image to the clipboard as PNG.
// Falls back to copying the SVG source as text when image clipboard is unavailable.
async function copyMermaidToClipboard(preElement, btn) {
    try {
        const canvas = await renderMermaidToCanvas(preElement);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Failed to encode PNG');

        if (navigator.clipboard && window.ClipboardItem) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            showToast('Diagram copied to clipboard', false);
            if (btn) {
                btn.classList.add('copied');
                setTimeout(() => btn.classList.remove('copied'), 1500);
            }
            return;
        }

        // Fallback: no image clipboard support, copy SVG source as text instead
        const svg = preElement.querySelector('svg');
        if (svg && navigator.clipboard) {
            await navigator.clipboard.writeText(new XMLSerializer().serializeToString(svg));
            showToast('Image clipboard not supported, copied SVG source as text', false);
            return;
        }

        throw new Error('Clipboard API not available in this browser');
    } catch (e) {
        console.error('Mermaid copy error:', e);
        showToast('Copy failed: ' + (e.message || 'Unknown error'), true);
    }
}

let ws = null;
let currentChat = null;   // name of the ACTIVE chat (null on the selection page)
let sessionId = null;
let reconnectAttempts = 0;
const maxReconnectAttempts = 10;
const reconnectBaseDelay = 1000;  // 1 second
const reconnectMaxDelay = 15000; // 15 seconds
let toastTimeout = null;
// The globals below are always the LIVE STATE of the active chat. When the
// user switches tabs, captureStreamToCtx() snapshots them into the outgoing
// chat context and restoreStreamFromCtx() re-injects the incoming one.
let isGenerating = false;
let lastUserMessage = '';
let lastUserFiles = null;
let lastUserMessageElement = null;  // DOM element of the last user message

// ===== Multi-chat workspace =====
// Every chat opened on this connection (tab) has its own context. The single
// #messages area always shows the active chat; background chats keep
// streaming on the server and their events keep appending to ctx.stream
// until the user switches back to them.
const openChats = {};  // chatName -> chatCtx

function newChatCtx(name) {
    return {
        name: name,
        generating: false,       // response stream in flight
        lastUserMessage: '',
        lastUserFiles: null,
        msgCount: 0,             // message count (for the clear badge)
        unread: 0,               // background completion counter
        draft: '',               // input draft while this chat is not active
        stream: null             // in-flight stream buffer (snapshot + background accumulation)
    };
}

function getChatCtx(name) {
    return name ? (openChats[name] || null) : null;
}

function saveTabState() {
    saveTabChat({ open: Object.keys(openChats), active: currentChat });
}

// Store chat configurations (name -> { hasKeepHook: boolean })
const chatConfigs = {};
// Chats already active in another tab of this session (name -> true), from /chats active_chats
let activeChatsMap = {};

// Scroll behavior is now handled by scroll-handler.js module

// ===== Screen wake lock (mobile: keep the screen on while any chat is generating) =====
// Uses the Screen Wake Lock API (iOS 16.4+ Safari, Android Chrome, ...).
// Any browser without support silently degrades (the promise rejects / the
// API is absent). The lock is automatically released by the OS when the page
// goes to background, so it is re-requested on visibilitychange.
let wakeLockSentinel = null;  // current WakeLockSentinel (null = not held)
let wakeLockHeld = false;     // true while at least one open chat is generating

async function requestWakeLock() {
    // Mobile only: the goal is to keep a phone's screen on during long
    // generations; on desktop the OS screen-off policy is usually desired.
    if (!isMobileDevice() || !('wakeLock' in navigator) || wakeLockSentinel) return;
    try {
        const sentinel = await navigator.wakeLock.request('screen');
        // State changed while the request was in flight (e.g. generation
        // finished and the lock was already dropped): release and ignore.
        if (!wakeLockHeld) { sentinel.release().catch(() => {}); return; }
        wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => {
            if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
        });
    } catch (e) {
        console.warn('Screen wake lock request failed:', e);
    }
}

// Acquire/release the wake lock to follow the generating state of all open
// chats (active or streaming in the background). Call after any change of
// ctx.generating.
function syncWakeLock() {
    const want = Object.keys(openChats).some(name => openChats[name].generating);
    if (want && !wakeLockHeld) {
        wakeLockHeld = true;
        if (document.visibilityState === 'visible') requestWakeLock();
    } else if (!want && wakeLockHeld) {
        wakeLockHeld = false;
        if (wakeLockSentinel) {
            wakeLockSentinel.release().catch(() => {});
            wakeLockSentinel = null;
        }
    }
}

// The OS releases the lock when the page is hidden; re-acquire when it comes
// back (only while a chat is still generating).
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeLockHeld && !wakeLockSentinel) {
        requestWakeLock();
    }
});

// Session ID storage key (localStorage - persistent across tabs and browser restarts)
const SESSION_ID_KEY = 'chat_agent_session_id';

// Last used chat storage key (localStorage - shared across tabs, persistent)
// Only updated when user explicitly selects a chat from the dropdown, not on auto-enter/refresh
const LAST_CHAT_KEY = 'chat_agent_last_chat';

// Per-tab chat storage key (sessionStorage - survives refresh, cleared on tab close)
// Used to restore the tab's current chat on refresh
const TAB_CHAT_KEY = 'chat_agent_tab_chat';

// Flag to distinguish between initial page load and user-initiated back-to-selection
let isInitialPageLoad = true;

// Guard against a reload loop when basic auth keeps failing (e.g. the user
// dismisses the login prompt): only auto-reload once per page load.
let authReloadAttempted = false;

// Flag: true when startChat() is called from init() auto-start, false when user explicitly clicks start
let isAutoStarting = false;

// WebUI title from /config (default 'Chat-Agent'), kept so the preview
// fallback can restore the tab title if the auto-enter doesn't happen.
let webuiTitle = 'Chat-Agent';

// Load last used chat from localStorage (shared across tabs, for new tabs only)
function loadLastChat() {
    try {
        return localStorage.getItem(LAST_CHAT_KEY);
    } catch (e) {
        console.error('Failed to load last chat:', e);
        return null;
    }
}

// Save last used chat to localStorage (only on explicit user selection)
function saveLastChat(chatName) {
    try {
        localStorage.setItem(LAST_CHAT_KEY, chatName);
        console.log('Last chat saved:', chatName);
    } catch (e) {
        console.error('Failed to save last chat:', e);
    }
}

// Load the tab layout from sessionStorage (survives refresh, cleared on tab
// close). Returns { open: [chatName...], active: chatName|null } or null.
// Legacy values (a plain chat name string) are upgraded to the new shape.
function loadTabChat() {
    try {
        const raw = sessionStorage.getItem(TAB_CHAT_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (data && typeof data === 'object' && Array.isArray(data.open)) {
            return { open: data.open, active: data.active || null };
        }
        if (typeof data === 'string' && data) {
            return { open: [data], active: data };
        }
        return null;
    } catch (e) {
        // Fall back to the legacy plain-string format
        try {
            const legacy = sessionStorage.getItem(TAB_CHAT_KEY);
            return legacy ? { open: [legacy], active: legacy } : null;
        } catch (e2) {
            console.error('Failed to load tab chat:', e);
            return null;
        }
    }
}

// Save the tab layout to sessionStorage. `state` is { open, active } or null.
function saveTabChat(state) {
    try {
        if (state) {
            sessionStorage.setItem(TAB_CHAT_KEY, JSON.stringify(state));
        } else {
            sessionStorage.removeItem(TAB_CHAT_KEY);
        }
        console.log('Tab layout saved:', state);
    } catch (e) {
        console.error('Failed to save tab layout:', e);
    }
}

// Update clear button count display
// Current message count of the active chat, shown on the header badge (mobile)
// and on the sidebar item (desktop, where the header is hidden)
let sidebarMsgCount = 0;

function updateClearBadge(count) {
    sidebarMsgCount = (count !== undefined && count !== null && count > 0) ? count : 0;

    const countEl = document.getElementById('clear-count');
    if (countEl) {
        if (count !== undefined && count !== null && count > 0) {
            countEl.textContent = `(${count})`;
            countEl.style.display = 'inline';
        } else {
            countEl.style.display = 'none';
        }
    }

    // Keep the sidebar count badge in sync (desktop)
    const badge = document.querySelector('.chat-item-count');
    if (badge) {
        if (sidebarMsgCount > 0) {
            badge.textContent = `(${sidebarMsgCount})`;
            badge.style.display = 'inline-flex';
        } else {
            badge.textContent = '';
            badge.style.display = 'none';
        }
    }
}

// Detect if device is mobile
function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
        (window.innerWidth <= 768);
}

// ===== Desktop sidebar: chat list rendering and switching =====

let sidebarChats = [];

// Render the desktop chat list sidebar (no-op on mobile, it is hidden by CSS)
// Sidebar collapse state (desktop only), persisted across reloads.
// When collapsed, the header banner is restored (mobile look).
let sidebarCollapsed = false;

function applySidebarCollapsed() {
    document.body.classList.toggle('sidebar-collapsed', sidebarCollapsed);
}

function toggleSidebar() {
    sidebarCollapsed = !sidebarCollapsed;
    try {
        localStorage.setItem('chatAgentSidebarCollapsed', sidebarCollapsed ? '1' : '0');
    } catch (e) { /* ignore */ }
    applySidebarCollapsed();
}

function renderChatSidebar(chats, activeChats) {
    sidebarChats = chats || [];
    activeChatsMap = activeChats || {};
    buildSidebarList();
}

// Build/refresh the sidebar list. The desktop header banner is hidden, so the
// keep/clear actions of the current chat are rendered on its sidebar item.
// Multi-chat state: every chat opened in this connection is highlighted, with
// a streaming spinner / unread dot and a close button.
function buildSidebarList() {
    const list = document.getElementById('chat-list');
    if (!list) return;
    list.innerHTML = '';
    for (const chatInfo of sidebarChats) {
        const chatName = chatInfo.name;
        // Chats open in THIS connection are not "locked" — the lock only
        // applies to chats opened in other browser tabs of the session.
        const locked = !!activeChatsMap[chatName] && !openChats[chatName];
        const isOpen = !!openChats[chatName];
        const isActive = chatName === currentChat && !locked;

        const item = document.createElement('div');
        item.className = 'chat-list-item'
            + (locked ? ' locked' : '')
            + (isOpen ? ' open' : '')
            + (isActive ? ' active' : '');
        item.dataset.chat = chatName;

        const label = document.createElement('span');
        label.className = 'chat-item-label';
        label.textContent = (locked ? '🔒 ' : '') + chatName;
        item.appendChild(label);

        // Live status of an open chat: streaming spinner or unread dot
        if (isOpen && !locked) {
            const ctx = openChats[chatName];
            if (ctx.generating) {
                const spin = document.createElement('span');
                spin.className = 'chat-item-status';
                spin.textContent = '⏳';
                item.appendChild(spin);
            } else if (ctx.unread > 0) {
                const dot = document.createElement('span');
                dot.className = 'chat-item-unread';
                item.appendChild(dot);
            }
        }

        const actions = document.createElement('span');
        actions.className = 'chat-item-actions';
        if (isActive) {
            if (chatConfigs[chatName] && chatConfigs[chatName].hasKeepHook) {
                const keepBtn = document.createElement('button');
                keepBtn.className = 'chat-item-btn';
                keepBtn.textContent = '💾';
                keepBtn.title = 'Execute Keep Hook';
                keepBtn.onclick = (e) => { e.stopPropagation(); keepSession(); };
                actions.appendChild(keepBtn);
            }
            const clearBtn = document.createElement('button');
            clearBtn.className = 'chat-item-btn';
            clearBtn.textContent = '🗑️';
            clearBtn.title = 'Clear conversation';
            clearBtn.onclick = (e) => { e.stopPropagation(); showClearModal(); };
            actions.appendChild(clearBtn);
            // Context message count (kept in sync by updateClearBadge)
            const countBadge = document.createElement('span');
            countBadge.className = 'chat-item-count';
            countBadge.textContent = sidebarMsgCount > 0 ? `(${sidebarMsgCount})` : '';
            countBadge.style.display = sidebarMsgCount > 0 ? 'inline-flex' : 'none';
            actions.appendChild(countBadge);
        }
        if (actions.childNodes.length > 0) {
            item.appendChild(actions);
        }

        if (locked) {
            item.title = 'Already open in another tab of this session';
        } else {
            item.addEventListener('click', () => switchChatFromSidebar(chatName));
        }
        list.appendChild(item);
    }
}

// Refresh the sidebar (active highlight + keep/clear buttons follow the current chat)
function updateSidebarActive() {
    if (sidebarChats.length > 0) {
        buildSidebarList();
    }
}

// Switch to another chat from the sidebar (desktop). Every chat opened on
// this connection stays attached and keeps streaming in the background, so
// switching is a local view swap (plus a select_chat for a not-yet-open chat).
async function switchChatFromSidebar(chatName) {
    if (!chatConfigs[chatName] || (activeChatsMap[chatName] && !openChats[chatName])) return;
    if (chatName === currentChat) {
        const input = document.getElementById('message-input');
        if (input && !isGenerating) input.focus();
        return;
    }

    // Already open as a tab: just switch the view (server chat stays attached)
    if (openChats[chatName]) {
        await switchToChat(chatName);
        return;
    }

    if (currentChat === null) {
        // Entering chat from the placeholder page: swap panels like startChat
        document.getElementById('login-panel').style.display = 'none';
        const chatPanel = document.getElementById('chat-panel');
        const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        chatPanel.style.height = vh + 'px';
        chatPanel.style.display = 'flex';
    }

    await enterChat(chatName);
}

// Load session ID from localStorage
function loadSessionId() {
    try {
        return localStorage.getItem(SESSION_ID_KEY);
    } catch (e) {
        console.error('Failed to load session ID:', e);
        return null;
    }
}

// Save session ID to localStorage
function saveSessionId(id) {
    try {
        localStorage.setItem(SESSION_ID_KEY, id);
        console.log('Session ID saved:', id);
    } catch (e) {
        console.error('Failed to save session ID:', e);
    }
}

// Clear session ID from localStorage
function clearSessionId() {
    try {
        localStorage.removeItem(SESSION_ID_KEY);
    } catch (e) {
        console.error('Failed to clear session ID:', e);
    }
}

// Image preview functions are now in image-preview.js module
// Access via window.showImagePreviewFromHistory, window.showImagePreviewWithIndex, etc.

// Input history management is now in input-history.js module
// Access via window.InputHistory

// Track tool calls for streaming updates
// index -> { name, argsElement, argsText, complete }
let toolCalls = {};

// Track pending approval requests (of the approval currently shown in the modal)
let pendingApprovals = {};
let currentApprovalId = null;
let currentApprovalChat = null;
// Queue of approval requests: several chats can request approvals concurrently,
// the global modal walks the queue one entry at a time.
let approvalQueue = [];

// File upload functions are now in file-upload.js module
// Access via window.FileUploadHandler

// Message history is now handled by message-history.js module
// Access via window.MessageHistory

async function init() {
    // Load input history from localStorage
    window.InputHistory.loadHistory();

    // Initialize quick phrases
    window.QuickPhrases.init();

    // Restore sidebar collapsed state (desktop)
    try {
        sidebarCollapsed = localStorage.getItem('chatAgentSidebarCollapsed') === '1';
    } catch (e) { /* ignore */ }
    applySidebarCollapsed();
    const collapseBtn = document.getElementById('collapse-sidebar-btn');
    if (collapseBtn) collapseBtn.onclick = toggleSidebar;
    const expandBtn = document.getElementById('expand-sidebar-btn');
    if (expandBtn) expandBtn.onclick = toggleSidebar;

    // Load webui config from server
    try {
        const configResponse = await fetch('/config');
        const configData = await configResponse.json();
        const appTitle = configData.webui?.title || 'Chat-Agent';
        webuiTitle = appTitle;
        document.getElementById('login-header').textContent = '🤖 ' + appTitle;
        // During the pre-paint preview the header/title already show the
        // restored chat name; don't clobber them with the app title here
        // (that would flash "🤖 AppTitle" before startChat() rewrites it).
        if (!window.__autoEnterChat) {
            document.title = appTitle;
            document.getElementById('agent-header').textContent = '🤖 ' + appTitle;
        }
    } catch (e) {
        console.error('Failed to load webui config:', e);
    }

    try {
        // Load session ID for passing to /chats endpoint
        const currentSessionId = loadSessionId();
        const chatsUrl = currentSessionId
            ? '/chats?session_id=' + encodeURIComponent(currentSessionId)
            : '/chats';

        const response = await fetch(chatsUrl);
        // Basic auth expired: fetch() gets a bare 401 and the browser won't
        // retry it with fresh credentials. Reload so the navigation request
        // triggers the login prompt; after login the reload succeeds.
        if (response.status === 401) {
            if (!authReloadAttempted) {
                authReloadAttempted = true;
                console.warn('Unauthorized loading chats; reloading to trigger login');
                location.reload();
            } else {
                setStatus('登录已过期，请重新登录后刷新页面', true);
            }
            return;
        }
        if (!response.ok) {
            throw new Error('Failed to load chats: HTTP ' + response.status);
        }
        const data = await response.json();
        const select = document.getElementById('chat-select');
        // Clear existing options to prevent duplicates when re-initializing
        select.innerHTML = '';

        // Clear chat configs
        Object.keys(chatConfigs).forEach(key => delete chatConfigs[key]);

        // Get active chats from server (chats already open in other tabs)
        const activeChats = data.active_chats || {};

        // Determine which chat to auto-select
        let chatToSelect = null;

        // Priority 1: Tab layout from sessionStorage (survives refresh)
        // This keeps the tab stable when refreshing while multiple tabs are open.
        // `chatsToOpen` holds all chats that should be restored as tabs.
        let chatsToOpen = [];
        const tabChat = loadTabChat();
        if (tabChat && tabChat.open && tabChat.open.length > 0) {
            chatsToOpen = tabChat.open.filter(name =>
                data.chats.some(c => c.name === name) && !activeChats[name]);
            if (chatsToOpen.length > 0) {
                // Show the active chat first; fall back to the last opened one
                chatToSelect = chatsToOpen.includes(tabChat.active) ? tabChat.active : chatsToOpen[chatsToOpen.length - 1];
                console.log('Will restore tab layout:', chatToSelect, chatsToOpen);
            } else {
                console.log('No restorable tab chats (all locked by other tabs)');
            }
        }

        // Priority 2: Last used chat from localStorage (for new tabs/windows)
        // BUT skip if it's already active in another tab
        if (!chatToSelect) {
            const lastUsedChat = loadLastChat();
            if (lastUsedChat && data.chats.some(c => c.name === lastUsedChat)) {
                if (!activeChats[lastUsedChat]) {
                    chatToSelect = lastUsedChat;
                    console.log('Will select last used chat:', chatToSelect);
                } else {
                    console.log('Last used chat is already active in another tab, skipping:', lastUsedChat);
                }
            }
        }

        // Build the option list and store chat configs
        for (const chatInfo of data.chats) {
            const chatName = chatInfo.name;
            const option = document.createElement('option');
            option.value = chatName;

            // If chat is already active in another tab, disable it and add
            // indicator (chats open in this tab are not locked)
            if (activeChats[chatName] && !openChats[chatName]) {
                option.textContent = '🔒 ' + chatName + ' (已在其他标签页打开)';
                option.disabled = true;
                option.style.color = '#999';
            } else {
                // ● marks the current chat; ⏳ marks an open chat generating
                const ctx = openChats[chatName];
                const mark = chatName === currentChat ? '● ' : (ctx && ctx.generating ? '⏳ ' : '');
                option.textContent = mark + chatName;
            }

            select.appendChild(option);

            // Store chat configuration
            chatConfigs[chatName] = {
                hasKeepHook: chatInfo.has_keep_hook || false
            };

            // Select the determined chat
            if (chatToSelect && chatName === chatToSelect) {
                option.selected = true;
            }
        }

        // If no chat was auto-selected (no tab/last chat, or all are active),
        // mark the server's default_chat as selected in the dropdown
        if (!chatToSelect && data.default_chat) {
            for (let i = 0; i < select.options.length; i++) {
                if (select.options[i].value === data.default_chat && !select.options[i].disabled) {
                    select.options[i].selected = true;
                    break;
                }
            }
        }

        // Render the desktop sidebar chat list
        renderChatSidebar(data.chats, activeChats);

        // Auto-start chat on initial page load:
        // Only auto-enter if there's a saved chat to restore (tab chat / last used)
        if (isInitialPageLoad && chatToSelect) {
            isAutoStarting = true;
            startChat();
            // Other chats of the saved layout are NOT re-attached in the
            // background: their in-flight streams died with the previous
            // connection, and idle chats are only kept open while generating.
            isAutoStarting = false;
        }

        // Mark initial load as complete (subsequent backToChatSelection won't auto-start)
        isInitialPageLoad = false;
    } catch (e) {
        console.error('Failed to load chats:', e);
    } finally {
        // End the pre-paint preview (see index.html): if the auto-enter went
        // through, startChat() already set the panels' inline styles; if the
        // chat no longer exists / is locked / the fetch failed, removing the
        // class simply reveals the selection page by default CSS.
        document.documentElement.classList.remove('auto-enter');
        if (window.__autoEnterChat) {
            window.__autoEnterChat = null;
            // Preview never became an entered chat: restore the app title on
            // the tab (the preview had set it to the chat name).
            if (!currentChat) {
                document.title = webuiTitle;
            }
        }
    }
}

async function startChat() {
    const chatName = document.getElementById('chat-select').value;
    if (!chatName) {
        alert('Please select a chat');
        return;
    }
    document.getElementById('login-header').textContent = chatName;
    document.getElementById('login-panel').style.display = 'none';

    // Ensure chat-panel has correct height before displaying (fixes PWA input-area hidden issue)
    const chatPanel = document.getElementById('chat-panel');
    if (chatPanel) {
        const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        chatPanel.style.height = vh + 'px';
    }
    document.getElementById('chat-panel').style.display = 'flex';

    await enterChat(chatName);
}

// Update header/keep button/title for the given chat (shared by enter/switch).
function applyChatHeader(chatName) {
    document.title = chatName;
    const agentHeader = document.getElementById('agent-header');
    const chatNameText = agentHeader ? agentHeader.querySelector('.chat-name-text') : null;
    if (chatNameText) {
        chatNameText.textContent = '💬 ' + chatName;
    } else if (agentHeader) {
        agentHeader.textContent = '💬 ' + chatName;
    }
    const keepBtn = document.getElementById('keep-btn');
    if (keepBtn) {
        const chatConfig = chatConfigs[chatName];
        keepBtn.style.display = (chatConfig && chatConfig.hasKeepHook) ? 'inline-block' : 'none';
    }
}

// Reset the shared messages/input area before rendering another chat.
function resetChatArea() {
    const messages = document.getElementById('messages');
    if (messages) messages.innerHTML = '';
    if (window.ScrollHandler) {
        window.ScrollHandler.reset();
        window.ScrollHandler.setUserScrolling(false);
    }
    if (window.InputHistory) window.InputHistory.resetHistoryNavigation();
    updateClearBadge(0);
}

// Open a chat as a NEW tab: create its context, attach it to this connection
// via select_chat (the server keeps every attached chat alive, so previously
// opened tabs keep streaming) and — unless activate:false — switch the view
// to it. activate:false is used when restoring several tabs at once: only
// the primary chat takes over the view, the rest are attached in the
// background.
async function enterChat(chatName, opts) {
    const activate = !opts || opts.activate !== false;

    let alreadyOpen = !!openChats[chatName];
    if (!alreadyOpen) {
        const ctx = newChatCtx(chatName);
        openChats[chatName] = ctx;
    }
    if (alreadyOpen && activate) {
        await switchToChat(chatName);
        return;
    }

    if (activate) {
        // Capture the outgoing chat's in-flight stream (if any) before the
        // view switches, so its partial response survives the switch.
        captureActiveChat();

        currentChat = chatName;
        window.MessageHistory.setCurrentChat(chatName);
        saveTabState();

        // Only save last used chat (localStorage) on explicit user selection, not auto-start
        if (!isAutoStarting) {
            saveLastChat(chatName);
        }

        // Reset live (active chat) state
        isGenerating = false;
        lastUserMessage = '';
        lastUserFiles = null;
        lastUserMessageElement = null;
        toolCalls = {};
        updateSendButton();

        // Reset the shared input: it may still hold the outgoing chat's draft
        // (already captured into its ctx) and be disabled if that chat was
        // generating. The new chat starts with an empty, enabled input.
        const input = document.getElementById('message-input');
        if (input) {
            input.value = '';
            input.disabled = false;
        }

        applyChatHeader(chatName);
        resetChatArea();

        // Load message history from storage (IndexedDB or localStorage);
        // a stale render (fast switch) is dropped internally.
        await loadMessageHistory(chatName);
        // Replay terminal events captured while the load was in flight.
        replayDeferredTerminals();
    } else {
        saveTabState();
    }

    // Load base session ID from localStorage if not already set
    if (!sessionId) {
        sessionId = loadSessionId();
    }

    if (activate) {
        // Initialize scroll detection for auto-scroll behavior
        initScrollDetection();
    }

    // Attach the chat to this connection (or establish the connection first;
    // a connecting socket will select every open chat in onopen)
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'select_chat', payload: { chat_name: chatName } }));
    } else {
        connectWebSocket();
    }

    renderTabs();
    updateSidebarActive();
}

// Snapshot the live (in-flight) state of the currently active chat into its
// context and reset the shared globals. Must be called before the view
// changes to another chat, so the outgoing chat's partial response can be
// re-injected when the user comes back.
function captureActiveChat() {
    const outgoing = getChatCtx(currentChat);
    if (outgoing) {
        const input = document.getElementById('message-input');
        outgoing.draft = input ? input.value : '';
        captureStreamToCtx(outgoing);
        // Open-chat policy: a chat stays attached (keeps streaming in the
        // background) only while it is generating. Leaving an idle chat
        // deselects it directly.
        if (!outgoing.generating) {
            deselectChat(outgoing.name);
        }
    }
    lastUserMessageElement = null;
}

// Switch the view to an ALREADY OPEN chat. The server-side chat stays
// attached (background streaming continues); locally we capture the outgoing
// chat's in-flight stream, re-render the incoming chat from local history and
// re-inject its in-flight content if it is still generating.
async function switchToChat(chatName) {
    const incoming = getChatCtx(chatName);
    if (!incoming || chatName === currentChat) return;

    // 1) Capture the active chat's live state into its context
    captureActiveChat();

    // 2) Point the view + persistence at the incoming chat
    currentChat = chatName;
    incoming.unread = 0;
    saveTabState();
    window.MessageHistory.setCurrentChat(chatName);
    applyChatHeader(chatName);
    resetChatArea();

    // 3) Restore the incoming chat's live state
    isGenerating = incoming.generating;
    lastUserMessage = incoming.lastUserMessage || '';
    lastUserFiles = incoming.lastUserFiles || null;
    updateSendButton();
    const input = document.getElementById('message-input');
    if (input) {
        input.value = incoming.draft || '';
        input.disabled = incoming.generating;
    }

    // 4) Re-render history, then re-inject in-flight content (if any).
    //    A stale render (switched away again while the load was in flight)
    //    is dropped, and so is the stream re-injection below it.
    if (await loadMessageHistory(chatName)) {
        if (incoming.generating && incoming.stream) {
            restoreStreamFromCtx(incoming);
        }
    }
    // Replay terminal events captured while the load was in flight; they now
    // route to the correct active/background path.
    replayDeferredTerminals();

    // 5) Re-activate on the server so message_count/badge is refreshed
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'select_chat', payload: { chat_name: chatName } }));
    }

    renderTabs();
    updateSidebarActive();
}

// Deselect a chat on the server (stops any in-flight stream) and drop its
// local context.
function deselectChat(chatName) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'deselect_chat', payload: { chat_name: chatName } }));
    }
    const ctx = openChats[chatName];
    if (ctx) {
        ctx.generating = false;
        ctx.stream = null;
        syncWakeLock();
    }
    delete openChats[chatName];
    saveTabState();
    renderTabs();
}

// Refresh the sidebar: multi-chat state (which chats are open, which are
// streaming / have unread results) is shown on the sidebar items.
function renderTabs() {
    updateSidebarActive();
}

// Snapshot the active chat's in-flight stream state into ctx, then reset the
// stream globals (the #messages DOM is cleared on switch, so element
// references are dropped with it).
function captureStreamToCtx(ctx) {
    ctx.generating = isGenerating;
    ctx.lastUserMessage = lastUserMessage;
    ctx.lastUserFiles = lastUserFiles;
    if (isGenerating) {
        ctx.stream = {
            currentChunk: currentChunk,
            currentThinkingChunk: currentThinkingChunk,
            currentAssistantMessage: currentAssistantMessage,
            currentThinkingMessage: currentThinkingMessage,
            currentContentType: currentContentType,
            toolCalls: toolCalls
        };
    } else {
        ctx.stream = null;
    }
    thinkingBlock = null;
    responseBlock = null;
    currentChunk = '';
    currentThinkingChunk = '';
    currentAssistantMessage = '';
    currentThinkingMessage = '';
    currentContentType = '';
    chunkElement = null;
    thinkingElement = null;
    compressionHintElement = null;
    thinkingRenderPending = false;
    responseRenderPending = false;
    toolCalls = {};
    segmentPersisted = false;
}

// Re-inject the in-flight stream captured by captureStreamToCtx. The
// accumulated text is replayed as a fresh first chunk of each block, so
// subsequent live chunks keep appending to the same block.
function restoreStreamFromCtx(ctx) {
    const st = ctx.stream;
    ctx.stream = null;
    ctx.heldFinal = false;
    if (!st) return;
    if (st.currentThinkingChunk) {
        displayChunk(st.currentThinkingChunk, true, false, 'thinking');
    }
    if (st.currentChunk) {
        displayChunk(st.currentChunk, true, false, 'response');
    }
    Object.keys(st.toolCalls || {}).forEach(function (idx) {
        const tc = st.toolCalls[idx];
        displayToolCall(tc.name, tc.argsText, idx, true);
    });
    scrollToBottom(true);
}

// Header banner click: back to chat selection on mobile only.
// On desktop the sidebar is the single switching entry, so the banner is static.
function headerBack() {
    // Mobile: banner chat name goes back to selection.
    // Desktop with the sidebar collapsed: same behavior (banner is the only entry).
    if (isMobileDevice() || sidebarCollapsed) {
        backToChatSelection();
    }
}

// Navigate back to chat selection page
function backToChatSelection() {
    // Detach ALL open chats from the server connection (stops in-flight streams)
    if (ws && ws.readyState === WebSocket.OPEN) {
        for (const name of Object.keys(openChats)) {
            ws.send(JSON.stringify({ type: 'deselect_chat', payload: { chat_name: name } }));
        }
    }
    Object.keys(openChats).forEach(function (k) { delete openChats[k]; });
    deferredTerminals = [];
    renderTabs();
    syncWakeLock();

    // Clear current chat state (but keep session ID and WebSocket connection)
    currentChat = null;

    // Clear the tab layout so next refresh shows selection page
    saveTabChat(null);

    // Clear messages display
    const messagesContainer = document.getElementById('messages');
    if (messagesContainer) {
        messagesContainer.innerHTML = '';
    }
    // 清空后无 scroll 事件，重置滚动状态以隐藏"一键到底"按钮
    if (window.ScrollHandler) window.ScrollHandler.reset();

    // Reset input area
    const input = document.getElementById('message-input');
    if (input) {
        input.value = '';
        input.disabled = false;
    }

    // Hide chat panel and show login panel
    document.getElementById('chat-panel').style.display = 'none';
    document.getElementById('login-panel').style.display = 'flex';

    // Reset headers and page title
    // login-header after startChat() contains just the chat name (no emoji prefix).
    // The original app title is stored on the agent-header's chat-name-text span.
    const agentHeaderEl = document.getElementById('agent-header');
    const chatNameSpan = agentHeaderEl ? agentHeaderEl.querySelector('.chat-name-text') : null;
    let appTitle = 'Chat-Agent';
    if (chatNameSpan && chatNameSpan.textContent) {
        // Extract original title from "💬 chatName" or "🤖 Title" format
        appTitle = chatNameSpan.textContent.replace(/^[💬🤖] /, '');
    }
    document.title = appTitle;
    document.getElementById('login-header').textContent = '🤖 ' + appTitle;

    // Reset agent header to default
    const chatNameText = agentHeaderEl ? agentHeaderEl.querySelector('.chat-name-text') : null;
    if (chatNameText) {
        chatNameText.textContent = '🤖 ' + appTitle;
    } else if (agentHeaderEl) {
        agentHeaderEl.textContent = '🤖 ' + appTitle;
    }

    // Reset clear badge
    updateClearBadge(0);

    // Reset send button
    isGenerating = false;
    updateSendButton();

    // Hide keep button (will be shown again when selecting a chat with keep hook)
    const keepBtn = document.getElementById('keep-btn');
    if (keepBtn) {
        keepBtn.style.display = 'none';
    }

    // Hide regenerate button and reset state
    removeRegenerateFromLastMessage();
    lastUserMessage = '';
    lastUserFiles = null;
    lastUserMessageElement = null;

    // Re-init to reload chat list (keep WebSocket connection alive)
    init();
}

// View generation token: history rendering is async (IndexedDB read), so a
// fast A→B→A switch could let the stale B render fire after the A view is up
// and clobber it (mixed or "missing" messages, wrong last-user state). Every
// view load bumps the token; the render step bails out when it is stale.
let viewToken = 0;

// Set while the active view's history load is in flight. Live chunk/tool
// events of the active chat are buffered into its ctx.stream (replayed by
// the post-render restore) so stored history and in-flight content keep
// their stored → live order, and terminal events are deferred until after
// the render + replay.
let pendingViewLoad = false;
let deferredTerminals = [];

// Replay terminal events captured while a history load was in flight; they
// now route to the correct active/background path.
function replayDeferredTerminals() {
    const deferred = deferredTerminals;
    deferredTerminals = [];
    for (const [type, payload] of deferred) {
        handleMessage({ type: type, payload: payload });
    }
}

// Release the final-content buffer a chat held while a (superseded) view
// load was in flight: the chat is in the background again, so the held
// buffer can no longer be replayed in its view (the content is already
// saved to storage).
function releaseHeldFinal(chatName) {
    const ctx = openChats[chatName];
    if (ctx && ctx.heldFinal) {
        ctx.heldFinal = false;
        ctx.stream = null;
        ctx.generating = false;
        ctx.unread++;
        renderTabs();
        syncWakeLock();
    }
}

// Load and display the history of expectedChat. Returns false when the render
// was dropped as stale (the view moved on while the load was in flight).
async function loadMessageHistory(expectedChat) {
    const token = ++viewToken;
    pendingViewLoad = true;

    const history = await window.MessageHistory.loadHistory();

    // Superseded by a newer view load; the newer one manages the flag.
    if (token !== viewToken) return false;

    // The user switched away while this load was in flight: drop the stale
    // render instead of clobbering the current view, and release the held
    // final buffer of the (now background) chat.
    if (currentChat !== expectedChat) {
        releaseHeldFinal(expectedChat);
        pendingViewLoad = false;
        return false;
    }
    pendingViewLoad = false;

    // Update badge with locally loaded message count (will be refined by server's chat_selected)
    updateClearBadge(history.length);

    history.forEach((msg, msgIndex) => {
        if (msg.type === 'user') {
            // Check if message has files
            if (msg.files && msg.files.length > 0) {
                // Skip messages marked as unavailable (fallback mode)
                const hasUnavailableFiles = msg.files.some(img => img.unavailable);
                if (hasUnavailableFiles) {
                    displayStoredMessage(msg.content || '📎 Image(s) attached (not available in this session)', 'user');
                } else {
                    displayUserMessageWithFiles(msg.content || '', msg.files, msgIndex);
                }
            } else {
                displayStoredMessage(msg.content, 'user');
            }
        } else if (msg.type === 'assistant') {
            // Check if this message has separate thinking content
            if (msg.thinking && msg.thinking.trim()) {
                displayStoredThinkingAndResponse(msg.thinking, msg.content);
            } else {
                displayStoredMessage(msg.content, 'assistant');
            }
        } else if (msg.type === 'tool_call' && msg.toolData) {
            displayStoredToolCall(msg.toolData);
        }
    });

    // Add regenerate button to the last user message after loading
    if (lastUserMessageElement && (lastUserMessage || (lastUserFiles && lastUserFiles.length > 0))) {
        addRegenerateButton(lastUserMessageElement);
    }

    // Scroll to bottom after loading history
    scrollToBottom(true);
    return true;
}

// Display stored thinking and response message
function displayStoredThinkingAndResponse(thinkingContent, responseContent) {
    // Display thinking message if exists — 纯 markdown，不处理公式、不处理绘图、不处理copy
    if (thinkingContent && thinkingContent.trim()) {
        const div = document.createElement('div');
        div.className = 'message assistant thinking-message';
        div.innerHTML = `
            <div class="thinking-header">
                <span class="thinking-icon">💭</span>
                <span class="thinking-title">Thinking</span>
                <button class="thinking-expand-btn" onclick="toggleThinkingExpand(this)" title="Expand thinking">Expand ▾</button>
            </div>
            <div class="thinking-content thinking-collapsed markdown-body"></div>
        `;
        const thinkingDiv = div.querySelector('.thinking-content');
        // Store original markdown content
        thinkingDiv.dataset.originalContent = thinkingContent.trim();
        try {
            thinkingDiv.innerHTML = thinkingMarked.parse(thinkingContent.trim());
        } catch (e) {
            console.error('Markdown parsing error for thinking:', e);
            thinkingDiv.textContent = thinkingContent.trim();
        }
        document.getElementById('messages').appendChild(div);
        scrollThinkingContentToBottom(thinkingDiv);
        // thinking content: no code copy buttons, no mermaid rendering
    }

    // Display response message if exists
    if (responseContent && responseContent.trim()) {
        const div = document.createElement('div');
        div.className = 'message assistant response-message';
        div.innerHTML = `
            <div class="response-content markdown-body"></div>
            <div class="message-footer">
                <button class="copy-btn" onclick="copyResponseMessage(this)" title="Copy response content">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    <span class="copy-text">Copy</span>
                </button>
            </div>
        `;
        const responseDiv = div.querySelector('.response-content');
        // Store original markdown content for copying
        responseDiv.dataset.originalContent = responseContent.trim();
        try {
            responseDiv.innerHTML = marked.parse(responseContent.trim());
        } catch (e) {
            console.error('Markdown parsing error for response:', e);
            responseDiv.textContent = responseContent.trim();
        }
        document.getElementById('messages').appendChild(div);
        addCopyButtonsToCodeBlocks(div);
        renderMermaidDiagrams(div);
    }
}

// Display a stored user message
function displayStoredMessage(content, type) {
    const div = document.createElement('div');
    // For assistant messages, add 'response-message' class for consistent styling
    div.className = 'message ' + type + (type === 'assistant' ? ' response-message' : '');

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content' + (type === 'assistant' ? ' markdown-body' : '');

    if (type === 'assistant') {
        // Store original markdown content for copying
        contentDiv.dataset.originalContent = content;
        try {
            contentDiv.innerHTML = marked.parse(content);
        } catch (e) {
            console.error('Markdown parsing error:', e);
            contentDiv.textContent = content;
        }
    } else {
        contentDiv.textContent = content;
    }

    div.appendChild(contentDiv);

    // Add footer with copy button for both user and assistant messages
    if (type === 'assistant' || type === 'user') {
        const footer = document.createElement('div');
        footer.className = 'message-footer';
        const copyFunction = type === 'assistant' ? 'copyMessage' : 'copyUserMessage';
        footer.innerHTML = `
            <button class="copy-btn" onclick="${copyFunction}(this)" title="Copy message">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                <span class="copy-text">Copy</span>
            </button>
        `;
        div.appendChild(footer);
    }

    document.getElementById('messages').appendChild(div);

    // Track last user message and add regenerate button
    if (type === 'user') {
        removeRegenerateFromLastMessage();
        lastUserMessageElement = div;
        // Save last user message content for regenerate
        lastUserMessage = content;
        lastUserFiles = null;
        // Note: regenerate button will be added after response completes or on error
    }

    // Add copy buttons to code blocks
    addCopyButtonsToCodeBlocks(div);
    if (type === 'assistant') {
        renderMermaidDiagrams(div);
    }
}

// Display a stored tool call
function displayStoredToolCall(toolData) {
    const { name, arguments: args } = toolData;

    const div = document.createElement('div');
    div.className = 'message tool-call';
    div.id = 'tool-call-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

    // Mark as complete
    div.innerHTML = `
        <div class="tool-call-content">
            <span class="tool-icon">🔧</span>
            <span class="tool-name">${escapeHtml(name)}</span>
        </div>
        <div class="tool-args">
            <pre><code class="language-json">${escapeHtml(args)}</code></pre>
        </div>
        <div class="tool-complete">✓ Complete</div>
    `;

    document.getElementById('messages').appendChild(div);
    // Don't auto-scroll when loading history
}

function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let wsUrl = protocol + '//' + window.location.host + '/ws';

    // Use shared session ID so tabs share the same chat history/persistence
    if (!sessionId) {
        sessionId = loadSessionId();
    }
    // If still no session ID, let the server generate one (don't pass one)
    if (sessionId) {
        wsUrl += '?session_id=' + encodeURIComponent(sessionId);
    }

    // Guard: don't create a second socket while one is already opening/open
    // (enterChat for several restored tabs all funnel through here).
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
    }

    ws = new WebSocket(wsUrl);

    ws.onopen = function () {
        console.log('WebSocket connected');
        reconnectAttempts = 0;
        closeStatus(); // Close any existing status when connected

        // Re-enable input if it was disabled during disconnection
        // Only if we're not currently in the middle of AI generation
        // (the generation state may have been lost during disconnect)
        const input = document.getElementById('message-input');
        if (input && input.disabled && !isGenerating) {
            input.disabled = false;
        }

        // (Re)attach the active chat and any open chat still generating;
        // idle chats are not re-attached (open-chat policy: attached only
        // while generating, or the current view).
        for (const name of Object.keys(openChats)) {
            if (name === currentChat || openChats[name].generating) {
                ws.send(JSON.stringify({ type: 'select_chat', payload: { chat_name: name } }));
            }
        }
    };

    ws.onmessage = function (event) {
        try {
            const msg = JSON.parse(event.data);

            // Handle session_init message
            if (msg.type === 'session_init') {
                const newSessionId = msg.payload.session_id;
                if (newSessionId && newSessionId !== sessionId) {
                    sessionId = newSessionId;
                    saveSessionId(sessionId);
                    console.log('Received new session ID:', sessionId);
                }
            }

            handleMessage(msg);
        } catch (e) {
            console.error('Failed to parse message:', e);
        }
    };

    ws.onclose = function () {
        console.log('WebSocket disconnected');

        // In-flight streams are dead with the connection (the server cancels
        // them on disconnect): drop their state so inputs are re-enabled and
        // stale spinner badges disappear.
        for (const name of Object.keys(openChats)) {
            const ctx = openChats[name];
            if (ctx.generating) {
                ctx.generating = false;
                ctx.stream = null;
                ctx.heldFinal = false;
            }
        }
        deferredTerminals = [];
        isGenerating = false;
        updateSendButton();
        renderTabs();
        syncWakeLock();

        // Disable input while disconnected
        const input = document.getElementById('message-input');
        if (input) {
            input.disabled = true;
        }
        if (reconnectAttempts < maxReconnectAttempts) {
            // Exponential backoff: 1s, 2s, 4s, 8s, 15s, 15s...
            const delay = Math.min(reconnectBaseDelay * Math.pow(2, reconnectAttempts), reconnectMaxDelay);
            const attemptNum = reconnectAttempts + 1;
            console.log(`Reconnecting in ${delay}ms (attempt ${attemptNum}/${maxReconnectAttempts})`);
            // Only show the reconnecting toast starting from the 3rd attempt:
            // the first two quick retries (e.g. after laptop sleep/wake)
            // succeed silently, so the user never sees the toast at all.
            if (reconnectAttempts > 1) {
                setStatus(`Reconnecting... (${attemptNum}/${maxReconnectAttempts})`, false);
            }
            reconnectAttempts++;
            setTimeout(connectWebSocket, delay);
        } else {
            setStatus('Unable to reconnect. Please refresh the page.', true);
            // Re-enable input so user can at least copy their drafted text before refreshing
            const input = document.getElementById('message-input');
            if (input) {
                input.disabled = false;
            }
        }
    };

    ws.onerror = function (error) {
        console.error('WebSocket error:', error);
    };
}

// Route an event to its chat:
// - no chat_name (legacy server): event goes to the active chat view;
// - chat_name present: it must match a known chat (active or open in the
//   background), otherwise the event is DROPPED (e.g. a stale event for a
//   closed chat) so it can never leak into the current view.
function routeEvent(payload) {
    const cn = (payload && payload.chat_name) || currentChat;
    if (!cn) return { name: null, background: false };
    if (cn === currentChat) return { name: cn, background: false };
    // Unknown/closed chat: drop the event (e.g. a 'stopped'/'error' that
    // arrives after the chat was deselected) so it can never leak into the
    // current view or touch its state.
    if (!openChats[cn]) return { name: null, background: false };
    return { name: cn, background: true };
}

// In-flight stream buffer of a background chat. captureStreamToCtx snapshots
// the chat into ctx.stream when the user leaves it; every later chunk / tool
// call of that chat keeps appending to the SAME buffer, so switching back
// re-injects the full accumulated content without gaps.
function backgroundStream(ctx) {
    if (!ctx.stream) {
        ctx.stream = {
            currentChunk: '',
            currentThinkingChunk: '',
            currentAssistantMessage: '',
            currentThinkingMessage: '',
            currentContentType: '',
            toolCalls: {}
        };
    }
    return ctx.stream;
}

// Merge streaming tool-call arguments (backend sends accumulated updates).
function mergeStreamArgs(prev, next) {
    if (!prev) return next || '';
    return (next || '').startsWith(prev) ? next : prev + (next || '');
}

// Persist a message to local history for a (background) chat: the
// MessageHistory module is keyed by its current-chat pointer, so it is
// temporarily switched to the target chat.
function saveToChatHistory(chatName, message, type, toolData, thinkingContent) {
    const prev = window.MessageHistory.getCurrentChat();
    window.MessageHistory.setCurrentChat(chatName);
    try {
        window.MessageHistory.saveMessage(message, type, toolData, thinkingContent, null);
    } finally {
        window.MessageHistory.setCurrentChat(prev);
    }
}

// Persist one background segment (thinking + response) to the chat's local
// history, so a round keeps every piece: text → tool → text → ... → final.
function saveSegmentToChatHistory(chatName, response, thinking) {
    response = (response || '').trim();
    thinking = (thinking || '').trim();
    if (response || thinking) {
        saveToChatHistory(chatName, response, 'assistant', null, thinking);
    }
}

// Persist the accumulated background result (final chunk / defensive complete).
function saveBackgroundResult(ctx) {
    const s = ctx.stream;
    if (!s) return;
    const response = (s.currentChunk || '').trim();
    const thinking = (s.currentThinkingChunk || '').trim();
    if (response || thinking) {
        saveToChatHistory(ctx.name, response, 'assistant', null, thinking);
    }
}

// Accumulate a chunk of a background (non-active) chat into its stream buffer.
function accumulateBackgroundChunk(ctx, payload) {
    if (!ctx || !ctx.generating) return;
    // Final chunk (empty content): persist and mark done
    if (payload.last && payload.content === '') {
        saveBackgroundResult(ctx);
        if (ctx.name === currentChat && pendingViewLoad) {
            // The current view's history load is still in flight: keep the
            // buffer and the generating flag so the post-render restore can
            // replay the final content in the right place; the deferred
            // 'complete' event finalizes the globals afterwards.
            ctx.heldFinal = true;
            return;
        }
        ctx.stream = null;
        ctx.generating = false;
        ctx.unread++;
        renderTabs();
        syncWakeLock();
        return;
    }
    if (payload.content_type === 'system') return; // compression hints: not shown in background
    const s = backgroundStream(ctx);
    if (payload.content_type === 'thinking') {
        s.currentThinkingChunk += (payload.content || '');
        s.currentThinkingMessage += (payload.content || '');
    } else {
        s.currentChunk += (payload.content || '');
        s.currentAssistantMessage += (payload.content || '');
    }
}

// Accumulate a tool call of a background chat (only the final event persists).
function accumulateBackgroundToolCall(ctx, payload) {
    if (!ctx || !ctx.generating) return;
    const s = backgroundStream(ctx);
    if (payload.streaming === false) {
        // Persist the segment so far BEFORE the tool call (same order as the
        // active view keeps: text → tool), so the local history holds the full
        // round: text → tool → text → ... → final.
        if (s.currentChunk || s.currentThinkingChunk) {
            saveSegmentToChatHistory(ctx.name, s.currentAssistantMessage, s.currentThinkingChunk);
            s.currentChunk = '';
            s.currentThinkingChunk = '';
            s.currentAssistantMessage = '';
            s.currentThinkingMessage = '';
        }
        // The final event normally carries the full arguments; fall back to
        // the last streamed accumulation if it does not.
        const inFlight = s.toolCalls[payload.index];
        const args = payload.arguments || (inFlight && inFlight.argsText) || '';
        saveToChatHistory(ctx.name, null, 'tool_call', {
            name: payload.name,
            arguments: args
        });
        // The final event is persisted; drop the in-flight tracking entry.
        delete s.toolCalls[payload.index];
    } else if (payload.streaming === true && payload.arguments) {
        const inFlight = s.toolCalls[payload.index];
        s.toolCalls[payload.index] = {
            name: payload.name,
            argsText: mergeStreamArgs(inFlight && inFlight.argsText, payload.arguments)
        };
    }
}

// Finish a background chat on complete/stopped/error (defensive: the final
// chunk normally already handled persistence).
function finishBackgroundChat(ctx, save) {
    if (!ctx || !ctx.generating) return;
    if (save) saveBackgroundResult(ctx);
    ctx.stream = null;
    ctx.generating = false;
    ctx.unread++;
    renderTabs();
    syncWakeLock();
}

// Reset the generating state of the (active) chat after a terminal event.
function finalizeActiveChat() {
    if (currentChat) {
        const ctx = getChatCtx(currentChat);
        if (ctx) {
            ctx.generating = false;
            ctx.lastUserMessage = lastUserMessage;
            ctx.lastUserFiles = lastUserFiles;
        }
    }
    renderTabs();
    syncWakeLock();
}

function handleMessage(msg) {
    const payload = msg.payload || {};
    switch (msg.type) {
        case 'welcome':
            setStatus(msg.payload.message || 'Connected', false);
            break;
        case 'chat_selected': {
            // 切换/恢复 chat 的提示消息不显示（Restored/Reactivated/Selected chat: xxx），只更新角标
            const cn = payload.chat_name;
            const ctx = getChatCtx(cn);
            if (ctx) {
                ctx.msgCount = payload.message_count || 0;
            }
            if (!cn || cn === currentChat) {
                updateClearBadge(payload.message_count);
            }
            break;
        }
        case 'chunk': {
            const r = routeEvent(payload);
            if (!r.name) break; // stale event for an unknown/closed chat
            // While the active view's history load is in flight, buffer the
            // active chat's live events (replayed after the render).
            const buffered = !r.background && pendingViewLoad && getChatCtx(r.name);
            if (r.background || buffered) {
                accumulateBackgroundChunk(getChatCtx(r.name), payload);
            } else {
                displayChunk(payload.content, payload.first, payload.last, payload.content_type);
            }
            break;
        }
        case 'tool_call': {
            const r = routeEvent(payload);
            if (!r.name) break;
            const bufferedTc = !r.background && pendingViewLoad && getChatCtx(r.name);
            if (r.background || bufferedTc) {
                accumulateBackgroundToolCall(getChatCtx(r.name), payload);
            } else {
                displayToolCall(
                    payload.name,
                    payload.arguments,
                    payload.index,
                    payload.streaming
                );
            }
            break;
        }
        case 'complete': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) {
                finishBackgroundChat(openChats[r.name], true);
                break;
            }
            if (pendingViewLoad) {
                // Defer until the (active chat's) render + stream replay is done
                deferredTerminals.push(['complete', payload]);
                break;
            }
            // 只有在生成中才重置状态（避免重复处理）
            if (isGenerating) {
                // 停止/异常时服务端可能不发 final chunk，兜底收尾（正常流程下已是幂等空操作）
                finalizeStreaming(false);
                // 重新启用输入框
                const input = document.getElementById('message-input');
                if (input) {
                    input.disabled = false;
                    // 桌面端自动聚焦输入框，移动端不聚焦（避免弹出键盘）
                    if (!isMobileDevice()) {
                        input.focus();
                    }
                }
                isGenerating = false;
                updateSendButton();
                // Show regenerate button on the last user message after successful completion
                addRegenerateButton(lastUserMessageElement);
            }
            finalizeActiveChat();
            smartScrollToBottom(true);
            break;
        }
        case 'error': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) {
                finishBackgroundChat(openChats[r.name], false);
                showToast('[' + r.name + '] ' + (payload.error || 'error'), true);
                break;
            }
            if (pendingViewLoad) {
                deferredTerminals.push(['error', payload]);
                break;
            }
            setStatus(payload.error, true);
            // If the chat is already owned by another connection of this session,
            // refresh the chat list and go back to selection. The backend sends
            // "already active in another connection"; accept either phrasing.
            if (payload.error && (payload.error.indexOf('already active in another connection') !== -1 || payload.error.indexOf('already open') !== -1)) {
                // Reset current chat state
                currentChat = null;
                // Go back to selection page to refresh the chat list
                backToChatSelection();
                return;
            }
            // 只有在生成中才重置状态
            if (isGenerating) {
                // 出错时服务端不发 final chunk，手动收尾并重置流式状态
                finalizeStreaming(false);
                const inputErr = document.getElementById('message-input');
                if (inputErr) {
                    inputErr.disabled = false;
                    // 桌面端自动聚焦输入框，移动端不聚焦（避免弹出键盘）
                    if (!isMobileDevice()) {
                        inputErr.focus();
                    }
                }
                isGenerating = false;
                updateSendButton();
                // Show regenerate button on error (for retry)
                addRegenerateButton(lastUserMessageElement);
            }
            finalizeActiveChat();
            break;
        }
        case 'stopped': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) {
                finishBackgroundChat(openChats[r.name], false);
                break;
            }
            if (pendingViewLoad) {
                deferredTerminals.push(['stopped', payload]);
                break;
            }
            // 只有在生成中才重置状态
            if (isGenerating) {
                // 停止时服务端不发 final chunk，手动收尾并重置流式状态
                finalizeStreaming(false);
                isGenerating = false;
                updateSendButton();
                const inputStopped = document.getElementById('message-input');
                if (inputStopped) {
                    inputStopped.disabled = false;
                    // 桌面端自动聚焦输入框，移动端不聚焦（避免弹出键盘）
                    if (!isMobileDevice()) {
                        inputStopped.focus();
                    }
                }
                // Show regenerate button after stop (partial response)
                addRegenerateButton(lastUserMessageElement);
            }
            finalizeActiveChat();
            break;
        }
        case 'cleared': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) {
                const ctx = openChats[r.name];
                if (ctx) ctx.msgCount = payload.message_count || 0;
                break;
            }
            setStatus(payload.message, false);
            // Update badge with message count from server (should be 0 after clear)
            if (payload.message_count !== undefined) {
                updateClearBadge(payload.message_count);
            }
            break;
        }
        case 'kept': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) break; // keep results of background chats are not toasted
            setStatus(payload.message, false);
            break;
        }
        case 'approval_request':
            handleApprovalRequest(msg.payload);
            break;
        case 'thinking':
            break;
        case 'message_count': {
            const r = routeEvent(payload);
            if (!r.name) break;
            if (r.background) {
                const ctx = openChats[r.name];
                if (ctx) ctx.msgCount = payload.count || 0;
                break;
            }
            // Update badge with message count from server
            if (payload.count !== undefined) {
                updateClearBadge(payload.count);
            }
            break;
        }
        default:
            console.log('Unknown message type:', msg.type);
    }
}

// Handle approval request from server. Requests from different chats are
// queued and presented one at a time in the global modal.
function handleApprovalRequest(payload) {
    approvalQueue.push({
        chatName: payload.chat_name || currentChat,
        approvalId: payload.approval_id,
        targets: payload.targets || []
    });
    const modal = document.getElementById('approval-modal');
    if (!modal || modal.style.display === 'none') {
        showNextApproval();
    }
}

// Present the next queued approval in the modal (no-op when the queue is empty).
function showNextApproval() {
    const modal = document.getElementById('approval-modal');
    if (modal && modal.style.display !== 'none') {
        hideApprovalModal();
    }
    const entry = approvalQueue.shift();
    if (!entry) return;

    currentApprovalId = entry.approvalId;
    currentApprovalChat = entry.chatName;

    // Store targets for approval
    pendingApprovals = {};
    entry.targets.forEach(target => {
        pendingApprovals[target.id] = {
            tool: target.tool,
            details: target.details,
            approved: null,  // null = no decision yet, true = approved, false = denied
            reason: ''
        };
    });

    // Show approval modal
    showApprovalModal(entry.targets, entry.chatName);
}

// Show approval modal with tool details
function showApprovalModal(targets, chatName) {
    const modal = document.getElementById('approval-modal');
    const container = document.getElementById('approval-targets');
    container.innerHTML = '';

    targets.forEach(target => {
        const targetDiv = document.createElement('div');
        targetDiv.className = 'approval-target';
        targetDiv.dataset.targetId = target.id;

        // Format the details - single line (same as tool-call dialog)
        let detailsHtml = '';
        if (target.details) {
            try {
                const detailsObj = typeof target.details === 'string'
                    ? JSON.parse(target.details)
                    : target.details;
                detailsHtml = `<pre>${escapeHtml(JSON.stringify(detailsObj))}</pre>`;
            } catch (e) {
                detailsHtml = `<pre>${escapeHtml(String(target.details))}</pre>`;
            }
        }

        targetDiv.innerHTML = `
            <div class="approval-target-header">
                <span class="approval-tool-icon">🔧</span>
                <span class="approval-tool-name">${escapeHtml(target.tool)}</span>
            </div>
            ${detailsHtml ? `<div class="approval-target-details">${detailsHtml}</div>` : ''}
            <div class="approval-footer">
                <div class="approval-result" id="approval-result-${escapeHtml(target.id)}"></div>
                <div class="approval-actions">
                    <button class="btn-approve" onclick="approveTarget('${escapeHtml(target.id)}')">Approve</button>
                    <button class="btn-deny" onclick="denyTarget('${escapeHtml(target.id)}')">Deny</button>
                </div>
            </div>
        `;

        container.appendChild(targetDiv);
    });

    // Update modal header with count
    document.getElementById('approval-count').textContent = targets.length;

    // Update the chat this approval belongs to
    const chatNameEl = document.getElementById('approval-chat-name');
    if (chatNameEl) {
        chatNameEl.textContent = chatName || (currentApprovalChat || '');
    }

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden'; // Prevent background scrolling
}

// Approve a specific target
function approveTarget(targetId) {
    if (pendingApprovals[targetId]) {
        pendingApprovals[targetId].approved = true;
        pendingApprovals[targetId].reason = '';

        // Update UI
        const resultEl = document.getElementById(`approval-result-${targetId}`);
        if (resultEl) {
            resultEl.innerHTML = '<span class="approved-text">✅ Approved</span>';
            resultEl.className = 'approval-result approved';
        }

        // Disable buttons
        const targetDiv = document.querySelector(`[data-target-id="${targetId}"]`);
        if (targetDiv) {
            const buttons = targetDiv.querySelectorAll('button');
            buttons.forEach(btn => {
                btn.disabled = true;
                btn.style.opacity = '0.5';
                btn.style.cursor = 'not-allowed';
            });
            targetDiv.classList.add('decided');
        }

        checkAllApprovalsDone();
    }
}

// Deny a specific target
function denyTarget(targetId) {
    if (pendingApprovals[targetId]) {
        pendingApprovals[targetId].approved = false;
        pendingApprovals[targetId].reason = '';

        // Update UI
        const resultEl = document.getElementById(`approval-result-${targetId}`);
        if (resultEl) {
            resultEl.innerHTML = `<span class="denied-text">❌ Denied</span>`;
            resultEl.className = 'approval-result denied';
        }

        // Disable buttons
        const targetDiv = document.querySelector(`[data-target-id="${targetId}"]`);
        if (targetDiv) {
            const buttons = targetDiv.querySelectorAll('button');
            buttons.forEach(btn => {
                btn.disabled = true;
                btn.style.opacity = '0.5';
                btn.style.cursor = 'not-allowed';
            });
            targetDiv.classList.add('decided');
        }

        checkAllApprovalsDone();
    }
}

// Approve all pending targets
function approveAll() {
    Object.keys(pendingApprovals).forEach(targetId => {
        if (pendingApprovals[targetId].approved === null) {
            approveTarget(targetId);
        }
    });
}

// Deny all pending targets
function denyAll() {
    Object.keys(pendingApprovals).forEach(targetId => {
        if (pendingApprovals[targetId].approved === null) {
            denyTarget(targetId);
        }
    });
}

// Approve all and submit immediately
function approveAllAndSubmit() {
    approveAll();
    // Submit immediately
    setTimeout(() => {
        submitApprovals();
    }, 300);
}

// Deny all and submit immediately
function denyAllAndSubmit() {
    denyAll();
    // Submit immediately
    setTimeout(() => {
        submitApprovals();
    }, 300);
}

// Check if all targets have been approved/denied
function checkAllApprovalsDone() {
    // Check if at least one target has a decision (approved or denied)
    const hasDecision = Object.values(pendingApprovals).some(t => t.approved === true || t.approved === false);

    const submitBtn = document.getElementById('btn-submit-approval');
    if (submitBtn) {
        // Enable submit button once user has made at least one decision
        submitBtn.disabled = !hasDecision;
    }
}

// Submit all approval decisions
function submitApprovals() {
    console.log('submitApprovals called, currentApprovalId:', currentApprovalId);
    console.log('pendingApprovals:', pendingApprovals);

    if (!currentApprovalId) {
        console.log('No currentApprovalId, returning');
        return;
    }

    const results = {};
    let decisionCount = 0;
    Object.keys(pendingApprovals).forEach(targetId => {
        const target = pendingApprovals[targetId];
        console.log(`Target ${targetId}: approved=${target.approved}`);
        // Only include targets that have a decision (approved or denied)
        if (target.approved === true || target.approved === false) {
            results[targetId] = {
                approved: target.approved,
                reason: target.reason || ''
            };
            decisionCount++;
        }
    });

    console.log('Submitting approval response:', {
        approval_id: currentApprovalId,
        results: results,
        decisionCount: decisionCount
    });

    // Send response to server
    if (ws && ws.readyState === WebSocket.OPEN) {
        const message = JSON.stringify({
            type: 'approval_response',
            payload: {
                approval_id: currentApprovalId,
                results: results
            }
        });
        console.log('Sending approval_response message:', message);
        ws.send(message);
    } else {
        console.error('WebSocket not open, readyState:', ws ? ws.readyState : 'ws is null');
    }

    // Close modal
    hideApprovalModal();

    // Reset state
    currentApprovalId = null;
    currentApprovalChat = null;
    pendingApprovals = {};

    // Present the next queued approval (if any)
    showNextApproval();
}

// Hide approval modal
function hideApprovalModal() {
    document.getElementById('approval-modal').style.display = 'none';
    document.body.style.overflow = ''; // Restore scrolling
    currentApprovalId = null;
    pendingApprovals = {};
}

// Cancel approval (deny all with default reason)
function cancelApprovals() {
    // Deny all pending targets
    Object.keys(pendingApprovals).forEach(targetId => {
        if (pendingApprovals[targetId].approved === null || pendingApprovals[targetId].approved === undefined) {
            pendingApprovals[targetId].approved = false;
            pendingApprovals[targetId].reason = 'Cancelled by user';

            // Update UI
            const resultEl = document.getElementById(`approval-result-${targetId}`);
            if (resultEl) {
                resultEl.innerHTML = '<span class="denied-text">❌ Cancelled</span>';
                resultEl.className = 'approval-result denied';
            }
        }
    });

    // Submit the approvals (all denied)
    submitApprovals();
}

function sendMessage() {
    const input = document.getElementById('message-input');

    // If currently generating, this is a stop action (scoped to the active chat)
    if (isGenerating) {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: 'stop',
                payload: { chat_name: currentChat }
            }));
        } else {
            // WebSocket not available, reset state
            isGenerating = false;
            input.disabled = false;
            updateSendButton();
        }
        return;
    }

    const message = input.value.trim();

    // Allow sending files without text
    if ((!message || message.trim() === '') && window.FileUploadHandler.getPendingFiles().length === 0) {
        return;
    }

    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    // Save to input history (only if there's text)
    if (message && message.trim()) {
        window.InputHistory.saveToHistory(message);
    }

    // Prepare message payload with optional files (scoped to the active chat)
    const payload = {
        chat_name: currentChat,
        message: message || ''
    };

    // Include files if any
    if (window.FileUploadHandler.getPendingFiles().length > 0) {
        payload.files = window.FileUploadHandler.getPendingFiles().map(file => ({
            url: file.url,
            type: file.type,
            name: file.name,
            file_size: file.size
        }));
    }

    // Display user message with files
    displayUserMessageWithFiles(message, window.FileUploadHandler.getPendingFiles());

    // Save last user message for regenerate
    lastUserMessage = message;
    lastUserFiles = window.FileUploadHandler.getPendingFiles().length > 0
        ? window.FileUploadHandler.getPendingFiles().map(file => ({
            url: file.url,
            type: file.type,
            name: file.name,
            file_size: file.size
        }))
        : null;
    // Remove regenerate button from previous last user message
    removeRegenerateFromLastMessage();

    // Force scroll to bottom when user sends a message
    scrollToBottom(true);

    // Save to local storage history (include files)
    const filesToSave = window.FileUploadHandler.getPendingFiles().length > 0 ? window.FileUploadHandler.getPendingFiles().map(file => ({
        url: file.url,
        type: file.type,
        name: file.name,
        size: file.size,
        isImage: file.isImage || (file.type && file.type.startsWith('image/')),
        compressed: file.compressed || false,
        originalSize: file.originalSize || file.size
    })) : null;
    window.MessageHistory.saveMessage(message, 'user', null, null, filesToSave);

    // Clear input and files
    input.value = '';
    window.FileUploadHandler.clearPendingFiles();

    // 禁用输入框，发送按钮保持可用（用于停止）
    input.disabled = true;
    isGenerating = true;
    const ctx = getChatCtx(currentChat);
    if (ctx) {
        ctx.generating = true;
        ctx.unread = 0;
    }
    updateSendButton();
    renderTabs();
    syncWakeLock();

    // Send message with files
    ws.send(JSON.stringify({
        type: 'chat',
        payload: payload
    }));
}

// Update send button text and style based on state
function updateSendButton() {
    const sendBtn = document.getElementById('send-btn');
    if (!sendBtn) return;

    if (isGenerating) {
        sendBtn.innerHTML = '⏹';
        sendBtn.title = 'Stop current response';
        sendBtn.classList.add('stopping');
    } else {
        sendBtn.innerHTML = '➤';
        sendBtn.title = 'Send message';
        sendBtn.classList.remove('stopping');
    }
}

// Add regenerate button to a user message element (near the copy button)
function addRegenerateButton(messageElement) {
    if (!messageElement) return;

    // Don't add if already has a regenerate button
    if (messageElement.querySelector('.regen-btn')) return;

    // Only add if we have a valid last message
    const hasMessage = lastUserMessage && lastUserMessage.trim() !== '';
    const hasFiles = lastUserFiles && lastUserFiles.length > 0;
    if (!hasMessage && !hasFiles) return;

    const footer = messageElement.querySelector('.message-footer');
    if (!footer) return;

    const regenBtn = document.createElement('button');
    regenBtn.className = 'copy-btn regen-btn';
    regenBtn.title = 'Regenerate response';
    regenBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="1 4 1 10 7 10"></polyline>
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
        </svg>
        <span class="copy-text">Redo</span>
    `;
    regenBtn.onclick = function (e) {
        e.stopPropagation();
        regenerate();
    };
    footer.appendChild(regenBtn);
}

// Remove regenerate button from the last user message
function removeRegenerateFromLastMessage() {
    if (lastUserMessageElement) {
        const regenBtn = lastUserMessageElement.querySelector('.regen-btn');
        if (regenBtn) {
            regenBtn.remove();
        }
    }
}

// Regenerate response - resend the last user message
function regenerate() {
    if (isGenerating) {
        // If currently generating, stop the active chat first
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: 'stop',
                payload: { chat_name: currentChat }
            }));
        }
        return;
    }

    if (!ws || ws.readyState !== WebSocket.OPEN) {
        showToast('WebSocket not connected', true);
        return;
    }

    // Check if we have a last message to regenerate
    const hasMessage = lastUserMessage && lastUserMessage.trim() !== '';
    const hasFiles = lastUserFiles && lastUserFiles.length > 0;

    if (!hasMessage && !hasFiles) {
        showToast('No message to regenerate', true);
        return;
    }

    // Remove old assistant response from DOM (all elements after last user message)
    if (lastUserMessageElement) {
        let nextEl = lastUserMessageElement.nextElementSibling;
        while (nextEl) {
            const toRemove = nextEl;
            nextEl = nextEl.nextElementSibling;
            toRemove.remove();
        }
    }

    // Reset streaming state variables since old DOM elements are removed
    thinkingBlock = null;
    responseBlock = null;
    currentChunk = '';
    currentThinkingChunk = '';
    currentAssistantMessage = '';
    currentThinkingMessage = '';
    currentContentType = '';
    chunkElement = null;
    thinkingElement = null;
    compressionHintElement = null;
    thinkingRenderPending = false;
    responseRenderPending = false;
    segmentPersisted = false;

    // Hide regenerate button
    removeRegenerateFromLastMessage();

    // Remove old assistant/tool_call messages from local storage
    window.MessageHistory.removeMessagesAfterLastUser();

    // Prepare payload (scoped to the active chat)
    const payload = {
        chat_name: currentChat,
        message: lastUserMessage || ''
    };
    if (hasFiles) {
        payload.files = lastUserFiles;
    }

    // Force scroll to bottom
    scrollToBottom(true);

    // Disable input and set generating state
    const input = document.getElementById('message-input');
    if (input) {
        input.value = '';  // Clear current input since we're resending last message
        input.disabled = true;
    }
    isGenerating = true;
    const regenCtx = getChatCtx(currentChat);
    if (regenCtx) {
        regenCtx.generating = true;
        regenCtx.unread = 0;
    }
    updateSendButton();
    renderTabs();
    syncWakeLock();

    // Send regenerate message
    ws.send(JSON.stringify({
        type: 'regenerate',
        payload: payload
    }));
}

// Display user message with files/files
function displayUserMessageWithFiles(text, files, msgIndex = -1) {
    const div = document.createElement('div');
    div.className = 'message user';
    div.dataset.msgIndex = msgIndex;

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';

    let html = '';

    // Add text if present
    if (text && text.trim()) {
        html += `<div style="white-space: pre-wrap;">${escapeHtml(text)}</div>`;
    }

    // Add files/files if present
    if (files && files.length > 0) {
        html += '<div class="user-files" style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">';
        files.forEach((file, idx) => {
            if (file.isImage || (file.type && file.type.startsWith('image/'))) {
                // For new messages (msgIndex < 0), use showImagePreview with files array and index
                if (msgIndex < 0) {
                    // Store files in a data attribute and pass index
                    const filesJson = encodeURIComponent(JSON.stringify(files));
                    html += `<img src="${file.url}" alt="${file.name}" style="max-width: 200px; max-height: 200px; border-radius: 8px; object-fit: cover; cursor: zoom-in;" onclick="showImagePreviewWithIndex('${filesJson}', ${idx})" />`;
                } else {
                    html += `<img src="${file.url}" alt="${file.name}" style="max-width: 200px; max-height: 200px; border-radius: 8px; object-fit: cover; cursor: zoom-in;" onclick="showImagePreviewFromHistory(${msgIndex}, ${idx}); return false;" />`;
                }
            } else {
                const icon = window.FileUploadHandler.getFileIcon(file.type, file.name);
                const sizeStr = window.FileUploadHandler.formatFileSize(file.size);
                html += `
                    <div class="user-file-item" style="display: flex; flex-direction: column; align-items: center; padding: 10px; background: #f5f5f5; border-radius: 8px; min-width: 100px;">
                        <span style="font-size: 32px;">${icon}</span>
                        <span style="font-size: 11px; color: #333; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100px; margin-top: 4px;" title="${file.name}">${file.name}</span>
                        <span style="font-size: 10px; color: #888; margin-top: 2px;">${sizeStr}</span>
                    </div>
                `;
            }
        });
        html += '</div>';
    }

    contentDiv.innerHTML = html;
    div.appendChild(contentDiv);

    // Add footer with copy button for user messages
    const footer = document.createElement('div');
    footer.className = 'message-footer';
    footer.innerHTML = `
        <button class="copy-btn" onclick="copyUserMessage(this)" title="Copy message">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span class="copy-text">Copy</span>
        </button>
    `;
    div.appendChild(footer);

    document.getElementById('messages').appendChild(div);

    // Update last user message element reference
    removeRegenerateFromLastMessage();
    lastUserMessageElement = div;
    // Set lastUserMessage/lastUserFiles for history loading
    if (msgIndex >= 0) {
        lastUserMessage = (text && text.trim()) ? text.trim() : '';
        lastUserFiles = (files && files.length > 0) ? files.map(file => ({
            url: file.url,
            type: file.type,
            name: file.name,
            file_size: file.size
        })) : null;
    }
    // When called from loadMessageHistory (msgIndex >= 0), regenerate button is added after loading
    // When called from sendMessage/regenerate (msgIndex < 0), add now
    if (msgIndex < 0) {
        // Don't add regenerate button here - it will be added on complete/error/stopped
        // addRegenerateButton(div);
    }
    // Don't auto-scroll here - the forced scroll in sendMessage() handles it
}

function addMessage(text, type) {
    const div = document.createElement('div');
    div.className = 'message ' + type;

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content' + (type === 'assistant' ? ' markdown-body' : '');

    if (type === 'assistant') {
        // Store original markdown content for copying
        contentDiv.dataset.originalContent = text;
        try {
            contentDiv.innerHTML = marked.parse(text);
        } catch (e) {
            console.error('Markdown parsing error:', e);
            contentDiv.textContent = text;
        }
    } else {
        contentDiv.textContent = text;
    }

    div.appendChild(contentDiv);

    // 添加消息页脚复制按钮（assistant 和 user 消息）
    if (type === 'assistant' || type === 'user') {
        const footer = document.createElement('div');
        footer.className = 'message-footer';
        const copyFunction = type === 'assistant' ? 'copyMessage' : 'copyUserMessage';
        footer.innerHTML = `
            <button class="copy-btn" onclick="${copyFunction}(this)" title="Copy message">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                <span class="copy-text">Copy</span>
            </button>
        `;
        div.appendChild(footer);
    }

    document.getElementById('messages').appendChild(div);

    // 为消息中的代码块添加复制按钮
    addCopyButtonsToCodeBlocks(div);

    if (type === 'assistant') {
        renderMermaidDiagrams(div);
    }

    smartScrollToBottom();
}

function displayToolCall(name, args, index, streaming) {
    // Get or create the tool call entry
    let toolCall = toolCalls[index];

    if (!toolCall) {
        // First time seeing this tool call - create new element
        toolCall = {
            name: name,
            argsText: args || '',
            complete: false
        };

        const div = document.createElement('div');
        div.className = 'message tool-call';
        div.id = 'tool-call-' + index;

        // Create tool call content with args area
        div.innerHTML = `
            <div class="tool-call-content">
                <span class="tool-icon">🔧</span>
                <span class="tool-name">${escapeHtml(name)}</span>
            </div>
            <div class="tool-args">
                <pre><code class="language-json"></code></pre>
            </div>
        `;

        // 工具调用出现也视为回复开始：移除压缩提示
        removeCompressionHint();

        document.getElementById('messages').appendChild(div);
        toolCall.element = div;
        toolCall.argsElement = div.querySelector('.tool-args pre');
        toolCalls[index] = toolCall;

        // Update args if provided
        if (args !== undefined && args !== null) {
            toolCall.argsText = args;
            toolCall.argsElement.textContent = args;
        }

        smartScrollToBottom();
    } else {
        // Update existing tool call
        if (name !== toolCall.name) {
            // Name changed (shouldn't happen normally)
            toolCall.name = name;
            const nameElement = toolCall.element.querySelector('.tool-name');
            if (nameElement) {
                nameElement.textContent = name;
            }
        }

        // Handle streaming updates - the backend sends accumulated arguments
        // For streaming mode, we receive incremental updates that build up the complete args
        if (streaming === true && args !== undefined && args !== null) {
            // Check if this is incremental content (not a complete replacement)
            // If new args starts with current argsText, it's incremental - append only the new part
            if (args.startsWith(toolCall.argsText)) {
                toolCall.argsText = args;
            } else {
                // Args doesn't contain current text, append incrementally
                toolCall.argsText += args;
            }
            if (toolCall.argsElement) {
                toolCall.argsElement.textContent = toolCall.argsText;
            }

        }

        // If streaming=false, mark as complete and add visual indicator
        if (streaming === false) {
            toolCall.complete = true;
            if (!toolCall.element.querySelector('.tool-complete')) {
                const completeDiv = document.createElement('div');
                completeDiv.className = 'tool-complete';
                completeDiv.textContent = '✓ Complete';
                toolCall.element.appendChild(completeDiv);
            }

            // Persist the current segment (thinking + response of the model
            // call that produced this tool call) BEFORE the tool call, so the
            // local history keeps the full round in display order:
            // text → tool → text → tool → ... → final.
            if (!segmentPersisted && (currentAssistantMessage || currentThinkingChunk)) {
                window.MessageHistory.saveMessage(
                    currentAssistantMessage || '',
                    'assistant',
                    null,
                    currentThinkingChunk || undefined
                );
                segmentPersisted = true;
            }

            // Save tool call to local storage
            window.MessageHistory.saveMessage(null, 'tool_call', {
                name: name,
                arguments: args || toolCall.argsText
            });

            // Remove from tracking
            delete toolCalls[index];
        }

        smartScrollToBottom();
    }
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

let currentChunk = '';
let chunkElement = null;
let currentThinkingChunk = '';
let thinkingElement = null;
let currentAssistantMessage = '';
let currentThinkingMessage = '';
let currentContentType = '';

// 存储每个消息块（thinking 和 response）
let thinkingBlock = null;
let responseBlock = null;

// 流式渲染节流：同一帧内的多个 WS chunk 只触发一次全量重 parse。
// 首个 chunk 立即渲染（0 延迟），追加内容最多滞后一帧（~16ms），不可感知。
let thinkingRenderPending = false;
let responseRenderPending = false;

// True once the CURRENT model-call segment (its thinking + response text) has
// been persisted to local history. A round is a sequence of segments
// (text → tool calls → text → tool calls → ... → final); each segment is
// persisted when the round moves on (tool-final flush) or ends
// (finalizeStreaming), so the local history keeps every thinking/tool/content
// piece in display order. Reset on every new segment.
let segmentPersisted = false;

function renderThinkingNow() {
    if (!thinkingElement) return;
    try {
        thinkingElement.innerHTML = thinkingMarked.parse(currentThinkingChunk);
    } catch (e) {
        thinkingElement.textContent = currentThinkingChunk;
    }
    thinkingElement.dataset.originalContent = currentThinkingChunk;
    scrollThinkingContentToBottom(thinkingElement);
}

function scheduleThinkingRender() {
    if (thinkingRenderPending) return;
    thinkingRenderPending = true;
    requestAnimationFrame(function () {
        thinkingRenderPending = false;
        if (thinkingElement && thinkingElement.isConnected) {
            renderThinkingNow();
        }
        smartScrollToBottom();
    });
}

function renderResponseNow() {
    if (!chunkElement) return;
    // 流式期间用不带语法高亮的轻量实例，高亮在 finalizeStreaming 统一补上
    try {
        chunkElement.innerHTML = streamMarked.parse(currentChunk);
    } catch (e) {
        chunkElement.textContent = currentChunk;
    }
    chunkElement.dataset.originalContent = currentChunk;
}

function scheduleResponseRender() {
    if (responseRenderPending) return;
    responseRenderPending = true;
    requestAnimationFrame(function () {
        responseRenderPending = false;
        if (chunkElement && chunkElement.isConnected) {
            renderResponseNow();
        }
        smartScrollToBottom();
    });
}

// 收尾前同步刷掉 pending 的重渲染，避免 rAF 回调在补 footer/复制按钮之后
// 又替换 innerHTML 导致按钮丢失
function flushStreamingRenders() {
    if (thinkingRenderPending) {
        thinkingRenderPending = false;
        renderThinkingNow();
    }
    if (responseRenderPending) {
        responseRenderPending = false;
        renderResponseNow();
    }
}

// 压缩提示消息（system 类型，思考/正文开始后自动移除）
let compressionHintElement = null;

function removeCompressionHint() {
    if (compressionHintElement) {
        compressionHintElement.remove();
        compressionHintElement = null;
    }
}

// Smart scroll to bottom - delegated to scroll-handler.js
function smartScrollToBottom(force) {
    window.ScrollHandler.smartScrollToBottom(force);
}

// 收尾一轮流式输出：补 footer/复制按钮、(可选)保存历史、重置流式状态。
// final chunk 正常调用；stopped/error 时服务端不发 final chunk，也必须调用，
// 否则 responseBlock 等状态残留，下一轮正文会被追加到上一轮的旧块后面。
function finalizeStreaming(saveHistory) {
    // 先同步刷掉 pending 的流式重渲染，再补 footer/复制按钮
    flushStreamingRenders();
    // 压缩提示仍未移除（思考/正文未开始，如出错/停止），在这里清掉
    removeCompressionHint();
    // thinkingBlock: 纯 markdown，不添加 copy/footer，不处理 mermaid — nothing extra needed

    if (responseBlock) {
        // 收尾时用完整实例（含 markedHighlight 语法高亮）对全文做一次正式重渲染，
        // 流式期间的高亮在此统一生效
        if (chunkElement && currentChunk) {
            try {
                chunkElement.innerHTML = marked.parse(currentChunk);
            } catch (e) {
                chunkElement.textContent = currentChunk;
            }
        }
        // 为回答消息添加 footer（如果没有）
        if (!responseBlock.querySelector('.message-footer')) {
            const footer = document.createElement('div');
            footer.className = 'message-footer';
            footer.innerHTML = `
                <button class="copy-btn" onclick="copyResponseMessage(this)" title="Copy response content">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    <span class="copy-text">Copy</span>
                </button>
            `;
            responseBlock.appendChild(footer);
        }
        addCopyButtonsToCodeBlocks(responseBlock);
        renderMermaidDiagrams(responseBlock);
    }

    // 保存完整消息到本地存储（包含思考内容和回答内容）
    if (saveHistory) {
        const fullContent = (currentAssistantMessage || '').trim();
        const thinkingContent = (currentThinkingChunk || '').trim();
        if (fullContent || thinkingContent) {
            window.MessageHistory.saveMessage(fullContent, 'assistant', null, thinkingContent);
        }
    }

    // 重置状态
    thinkingBlock = null;
    responseBlock = null;
    currentChunk = '';
    currentThinkingChunk = '';
    currentAssistantMessage = '';
    currentThinkingMessage = '';
    currentContentType = '';
    chunkElement = null;
    thinkingElement = null;
    segmentPersisted = false;

    // Use smart scroll to avoid interrupting user reading
    // The copy buttons and any subsequent tool calls will be visible if user is at bottom
    smartScrollToBottom();
}

function displayChunk(content, isFirst, isLast, contentType = 'response') {
    // 检查是否是最后的 final chunk（空内容）
    if (isLast && content === '') {
        finalizeStreaming(true);
        return;
    }

    // 处理 system 类型消息（如压缩提示），正文开始后自动移除
    if (contentType === 'system') {
        compressionHintElement = document.createElement('div');
        compressionHintElement.className = 'message assistant system-message';
        compressionHintElement.innerHTML = `<div class="system-message-content">${escapeHtml(content)}</div>`;
        document.getElementById('messages').appendChild(compressionHintElement);
        smartScrollToBottom();
        return;
    }

    // 收到任何实际内容（思考或正文，无论首个 chunk 的 first 标志如何），
    // 都视为回复已开始，移除压缩提示
    removeCompressionHint();

    // 处理实际内容
    if (contentType === 'thinking') {
        // 处理思考消息 — 纯 markdown，不处理公式、不处理绘图
        if (isFirst || !thinkingBlock) {
            // New model-call segment starts: reset the persistence flag
            // (the previous segment was persisted by the tool-final flush).
            segmentPersisted = false;
            // 创建新的思考消息块
            thinkingBlock = document.createElement('div');
            thinkingBlock.className = 'message assistant thinking-message';
            thinkingBlock.innerHTML = `
                <div class="thinking-header">
                    <span class="thinking-icon">💭</span>
                    <span class="thinking-title">Thinking</span>
                    <button class="thinking-expand-btn" onclick="toggleThinkingExpand(this)" title="Expand thinking">Expand ▾</button>
                </div>
                <div class="thinking-content thinking-collapsed markdown-body"></div>
            `;
            thinkingElement = thinkingBlock.querySelector('.thinking-content');
            currentThinkingChunk = content;
            // Store original markdown content
            thinkingElement.dataset.originalContent = content;

            document.getElementById('messages').appendChild(thinkingBlock);

            if (thinkingElement) {
                try {
                    thinkingElement.innerHTML = thinkingMarked.parse(content);
                } catch (e) {
                    thinkingElement.textContent = content;
                }
                scrollThinkingContentToBottom(thinkingElement);
            }
            smartScrollToBottom();
        } else {
            // 追加内容（渲染合并到下一帧，避免每 chunk 全量重 parse）
            currentThinkingChunk += content;
            scheduleThinkingRender();
        }
    } else {
        // 处理回答消息
        if (isFirst || !responseBlock) {
            // New model-call segment starts: reset the persistence flag
            // (the previous segment was persisted by the tool-final flush).
            segmentPersisted = false;
            // 创建新的回答消息块
            responseBlock = document.createElement('div');
            responseBlock.className = 'message assistant response-message';
            responseBlock.innerHTML = `
                <div class="response-content markdown-body"></div>
            `;
            chunkElement = responseBlock.querySelector('.response-content');
            currentChunk = content;
            currentAssistantMessage = content;
            // Store original markdown content for copying
            chunkElement.dataset.originalContent = content;

            document.getElementById('messages').appendChild(responseBlock);

            if (chunkElement) {
                // 流式期间用不带语法高亮的轻量实例
                try {
                    chunkElement.innerHTML = streamMarked.parse(content);
                } catch (e) {
                    chunkElement.textContent = content;
                }
            }
            smartScrollToBottom();
        } else {
            // 追加内容（渲染合并到下一帧，避免每 chunk 全量重 parse）
            currentChunk += content;
            currentAssistantMessage += content;
            scheduleResponseRender();
        }
    }
}

// Scroll to bottom - delegated to scroll-handler.js
function scrollToBottom(force) {
    window.ScrollHandler.scrollToBottom(force);
}

// 复制整个消息内容（assistant 消息）
function copyMessage(btn) {
    const messageDiv = btn.closest('.message');
    const contentDiv = messageDiv.querySelector('.message-content');
    // 使用 data 属性存储的原始 markdown 内容，而不是 innerText（渲染后的文本）
    const textToCopy = contentDiv.dataset.originalContent || contentDiv.innerText;

    navigator.clipboard.writeText(textToCopy).then(() => {
        // 显示成功状态
        const copyText = btn.querySelector('.copy-text');
        const originalText = copyText.textContent;
        copyText.textContent = 'Copied!';
        btn.classList.add('copied');

        setTimeout(() => {
            copyText.textContent = originalText;
            btn.classList.remove('copied');
        }, 1500);
    }).catch(err => {
        console.error('Failed to copy:', err);
        showToast('Copy failed', false);
    });
}

// 复制用户消息内容
function copyUserMessage(btn) {
    const messageDiv = btn.closest('.message');
    const contentDiv = messageDiv.querySelector('.message-content');
    // 用户消息包含文本和图片/文件，我们需要提取所有可复制的内容
    let textToCopy = '';

    // 获取文本内容
    const textDiv = contentDiv.querySelector('div[style*="white-space: pre-wrap"]');
    if (textDiv && textDiv.textContent) {
        textToCopy = textDiv.textContent;
    } else {
        textToCopy = contentDiv.innerText;
    }

    navigator.clipboard.writeText(textToCopy).then(() => {
        const copyText = btn.querySelector('.copy-text');
        const originalText = copyText.textContent;
        copyText.textContent = 'Copied!';
        btn.classList.add('copied');

        setTimeout(() => {
            copyText.textContent = originalText;
            btn.classList.remove('copied');
        }, 1500);
    }).catch(err => {
        console.error('Failed to copy user message:', err);
        showToast('Copy failed', false);
    });
}

// Scroll thinking content to bottom (for collapsed state showing newest lines)
function scrollThinkingContentToBottom(contentDiv) {
    if (contentDiv && contentDiv.classList.contains('thinking-collapsed')) {
        // Use requestAnimationFrame to ensure DOM is rendered before scrolling
        requestAnimationFrame(() => {
            contentDiv.scrollTop = contentDiv.scrollHeight;
        });
    }
}

// 切换思考内容的展开/收起状态
function toggleThinkingExpand(btn) {
    const thinkingBlock = btn.closest('.thinking-message');
    const contentDiv = thinkingBlock.querySelector('.thinking-content');
    const isCollapsed = contentDiv.classList.contains('thinking-collapsed');

    if (isCollapsed) {
        // Expand: remove collapsed class, page height grows naturally
        contentDiv.classList.remove('thinking-collapsed');
        btn.textContent = 'Collapse ▴';
        btn.title = 'Collapse thinking';
    } else {
        // Collapse: add collapsed class, scroll inner content to show newest lines
        contentDiv.classList.add('thinking-collapsed');
        btn.textContent = 'Expand ▾';
        btn.title = 'Expand thinking';
        scrollThinkingContentToBottom(contentDiv);
    }

    // Let layout settle, then smart-scroll to maintain correct position
    requestAnimationFrame(() => {
        smartScrollToBottom();
    });
}

// 复制思考消息内容
function copyThinkingMessage(btn) {
    const messageDiv = btn.closest('.message');
    const contentDiv = messageDiv.querySelector('.thinking-content');
    // 使用 data 属性存储的原始 markdown 内容
    const textToCopy = contentDiv ? (contentDiv.dataset.originalContent || contentDiv.innerText) : '';

    navigator.clipboard.writeText(textToCopy).then(() => {
        const copyText = btn.querySelector('.copy-text');
        const originalText = copyText.textContent;
        copyText.textContent = 'Copied!';
        btn.classList.add('copied');

        setTimeout(() => {
            copyText.textContent = originalText;
            btn.classList.remove('copied');
        }, 1500);
    }).catch(err => {
        console.error('Failed to copy thinking:', err);
        showToast('Copy failed', false);
    });
}

// 复制回答消息内容
function copyResponseMessage(btn) {
    const messageDiv = btn.closest('.message');
    const contentDiv = messageDiv.querySelector('.response-content');
    // 使用 data 属性存储的原始 markdown 内容
    const textToCopy = contentDiv ? (contentDiv.dataset.originalContent || contentDiv.innerText) : '';

    navigator.clipboard.writeText(textToCopy).then(() => {
        const copyText = btn.querySelector('.copy-text');
        const originalText = copyText.textContent;
        copyText.textContent = 'Copied!';
        btn.classList.add('copied');

        setTimeout(() => {
            copyText.textContent = originalText;
            btn.classList.remove('copied');
        }, 1500);
    }).catch(err => {
        console.error('Failed to copy response:', err);
        showToast('Copy failed', false);
    });
}

// 为消息中的代码块添加复制按钮
function addCopyButtonsToCodeBlocks(messageDiv) {
    const codeBlocks = messageDiv.querySelectorAll('pre');
    codeBlocks.forEach((pre, index) => {
        // Skip mermaid diagrams
        if (pre.classList.contains('mermaid')) {
            return;
        }

        // 检查是否已经添加了复制按钮
        if (pre.querySelector('.code-copy-btn')) {
            return;
        }

        // 获取代码文本
        const codeElement = pre.querySelector('code');
        const codeText = codeElement ? codeElement.innerText : pre.innerText;

        // 检查是否为 HTML 代码块
        const isHtml = isHtmlCodeBlock(codeElement);

        // 创建 HTML 预览按钮（仅对 HTML 代码块显示）
        if (isHtml) {
            const previewBtn = document.createElement('button');
            previewBtn.className = 'code-preview-btn';
            previewBtn.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 3 21 3 21 9"></polyline>
                    <polyline points="9 21 3 21 3 15"></polyline>
                    <line x1="21" y1="3" x2="14" y2="10"></line>
                    <line x1="3" y1="21" x2="10" y2="14"></line>
                </svg>
            `;
            previewBtn.title = 'Preview HTML';
            previewBtn.onclick = function (e) {
                e.stopPropagation();
                previewHtml(codeText);
            };
            pre.style.position = 'relative';
            pre.appendChild(previewBtn);
        }

        // 创建复制按钮
        const copyBtn = document.createElement('button');
        copyBtn.className = 'code-copy-btn';
        copyBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
        `;
        copyBtn.title = 'Copy code';
        // 添加点击事件
        copyBtn.onclick = function (e) {
            e.stopPropagation();
            copyCodeBlock(this, codeText);
        };

        pre.style.position = 'relative';
        pre.appendChild(copyBtn);
    });
}

// 检测代码块是否为 HTML
function isHtmlCodeBlock(codeElement) {
    if (!codeElement) return false;
    // Check class list for language-html, language-xml, or language-htm
    const classList = codeElement.classList;
    for (let i = 0; i < classList.length; i++) {
        const cls = classList[i];
        if (cls === 'language-html' || cls === 'language-xml' || cls === 'language-htm') {
            return true;
        }
    }
    // Also check if the code looks like HTML content
    const text = codeElement.innerText.trim();
    if (text.length > 0) {
        // Heuristic: starts with common HTML patterns
        const firstChars = text.substring(0, 100).trim();
        if (/^<!DOCTYPE\s+html/i.test(firstChars) ||
            /^<html[\s>]/i.test(firstChars) ||
            /^<(head|body|div|span|p|a|table|ul|ol|li|form|input|button|section|header|footer|nav|main|article|aside|style|script|link|meta|title|h[1-6])[\s>]/i.test(firstChars) ||
            /^<!--/.test(firstChars)) {
            return true;
        }
    }
    return false;
}

// 预览 HTML 代码（iframe 弹框内预览）
// 历史记录集成：打开预览时压入一条 history 记录，移动端的返回手势/返回键
// 通过 popstate 关闭预览弹框，而不是直接退出整个页面。移动端预览是全屏
// iframe，iOS Safari 的手势返回在 iframe 内完全失效（见 popstate 监听与
// index.html 中的 .html-preview-edge-guard 边缘遮挡层）。
let htmlPreviewOpen = false;

function previewHtml(htmlCode) {
    const modal = document.getElementById('html-preview-modal');
    const body = modal ? modal.querySelector('.html-preview-body') : null;
    if (!modal || !body) return;

    // 先清理旧 iframe 和 blob URL（仅清理，不动历史记录）
    hideHtmlPreviewInner();

    // 通过 Blob URL 加载 HTML 内容（替代 srcdoc，避免白屏）
    // 不设置 sandbox：开放完整浏览器能力（localStorage、cookie、fetch、
    // form、弹窗、下载、模态框、全屏、摄像头/麦克风等），避免预览时
    // 因受限的 opaque origin 导致脚本或资源加载报错。
    const blob = new Blob([htmlCode], { type: 'text/html' });
    const blobUrl = URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.id = 'html-preview-frame';
    // 开放 iframe 可用的浏览器特性权限
    iframe.setAttribute('allow', [
        'accelerometer', 'ambient-light-sensor', 'autoplay', 'camera',
        'clipboard-read', 'clipboard-write', 'encrypted-media', 'fullscreen',
        'geolocation', 'gyroscope', 'hid', 'magnetometer', 'microphone',
        'midi', 'payment', 'picture-in-picture', 'publickey-credentials-get',
        'screen-wake-lock', 'serial', 'usb', 'web-share', 'xr-spatial-tracking'
    ].join('; '));
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('allowpaymentrequest', 'true');
    iframe.style.cssText = 'width: 100%; height: 100%; border: none; border-radius: 0 0 12px 12px;';
    iframe.src = blobUrl;
    // 存储 blob URL 以便关闭时释放
    iframe.dataset.blobUrl = blobUrl;
    body.appendChild(iframe);

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    updateHtmlPreviewFullscreenBtn();

    // 压入历史记录：返回手势/返回键触发 popstate 时关闭预览而不是退出页面
    if (!htmlPreviewOpen) {
        htmlPreviewOpen = true;
        history.pushState({ htmlPreview: true }, '');
    }
}

// 浏览器返回（手势/返回键）弹出历史记录时关闭预览弹框。
// 弹框已隐藏时（例如用户点了 × 后才触发）不做任何事，避免重复 history.back()。
window.addEventListener('popstate', function () {
    if (!htmlPreviewOpen) return;
    const modal = document.getElementById('html-preview-modal');
    if (modal && modal.style.display !== 'none') {
        htmlPreviewOpen = false;
        hideHtmlPreviewInner();
    }
});

// 隐藏 HTML 预览弹框（用户主动关闭：× 按钮 / 点击遮罩）
function hideHtmlPreview() {
    hideHtmlPreviewInner();
    if (htmlPreviewOpen) {
        htmlPreviewOpen = false;
        // 弹出打开时压入的历史记录（异步触发 popstate，届时弹框已隐藏，
        // 上面的监听器会直接跳过，不会形成循环）
        history.back();
    }
}

// 实际的关闭逻辑：隐藏弹框、释放 iframe 和 blob URL、退出全屏。
// 不操作历史记录（previewHtml 的清理和 popstate 处理都会复用）。
function hideHtmlPreviewInner() {
    const modal = document.getElementById('html-preview-modal');
    if (!modal) return;

    modal.style.display = 'none';
    document.body.style.overflow = '';

    // 移除旧 iframe，释放 blob URL 和内存
    const iframe = document.getElementById('html-preview-frame');
    if (iframe) {
        if (iframe.dataset.blobUrl) {
            URL.revokeObjectURL(iframe.dataset.blobUrl);
        }
        iframe.remove();
    }

    // 关闭时退出全屏，避免残留全屏状态
    if (isHtmlPreviewFullscreen()) {
        exitHtmlPreviewFullscreen();
    }
}

// 当前预览是否处于全屏状态
function isHtmlPreviewFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

// 退出 HTML 预览全屏
function exitHtmlPreviewFullscreen() {
    if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => { });
    } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
    }
}

// 切换 HTML 预览的浏览器全窗口缩放（全屏）
function toggleHtmlPreviewFullscreen() {
    const content = document.querySelector('#html-preview-modal .html-preview-modal-content');
    if (!content) return;

    if (isHtmlPreviewFullscreen()) {
        exitHtmlPreviewFullscreen();
        return;
    }

    const request = content.requestFullscreen || content.webkitRequestFullscreen;
    if (!request) {
        showToast('Fullscreen not supported', false);
        return;
    }
    const result = request.call(content, { navigationUI: 'hide' });
    if (result && typeof result.catch === 'function') {
        result.catch(() => showToast('Fullscreen request failed', false));
    }
}

// 全屏状态变化时同步按钮图标与提示
document.addEventListener('fullscreenchange', updateHtmlPreviewFullscreenBtn);
document.addEventListener('webkitfullscreenchange', updateHtmlPreviewFullscreenBtn);

function updateHtmlPreviewFullscreenBtn() {
    const btn = document.getElementById('html-preview-fullscreen');
    if (!btn) return;
    const active = isHtmlPreviewFullscreen();
    btn.classList.toggle('fullscreen-active', active);
    btn.title = active ? 'Exit Full Screen (Esc)' : 'Full Screen';
}

// 复制代码块内容
function copyCodeBlock(btn, codeText) {
    navigator.clipboard.writeText(codeText).then(() => {
        // 显示成功状态
        btn.classList.add('copied');
        btn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
        `;
        btn.title = 'Copied!';

        setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            `;
            btn.title = 'Copy code';
        }, 1500);
    }).catch(err => {
        console.error('Failed to copy code:', err);
        showToast('Copy failed', false);
    });
}

// Toast 提示（复用现有逻辑或创建新函数）
function showToast(message, isError) {
    const container = document.getElementById('toast-container');
    container.innerHTML = '';

    const toast = document.createElement('div');
    toast.className = 'toast' + (isError ? ' error' : '');
    toast.innerHTML = `<span>${message}</span>`;

    container.appendChild(toast);
    container.style.display = 'flex';

    setTimeout(() => {
        closeStatus();
    }, 1500);
}

function setStatus(text, isError) {
    const container = document.getElementById('toast-container');

    // Clear any existing toast
    if (toastTimeout) {
        clearTimeout(toastTimeout);
        toastTimeout = null;
    }
    container.innerHTML = '';
    container.style.display = 'none';

    if (!text) return;

    // Create toast element
    const toast = document.createElement('div');
    toast.className = 'toast' + (isError ? ' error' : '');
    toast.innerHTML = '<span>' + text + '</span><span class="toast-close" onclick="closeStatus()">×</span>';

    container.appendChild(toast);
    container.style.display = 'flex';

    // Auto close based on message type
    // Normal messages: 1.5 seconds, Error messages: 3 seconds
    const displayTime = isError ? 3000 : 1500;
    toastTimeout = setTimeout(() => {
        closeStatus();
    }, displayTime);
}

function closeStatus() {
    if (toastTimeout) {
        clearTimeout(toastTimeout);
        toastTimeout = null;
    }
    document.getElementById('toast-container').style.display = 'none';
}

function showClearModal() {
    if (!currentChat) return;
    document.getElementById('clear-chat-name').textContent = currentChat;
    // Reset the checkbox
    document.getElementById('clear-all-records').checked = false;
    document.getElementById('clear-modal').style.display = 'flex';
}

function hideClearModal() {
    document.getElementById('clear-modal').style.display = 'none';
}

// Quick clear context without modal (Ctrl+K shortcut) - only clears server context, keeps local data
async function quickClearContext() {
    if (!currentChat) {
        showToast('Please select a chat first', true);
        return;
    }

    // Don't allow clearing while AI is generating a response
    if (isGenerating) {
        showToast('Cannot clear context while AI is replying', true);
        return;
    }

    // Send clear message to server (only clears conversation context)
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'clear', payload: { chat_name: currentChat } }));
        showToast('Conversation context cleared (local data preserved)', false);
    } else {
        showToast('WebSocket not connected', true);
    }
}

// Quick clear context + local data (Ctrl/Cmd+Shift+K shortcut) - clears server context AND local storage
async function quickClearContextAndLocal() {
    if (!currentChat) {
        showToast('Please select a chat first', true);
        return;
    }

    // Don't allow clearing while AI is generating a response
    if (isGenerating) {
        showToast('Cannot clear context while AI is replying', true);
        return;
    }

    // Send clear message to server
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'clear', payload: { chat_name: currentChat } }));
    } else {
        showToast('WebSocket not connected', true);
        return;
    }

    // 清空消息展示区
    const messagesContainer = document.getElementById('messages');
    if (messagesContainer) {
        messagesContainer.innerHTML = '';
    }
    // 清空后无 scroll 事件，重置滚动状态以隐藏"一键到底"按钮
    if (window.ScrollHandler) window.ScrollHandler.reset();
    // 清除本地存储（IndexedDB + localStorage）
    await window.MessageHistory.clearHistory();
    showToast('Conversation context and local data cleared', false);
}

async function confirmClear() {
    const clearAllRecords = document.getElementById('clear-all-records').checked;

    // 发送 clear 消息到服务器（服务端不再携带 context）
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'clear', payload: { chat_name: currentChat } }));
    }

    // 勾选时：清空消息展示 + 删除本地存储记录
    if (clearAllRecords) {
        // 清空消息展示区
        const messagesContainer = document.getElementById('messages');
        if (messagesContainer) {
            messagesContainer.innerHTML = '';
        }
        // 清空后无 scroll 事件，重置滚动状态以隐藏"一键到底"按钮
        if (window.ScrollHandler) window.ScrollHandler.reset();
        // 清除历史记录（IndexedDB + localStorage）
        await window.MessageHistory.clearHistory();
        // Badge will be updated when we receive cleared message from server
    }
    // 不勾选时：只发送 clear 消息，不清空展示，不删记录

    hideClearModal();
}

// Keep session - execute session keep hook
function keepSession() {
    if (!currentChat) {
        showToast('Please select a chat first', true);
        return;
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'keep', payload: { chat_name: currentChat } }));
        showToast('Executing keep hook...', false);
    } else {
        showToast('WebSocket not connected', true);
    }
}

// autoResize function removed - input box height is now fixed via CSS

function handleKeyDown(e) {
    const input = document.getElementById('message-input');
    if (!input) return;

    // Quick phrases panel keyboard navigation (handles keys when panel is visible)
    if (window.QuickPhrases && window.QuickPhrases.isVisible()) {
        var handled = window.QuickPhrases.handleKeyDown(e);
        if (handled) return;
    }

    // Ctrl/Cmd+Shift+K = clear conversation context AND local data (localStorage + IndexedDB)
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        quickClearContextAndLocal();
        return;
    }

    // Ctrl+K / Cmd+K = clear conversation context (without deleting local data)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        quickClearContext();
        return;
    }

    // Enter without shift = send
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
        return;
    }

    // Arrow Left = show quick phrases panel (only when input is empty)
    if (e.key === 'ArrowLeft') {
        var isEmpty = input.value.length === 0;
        if (isEmpty && !e.shiftKey && window.QuickPhrases) {
            e.preventDefault();
            window.QuickPhrases.show();
            return;
        }
    }

    // Arrow Up = navigate to older history (only when input is empty or at cursor start)
    if (e.key === 'ArrowUp') {
        // Only navigate history when:
        // 1. Input is empty, OR
        // 2. Cursor is at the start and user is not selecting text
        var isSelection = window.getSelection().toString().length > 0;
        var hasContent = input.value.length > 0;
        var atStart = input.selectionStart === 0;

        if ((!hasContent || (atStart && !isSelection)) && !e.shiftKey) {
            e.preventDefault();
            window.InputHistory.navigateHistory(-1);  // -1 = show older entries (decreasing index)
        }
        return;
    }

    // Arrow Down = navigate to newer history
    if (e.key === 'ArrowDown') {
        // Only navigate history when:
        // 1. Input is empty, OR
        // 2. Cursor is at the end and user is not selecting text
        var isSelectionDown = window.getSelection().toString().length > 0;
        var hasContentDown = input.value.length > 0;
        var atEnd = input.selectionEnd === input.value.length;

        if ((!hasContentDown || (atEnd && !isSelectionDown)) && !e.shiftKey) {
            e.preventDefault();
            window.InputHistory.navigateHistory(1);  // 1 = show newer entries (increasing index)
        }
        return;
    }

    // Escape = cancel history navigation, restore last input
    if (e.key === 'Escape') {
        if (window.InputHistory.getHistoryIndex() !== -1) {
            window.InputHistory.resetHistoryNavigation();
            input.value = '';
        }
        return;
    }

    // When user starts typing, reset history navigation and hide regenerate button
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        // Hide quick phrases panel when typing
        if (window.QuickPhrases && window.QuickPhrases.isVisible()) {
            window.QuickPhrases.hide();
        }
        if (window.InputHistory.getHistoryIndex() !== -1) {
            window.InputHistory.resetHistoryNavigation();
        }
        // Note: regenerate button will be hidden when user actually sends a new message
        // in sendMessage(), not when they just start typing. This allows the button
        // to persist during interaction (like when typing but not sending).
    }
}

// Mobile keyboard adaptation
let lastViewportHeight = window.innerHeight;
// Track the keyboard state so we only act on the show/hide TRANSITION.
// While the keyboard stays open, visualViewport fires 'scroll' events on
// every user scroll of the message list; reacting to those with a forced
// scroll-to-bottom fights the user's touch scroll.
let keyboardWasShown = false;

function handleViewportChange() {
    const viewport = window.visualViewport;
    const viewportHeight = viewport ? viewport.height : window.innerHeight;
    const chatPanel = document.getElementById('chat-panel');

    // The mobile browser may scroll the layout viewport when the keyboard
    // opens (dragging the page up and exposing the background). Always pin
    // the window back to the origin so accidental drags can't move the page.
    if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
    }

    // Always keep chat-panel height in sync with actual viewport
    if (chatPanel && chatPanel.style.display !== 'none') {
        chatPanel.style.height = viewportHeight + 'px';
    }

    if (!viewport) return;

    // Detect keyboard show/hide by comparing viewport height change
    const heightDiff = lastViewportHeight - viewportHeight;
    const isKeyboardShown = heightDiff > 150; // Keyboard typically takes >150px

    if (isKeyboardShown && !keyboardWasShown) {
        // Keyboard is shown - scroll to make input visible
        const inputArea = document.getElementById('input-area');
        if (inputArea) {
            // Use setTimeout to allow keyboard animation completes
            setTimeout(() => {
                inputArea.scrollIntoView({ behavior: 'smooth', block: 'end' });
                // Also scroll messages to bottom (force scroll for keyboard)
                scrollToBottom(true);
            }, 100);
        }
    } else if (!isKeyboardShown && keyboardWasShown) {
        // Keyboard just hidden - restore layout
        setTimeout(() => {
            const messages = document.getElementById('messages');
            if (messages) {
                messages.style.height = 'auto';
            }
        }, 100);
    }

    keyboardWasShown = isKeyboardShown;
    lastViewportHeight = viewportHeight;
}

// Listen for visualViewport changes (mobile keyboard)
if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleViewportChange);
    window.visualViewport.addEventListener('scroll', handleViewportChange);
}

// Also listen to window resize for keyboard show/hide
window.addEventListener('resize', handleViewportChange);

// Initialize scroll detection - delegated to scroll-handler.js
function initScrollDetection() {
    window.ScrollHandler.init();
}

// Focus input when keyboard is shown on mobile
const messageInput = document.getElementById('message-input');
if (messageInput) {
    messageInput.addEventListener('focus', function () {
        // Small delay to allow keyboard to start appearing
        setTimeout(() => smartScrollToBottom(), 300);
    });

    // Handle paste event for image upload from clipboard
    messageInput.addEventListener('paste', function (e) {
        const items = e.clipboardData?.items;
        if (!items) return;

        // Find image items in clipboard
        const imageItems = Array.from(items).filter(item => item.type.startsWith('image/'));

        if (imageItems.length > 0) {
            e.preventDefault();

            // Process each image
            imageItems.forEach(item => {
                const file = item.getAsFile();
                if (file) {
                    window.FileUploadHandler.handleFiles([file]);
                }
            });

            showToast(`Pasted ${imageItems.length} image(s) from clipboard`, false);
        }
    });
}

// Image preview functions have been moved to image-preview.js module

// Mobile double-tap to clear context (similar to desktop Ctrl+K)
// Only active on mobile devices, and disabled during AI response generation
// Uses swipe detection: a "tap" is only counted if the finger stays mostly in place
// during the entire touch (touchstart -> touchend movement < SWIPE_THRESHOLD).
// This prevents false double-tap triggers when the user is scrolling quickly.
(function initMobileDoubleTapClear() {
    let lastTapTime = 0;
    const DOUBLE_TAP_THRESHOLD = 400; // ms between taps
    const DOUBLE_TAP_DISTANCE = 30;   // max pixels between tap positions
    const SWIPE_THRESHOLD = 15;       // max movement during a single touch to count as tap

    let lastTapX = 0;
    let lastTapY = 0;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchHasMoved = false;

    // Attach to the messages area - the main content region
    const messagesEl = document.getElementById('messages');
    if (!messagesEl) return;

    messagesEl.addEventListener('touchstart', function (e) {
        // Only handle single-finger taps
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchHasMoved = false;
    }, { passive: true });

    messagesEl.addEventListener('touchmove', function (e) {
        if (touchHasMoved) return;
        const touch = e.touches[0];
        const dx = Math.abs(touch.clientX - touchStartX);
        const dy = Math.abs(touch.clientY - touchStartY);
        if (dx > SWIPE_THRESHOLD || dy > SWIPE_THRESHOLD) {
            touchHasMoved = true;
        }
    }, { passive: true });

    messagesEl.addEventListener('touchend', function (e) {
        // Only on mobile devices
        if (!isMobileDevice()) return;

        // Skip if this touch was a swipe (not a stationary tap)
        if (touchHasMoved) return;

        // Don't trigger if user is interacting with buttons, links, inputs, etc.
        const target = e.target;
        if (target.closest('button') || target.closest('a') ||
            target.closest('input') || target.closest('textarea') ||
            target.closest('pre') || target.closest('code') ||
            target.closest('img') || target.closest('.user-files') ||
            target.closest('.copy-btn') || target.closest('.code-copy-btn') ||
            target.closest('.regen-btn')) {
            return;
        }

        const now = Date.now();
        const touch = e.changedTouches[0];
        const tapX = touch.clientX;
        const tapY = touch.clientY;

        const timeDiff = now - lastTapTime;
        const distX = Math.abs(tapX - lastTapX);
        const distY = Math.abs(tapY - lastTapY);

        if (timeDiff < DOUBLE_TAP_THRESHOLD && timeDiff > 0 &&
            distX < DOUBLE_TAP_DISTANCE && distY < DOUBLE_TAP_DISTANCE) {
            // Double tap detected
            e.preventDefault();
            quickClearContext();
            // Reset to prevent triple-tap
            lastTapTime = 0;
        } else {
            lastTapTime = now;
            lastTapX = tapX;
            lastTapY = tapY;
        }
    }, { passive: false });
})();

// Pre-paint preview (paired with the `auto-enter` class set by the inline
// script in index.html): fill in the restored chat's name/title immediately
// so the first frames already show the chat page instead of the selection page.
if (window.__autoEnterChat) {
    applyChatHeader(window.__autoEnterChat);
}

init();