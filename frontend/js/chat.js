/**
 * chat.js — Chat UI controller for Project Nana.
 * Manages message rendering, markdown formatting, and scroll behavior.
 */

const ChatUI = {
    messagesEl: null,
    welcomeScreen: null,
    isStreaming: false,
    currentStreamEl: null,

    init() {
        this.messagesEl = document.getElementById('messages');
        this.welcomeScreen = document.getElementById('welcomeScreen');
    },

    /** Hide welcome screen and show messages */
    hideWelcome() {
        if (this.welcomeScreen) {
            this.welcomeScreen.style.display = 'none';
        }
    },

    /** Show welcome screen (for new chat) */
    showWelcome() {
        if (this.welcomeScreen) {
            const greetings = [
                "Hello! I'm Nana",
                "Hey there! Ready to build something cool?",
                "Hi! How can I help you today?",
                "Welcome back! What are we working on?",
                "Hey! Ask me anything, I'm ready."
            ];
            const greeting = greetings[Math.floor(Math.random() * greetings.length)];
            
            const headingEl = this.welcomeScreen.querySelector('h2');
            if (headingEl) {
                headingEl.textContent = greeting;
            }
            
            const cardPool = [
                { icon: "🎨", label: "Generate an image", action: "window.setPrompt('Generate a detailed 3D concept art sheet of a futuristic companion')" },
                { icon: "📸", label: "Analyze screenshot", action: "window.captureAndSend()" },
                { icon: "💬", label: "Let's chat", action: "window.setPrompt('Hello Nana! How are you doing today?')" },
                { icon: "🧠", label: "Deep reasoning", action: "window.setPrompt('Let\\'s analyze a complex topic together')" },
                { icon: "🎙️", label: "Voice talk", action: "const m = document.getElementById('btnMicToggle'); if (m) m.click();" }
            ];
            
            // Pick 3 random cards using Fisher-Yates shuffle
            const shuffled = [...cardPool];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const selectedCards = shuffled.slice(0, 3);
            
            const cardsContainer = this.welcomeScreen.querySelector('.welcome-cards');
            if (cardsContainer) {
                cardsContainer.innerHTML = selectedCards.map(card => `
                    <button class="welcome-card" onclick="${card.action}">
                        <span class="card-icon">${card.icon}</span>
                        <span>${card.label}</span>
                    </button>
                `).join('');
            }
            this.welcomeScreen.style.display = 'flex';
        }
    },

    /** Clear all messages */
    clear() {
        // Remove all message elements but keep welcome screen
        const messages = this.messagesEl.querySelectorAll('.message');
        messages.forEach(m => m.remove());
    },

    /**
     * Add a message bubble to the chat.
     * @param {string} role - 'user' or 'assistant'
     * @param {string} content - Message text
     * @param {string|null} imageB64 - Optional screenshot to show
     * @returns {HTMLElement} The message text element (for streaming updates)
     */
    addMessage(role, content, imageB64 = null) {
        this.hideWelcome();

        const msgEl = document.createElement('div');
        msgEl.className = `message ${role}`;

        let userName = 'You';
        let userAvatar = null;
        if (window.SettingsManager) {
            userName = window.SettingsManager.getUserName() || 'You';
            userAvatar = window.SettingsManager.getUserAvatar();
        }

        let avatarContent = '✦';
        if (role === 'user') {
            if (userAvatar) {
                avatarContent = `<img src="${userAvatar}" class="user-avatar-img" alt="${userName}">`;
            } else {
                avatarContent = (userName.charAt(0) || 'Y').toUpperCase();
            }
        }

        let imageHtml = '';
        if (imageB64 && role === 'user') {
            const src = imageB64.startsWith('data:') ? imageB64 : `data:image/jpeg;base64,${imageB64}`;
            imageHtml = `<img class="message-screenshot" src="${src}" alt="Screenshot">`;
        }

        msgEl.innerHTML = `
            <div class="message-avatar">${avatarContent}</div>
            <div class="message-content">
                <div class="message-role">${role === 'user' ? userName : 'Nana'}</div>
                ${imageHtml}
                <div class="message-text">${this.formatMarkdown(content)}</div>
            </div>
        `;

        this.messagesEl.appendChild(msgEl);
        this.scrollToBottom();

        return msgEl.querySelector('.message-text');
    },

    /**
     * Start streaming an assistant message.
     * Returns functions to append tokens and finish.
     */
    startStream() {
        this.isStreaming = true;
        const textEl = this.addMessage('assistant', '');
 
        // Show thinking dots initially
        textEl.innerHTML = '<div class="thinking-dots"><span></span><span></span><span></span></div>';
        let rawContent = '';
        let firstToken = true;
 
        return {
            /** Append a token to the stream */
            append: (token, modelName) => {
                if (firstToken) {
                    textEl.innerHTML = '';
                    firstToken = false;
                }
                rawContent += token;
                
                if (modelName) {
                    let modelSec = textEl.querySelector(`[data-model="${modelName}"]`);
                    if (!modelSec) {
                        modelSec = document.createElement('div');
                        modelSec.setAttribute('data-model', modelName);
                        modelSec.className = 'council-model-section';
                        modelSec.style.cssText = 'margin-bottom: 20px; border-left: 2px solid var(--accent); padding-left: 10px;';
 
                        const chip = document.createElement('div');
                        chip.className = 'council-model-chip';
                        chip.style.cssText = 'display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 12px; background: rgba(124, 106, 239, 0.15); color: var(--accent); margin-bottom: 6px;';
                        chip.textContent = modelName;
 
                        const contentDiv = document.createElement('div');
                        contentDiv.className = 'council-model-content';
                        contentDiv.style.cssText = 'color: var(--text-primary); line-height: 1.5;';
 
                        modelSec.appendChild(chip);
                        modelSec.appendChild(contentDiv);
                        textEl.appendChild(modelSec);
                    }
                    
                    const contentDiv = modelSec.querySelector('.council-model-content');
                    if (contentDiv) {
                        let text = contentDiv.getAttribute('data-raw') || '';
                        text += token;
                        contentDiv.setAttribute('data-raw', text);
                        contentDiv.innerHTML = this.formatMarkdown(text);
                    }
                } else {
                    textEl.innerHTML = this.formatMarkdown(rawContent);
                }
                this.scrollToBottom();
            },
            /** Finish the stream */
            finish: () => {
                this.isStreaming = false;
                this.scrollToBottom();
                return rawContent;
            },
            /** Get raw content */
            getContent: () => rawContent,
        };
    },

    /**
     * Markdown → HTML formatter.
     * Extracts code blocks before HTML escaping to prevent double-escaping,
     * formats inline styles, and properly wraps both <ul> and <ol> list items.
     */
    formatMarkdown(text) {
        if (!text) return '';

        let html = text;

        // 1. Extract & placeholder code blocks so code contents are not mangled by prose markdown rules
        const codeBlocks = [];
        html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
            const index = codeBlocks.length;
            const escapedCode = code.trim()
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            const codeHtml = `<div class="code-block-wrapper"><pre><code class="language-${lang || 'text'}">${escapedCode}</code></pre></div>`;
            codeBlocks.push(codeHtml);
            return `___CODE_BLOCK_${index}___`;
        });

        // 2. Escape HTML entities in prose
        html = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        // 3. Inline code: `code`
        html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

        // 4. Bold: **text**
        html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

        // 5. Italic: *text*
        html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');

        // 6. Unordered lists: - item or * item -> <ul><li>...</li></ul>
        html = html.replace(/^[\-\*] (.+)$/gm, '<ul-li>$1</ul-li>');
        html = html.replace(/(<ul-li>[\s\S]*?<\/ul-li>\n?)+/g, (match) => {
            const items = match.replace(/<ul-li>/g, '<li>').replace(/<\/ul-li>/g, '</li>');
            return `<ul>${items}</ul>`;
        });

        // 7. Ordered lists: 1. item -> <ol><li>...</li></ol>
        html = html.replace(/^\d+\. (.+)$/gm, '<ol-li>$1</ol-li>');
        html = html.replace(/(<ol-li>[\s\S]*?<\/ol-li>\n?)+/g, (match) => {
            const items = match.replace(/<ol-li>/g, '<li>').replace(/<\/ol-li>/g, '</li>');
            return `<ol>${items}</ol>`;
        });

        // 8. Line breaks & Paragraphs
        html = html.replace(/\n\n/g, '</p><p>');
        html = html.replace(/\n/g, '<br>');

        // 9. Restore code blocks
        codeBlocks.forEach((block, idx) => {
            html = html.replace(`___CODE_BLOCK_${idx}___`, block);
        });

        // Wrap in paragraph if not already wrapped
        if (!html.startsWith('<')) {
            html = `<p>${html}</p>`;
        }

        return html;
    },

    /** Scroll chat to bottom smoothly */
    scrollToBottom() {
        const container = document.getElementById('messagesContainer');
        requestAnimationFrame(() => {
            container.scrollTop = container.scrollHeight;
        });
    },

    /**
     * Load and display existing conversation messages.
     * @param {Array} messages - Array of message objects
     */
    loadMessages(messages) {
        this.clear();
        this.hideWelcome();
        messages.forEach(msg => {
            this.addMessage(msg.role, msg.content);
        });
    },
};
