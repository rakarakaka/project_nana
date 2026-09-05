/**
 * app.js — Main application controller for Project Nana.
 * Wires together the API client, Chat UI, sidebar, and screenshot logic.
 */

// ─── State ───────────────────────────────────────────────────────────────────
let currentConversationId = null;
let pendingScreenshot = null;  // base64 string of attached screenshot
let selectedCouncilModels = [];
let statusPollInterval = null;

// ─── DOM References ──────────────────────────────────────────────────────────
const messageInput = document.getElementById('messageInput');
const btnSend = document.getElementById('btnSend');
const btnNewChat = document.getElementById('btnNewChat');
const btnToggleSidebar = document.getElementById('btnToggleSidebar');
const screenshotPreview = document.getElementById('screenshotPreview');
const screenshotImage = document.getElementById('screenshotImage');
const btnRemoveScreenshot = document.getElementById('btnRemoveScreenshot');
const conversationList = document.getElementById('conversationList');
const chatTitle = document.getElementById('chatTitle');
const sidebar = document.getElementById('sidebar');
const statusDot = document.querySelector('.status-dot');
const statusText = document.querySelector('.status-text');
const imageInput = document.getElementById('imageInput');
const ggufInput = document.getElementById('ggufInput');
const chkCouncilMode = document.getElementById('chkCouncilMode');

// Model Picker DOM
const btnModelSelect = document.getElementById('btnModelSelect');
const selectedModelText = document.getElementById('selectedModelText');
const modelPickerPopover = document.getElementById('modelPickerPopover');
const modelSearchInput = document.getElementById('modelSearchInput');
const modelPickerList = document.getElementById('modelPickerList');
let availableModelsList = [];
let currentSelectedModel = null;

const noModelBanner = document.getElementById('noModelBanner');

function updateNoModelBanner(show) {
    if (!noModelBanner) return;
    if (show) noModelBanner.classList.remove('hidden');
    else noModelBanner.classList.add('hidden');
}

/**
 * Called when model list changes (from Model manager or initial load).
 */
window.onModelsListUpdated = function (models, settings) {
    const list = models || [];
    // Only chat/reasoning/text GGUF models belong in the chat picker
    const chatModels = list.filter((m) => {
        const t = (m.modelType || 'chat').toLowerCase();
        return t === 'chat' || t === 'reasoning' || t === 'text' || t === 'code';
    });
    availableModelsList = chatModels.map((m) => ({
        id: m.relativePath,
        name: m.displayName || m.fileName,
        runtime: 'standalone',
        size: m.size,
        quantization: m.quantization,
        modelType: m.modelType || 'chat',
        pathLabel: m.packagePath || m.relativePath,
        available: m.available,
    }));

    updateNoModelBanner(chatModels.length === 0);

    const saved = localStorage.getItem('selectedModel');
    if (saved && chatModels.some((m) => m.relativePath === saved)) {
        selectModel(saved);
    } else if (settings && settings.defaultModelPath && chatModels.some((m) => m.relativePath === settings.defaultModelPath)) {
        selectModel(settings.defaultModelPath);
    } else if (chatModels.length === 1) {
        selectModel(chatModels[0].relativePath);
    } else if (chatModels.length > 0) {
        selectModel(chatModels[0].relativePath);
    } else {
        currentSelectedModel = null;
        localStorage.removeItem('selectedModel');
        if (selectedModelText) {
            selectedModelText.textContent = 'No model';
        }
    }
    renderModelList(modelSearchInput ? modelSearchInput.value : '');
};

window.onModelLoaded = function (rel) {
    selectModel(rel);
};

window.onModelUnloaded = function () {
    checkStatus();
};

// ─── Initialize ──────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    ChatUI.init();
    if (window.SettingsManager && typeof window.SettingsManager.init === 'function') {
        window.SettingsManager.init();
    }
    if (window.ModelsManager && typeof window.ModelsManager.init === 'function') {
        window.ModelsManager.init();
    }
    ChatUI.showWelcome();
    checkStatus();
    loadModels();
    loadConversations();
    setupEventListeners();

    // Poll status every 30 seconds
    if (statusPollInterval) clearInterval(statusPollInterval);
    statusPollInterval = setInterval(checkStatus, 30000);
    
    // Initial button state
    if (window.updateSendButtonState) window.updateSendButtonState();

    // Initialize view routing
    if (window.setView) window.setView("chat");
});

function setupEventListeners() {
    // Send message
    btnSend.addEventListener('click', sendMessage);

    // Enter to send, Shift+Enter for newline
    messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    // Update send button state
    window.updateSendButtonState = function() {
        if (messageInput.value.trim() || pendingScreenshot) {
            btnSend.disabled = false;
        } else {
            btnSend.disabled = true;
        }
    };

    // Auto-resize textarea
    messageInput.addEventListener('input', () => {
        messageInput.style.height = 'auto';
        messageInput.style.height = Math.min(messageInput.scrollHeight, 200) + 'px';
        window.updateSendButtonState();
    });

    // New chat
    btnNewChat.addEventListener('click', startNewChat);

    // Toggle sidebar
    btnToggleSidebar.addEventListener('click', () => {
        sidebar.classList.toggle('collapsed');
    });

    // Model view route binding
    document.querySelectorAll('.btn-toggle-models, #btnToggleModels').forEach(btn => {
        btn.onclick = (e) => {
            if (e) e.preventDefault();
            if (window.setView) {
                window.setView(window.activeView === "models" ? "chat" : "models");
            }
        };
    });

    // Settings view route binding
    document.querySelectorAll('.btn-toggle-settings, #btnToggleSettings').forEach(btn => {
        btn.onclick = (e) => {
            if (e) e.preventDefault();
            if (window.setView) {
                window.setView(window.activeView === "settings" ? "chat" : "settings");
            }
        };
    });


    // Search chats
    const searchChatsInput = document.getElementById('searchChatsInput');
    if (searchChatsInput) {
        searchChatsInput.addEventListener('input', () => {
            renderConversationList(window.allConversations || []);
        });
    }

    // Remove screenshot
    btnRemoveScreenshot.addEventListener('click', removeScreenshot);

    // Keyboard shortcut: Ctrl+Shift+S for screenshot
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && e.key === 'S') {
            e.preventDefault();
            captureAndSend();
        }
    });

    if (chkCouncilMode) {
        chkCouncilMode.addEventListener('change', () => {
            const isCouncil = chkCouncilMode.checked;
            if (isCouncil) {
                if (currentSelectedModel && !selectedCouncilModels.includes(currentSelectedModel)) {
                    selectedCouncilModels = [currentSelectedModel];
                }
                updateCouncilModelText();
            } else {
                selectedCouncilModels = [];
                selectModel(currentSelectedModel);
            }
            renderModelList(modelSearchInput ? modelSearchInput.value : '');
        });
    }

    // Voice Input (Microphone)
    const btnMicToggle = document.getElementById('btnMicToggle');
    let mediaRecorder = null;
    let audioChunks = [];
    let isRecording = false;

    if (btnMicToggle) {
        btnMicToggle.addEventListener('click', async () => {
            if (!isRecording) {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    audioChunks = [];
                    mediaRecorder = new MediaRecorder(stream);
                    mediaRecorder.ondataavailable = (e) => {
                        if (e.data.size > 0) audioChunks.push(e.data);
                    };
                    mediaRecorder.onstop = async () => {
                        const blob = new Blob(audioChunks, { type: 'audio/webm' });
                        const reader = new FileReader();
                        reader.readAsDataURL(blob);
                        reader.onloadend = async () => {
                            const base64Audio = reader.result;
                            if (messageInput) messageInput.placeholder = 'Transcribing voice...';
                            try {
                                const res = await NanaAPI.transcribeAudio(base64Audio);
                                if (res && res.text) {
                                    messageInput.value = (messageInput.value ? messageInput.value + ' ' : '') + res.text;
                                    window.updateSendButtonState();
                                }
                            } catch (err) {
                                console.error('Voice transcription failed:', err);
                            } finally {
                                if (messageInput) messageInput.placeholder = 'Ask Nana anything...';
                            }
                        };
                    };
                    mediaRecorder.start();
                    isRecording = true;
                    btnMicToggle.classList.add('mic-recording');
                    btnMicToggle.title = 'REC (Recording... Click to stop)';
                } catch (err) {
                    console.error('Microphone access denied:', err);
                    alert('Could not access microphone: ' + err.message);
                }
            } else {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    mediaRecorder.stop();
                    mediaRecorder.stream.getTracks().forEach((t) => t.stop());
                }
                isRecording = false;
                btnMicToggle.classList.remove('mic-recording');
                btnMicToggle.title = 'Voice Input (Microphone)';
            }
        });
    }

    // Media Generation Button
    const btnMediaGen = document.getElementById('btnMediaGen');
    if (btnMediaGen) {
        btnMediaGen.addEventListener('click', async () => {
            if (ChatUI && ChatUI.isStreaming) return;
            const promptText = messageInput.value.trim();
            if (!promptText) {
                messageInput.placeholder = 'Type a description for your image/media first...';
                messageInput.focus();
                return;
            }
            let stream = null;
            try {
                ChatUI.addMessage('user', `🎨 Generate image: ${promptText}`);
                messageInput.value = '';
                window.updateSendButtonState();
                
                stream = ChatUI.startStream();
                stream.append("🎨 *Nana is rendering your image with Diffusers...*\n\n");
                
                const res = await NanaAPI.generateImage({ prompt: promptText, width: 512, height: 512, steps: 4 });
                if (res && res.status === 'success') {
                    const imgHtml = `\n\n![Generated Image](/media/${res.filename})\n\n*Created with prompt:* "${promptText}"`;
                    stream.append(imgHtml);
                } else {
                    stream.append("\n\n⚠️ Media generation output not returned.");
                }
                stream.finish();
            } catch (err) {
                console.error('Media generation failed:', err);
                if (stream) {
                    stream.append(`\n\n⚠️ Image generation error: ${err.message}`);
                    stream.finish();
                } else {
                    ChatUI.addMessage('assistant', `⚠️ Image generation error: ${err.message}`);
                }
            }
        });
    }

    // Model Picker Events
    if (btnModelSelect) {
        btnModelSelect.addEventListener('click', (e) => {
            e.stopPropagation();
            modelPickerPopover.classList.toggle('hidden');
            if (!modelPickerPopover.classList.contains('hidden')) {
                modelSearchInput.value = '';
                modelSearchInput.focus();
                renderModelList();
            }
        });

        // Close when clicking outside
        document.addEventListener('click', (e) => {
            if (!btnModelSelect.contains(e.target) && !modelPickerPopover.contains(e.target)) {
                modelPickerPopover.classList.add('hidden');
            }
        });

        // Close on Escape
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modelPickerPopover.classList.contains('hidden')) {
                modelPickerPopover.classList.add('hidden');
                btnModelSelect.focus();
            }
        });

        // Search filter
        modelSearchInput.addEventListener('input', () => {
            renderModelList(modelSearchInput.value);
        });
    }

    // Image upload from file
    if (imageInput) {
        imageInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) handleImageFile(file);
            imageInput.value = ''; // Reset
        });
    }

    // GGUF Import
    if (ggufInput) {
        ggufInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            
            // In electron, file.path contains absolute path
            const filePath = file.path || file.name; 
            const importLabel = ggufInput.parentElement;
            const textNode = Array.from(importLabel.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
            const originalText = textNode ? textNode.textContent : " Import .gguf (copy to models folder)";
            
            try {
                if (textNode) textNode.textContent = " ⏳ Importing...";
                await NanaAPI.importModel(filePath);
                await loadModels();
                alert("Model imported successfully!");
            } catch (err) {
                alert("Failed to import model: " + err.message);
            } finally {
                if (textNode) textNode.textContent = originalText;
                ggufInput.value = '';
            }
        });
    }

    // Paste image support
    window.addEventListener('paste', (e) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        for (const item of items) {
            if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) handleImageFile(file);
                break; // Handle first image only
            }
        }
    });
}

function handleImageFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        const base64 = e.target.result.split(',')[1]; // Remove data URL prefix
        pendingScreenshot = base64;
        screenshotImage.src = e.target.result;
        screenshotPreview.style.display = 'inline-block';
        messageInput.focus();
        if (!messageInput.value) {
            messageInput.placeholder = 'Ask about this image...';
        }
        if (window.updateSendButtonState) window.updateSendButtonState();
    };
    reader.readAsDataURL(file);
}

// ─── Send Message ────────────────────────────────────────────────────────────
async function sendMessage() {
    const message = messageInput.value.trim();
    if (!message && !pendingScreenshot) return;
    if (ChatUI.isStreaming) return;

    const displayMessage = message || '📸 Analyze this screenshot';



    // Show user message in chat
    ChatUI.addMessage('user', displayMessage, pendingScreenshot);

    // Clear input
    messageInput.value = '';
    messageInput.style.height = 'auto';
    if (window.updateSendButtonState) window.updateSendButtonState();

    // Start streaming assistant response
    const stream = ChatUI.startStream();

    // Build request
    const isCouncil = chkCouncilMode && chkCouncilMode.checked;
    const params = {
        message: displayMessage,
        conversation_id: currentConversationId,
        model: currentSelectedModel
    };
    if (isCouncil) {
        params.council_mode = true;
        params.models = selectedCouncilModels.length > 0 ? selectedCouncilModels : [currentSelectedModel];
    }
    
    if (pendingScreenshot) {
        params.image_base64 = pendingScreenshot;
        removeScreenshot();
    }

    // Call API with SSE streaming
    await NanaAPI.chat(
        params,
        // onToken
        (token, model) => {
            stream.append(token, model);
        },
        // onDone
        (convId) => {
            const rawContent = stream.finish();
            currentConversationId = convId;
            btnSend.disabled = false;
            messageInput.focus();
            loadConversations(); // Refresh sidebar
        },
        // onError
        (error) => {
            stream.append(`\n\n⚠️ Error: ${error}`);
            stream.finish();
            btnSend.disabled = false;
        }
    );
}

// ─── Screenshot ──────────────────────────────────────────────

async function captureAndSend() {
    try {
        const result = await NanaAPI.captureScreenshot();

        if (result.error) {
            alert('Screenshot failed: ' + result.error);
            return;
        }

        pendingScreenshot = result.image_base64;
        screenshotImage.src = `data:image/png;base64,${result.image_base64}`;
        screenshotPreview.style.display = 'inline-block';

        // Focus input so user can add a message
        messageInput.focus();
        messageInput.placeholder = 'Ask about this screenshot...';
        if (window.updateSendButtonState) window.updateSendButtonState();
    } catch (e) {
        alert('Screenshot capture failed: ' + e.message);
    }
}

function removeScreenshot() {
    pendingScreenshot = null;
    screenshotPreview.style.display = 'none';
    screenshotImage.src = '';
    messageInput.placeholder = 'Ask Nana anything...';
    if (window.updateSendButtonState) window.updateSendButtonState();
}

// ─── Conversations ───────────────────────────────────────────────────────────
async function loadConversations() {
    try {
        const data = await NanaAPI.listConversations();
        window.allConversations = data.conversations || [];
        renderConversationList(window.allConversations);
    } catch (e) {
        console.error('Failed to load conversations:', e);
    }
}

function renderConversationList(conversations) {
    const query = (document.getElementById('searchChatsInput')?.value || '').toLowerCase();
    const filtered = conversations.filter(conv => (conv.title || '').toLowerCase().includes(query));

    conversationList.innerHTML = '';

    if (filtered.length === 0) {
        conversationList.innerHTML = '<p style="padding:16px;color:var(--text-muted);font-size:12px;text-align:center;">No conversations found</p>';
        return;
    }

    filtered.forEach(conv => {
        const el = document.createElement('div');
        el.className = `conv-item ${conv.id === currentConversationId ? 'active' : ''}`;
        el.innerHTML = `
            <span class="conv-title">${escapeHtml(conv.title)}</span>
            <button class="conv-delete" title="Delete" onclick="event.stopPropagation(); deleteConv('${conv.id}')">🗑</button>
        `;
        el.addEventListener('click', () => loadConversation(conv.id));
        conversationList.appendChild(el);
    });
}

async function loadConversation(id) {
    try {
        const data = await NanaAPI.getConversation(id);
        currentConversationId = id;
        ChatUI.loadMessages(data.messages || []);
        
        const convObj = (window.allConversations || []).find(c => c.id === id);
        chatTitle.textContent = data.title || (convObj && convObj.title) || data.messages?.[0]?.content?.slice(0, 50) || 'Chat';
        
        loadConversations(); // Refresh active state
        if (window.setView) {
            window.setView("chat");
        }

    } catch (e) {
        console.error('Failed to load conversation:', e);
    }
}

async function deleteConv(id) {
    if (!confirm('Delete this conversation?')) return;
    try {
        await NanaAPI.deleteConversation(id);
        if (currentConversationId === id) {
            startNewChat();
        }
        loadConversations();
    } catch (e) {
        console.error('Failed to delete conversation:', e);
        alert('Could not delete conversation: ' + (e.message || e));
    }
}

function startNewChat() {
    currentConversationId = null;
    chatTitle.textContent = 'New Chat';
    ChatUI.clear();
    ChatUI.showWelcome();
    removeScreenshot();

    messageInput.focus();
    loadConversations();
    if (window.setView) {
        window.setView("chat");
    }
}
window.startNewChat = startNewChat;

// ─── Status ──────────────────────────────────────────────────────────────────
let consecutiveStatusErrors = 0;

async function checkStatus() {
    try {
        const status = await NanaAPI.getStatus();
        consecutiveStatusErrors = 0; // Reset counter on success
        const isLoaded = status.model_loaded !== undefined ? status.model_loaded : status.standalone_loaded;
        const loadedModelName = status.loaded_model || status.standalone_model;

        if (!status.standalone_available) {
            statusDot.className = 'status-dot offline';
            statusText.textContent = 'Runtime unavailable';
        } else if (!status.model_count) {
            statusDot.className = 'status-dot offline';
            statusText.textContent = 'No GGUF models';
        } else if (isLoaded) {
            statusDot.className = 'status-dot online';
            statusText.textContent = loadedModelName ? `Online (${loadedModelName})` : 'Local model loaded';
        } else {
            statusDot.className = 'status-dot offline';
            statusText.textContent = 'Ready (no model loaded)';
        }
    } catch (err) {
        consecutiveStatusErrors++;
        statusDot.className = 'status-dot offline';
        const errMsg = (err && (err.message || String(err))) || '';

        if (errMsg.includes('401') || errMsg.includes('Unauthorized')) {
            statusText.textContent = 'Unauthorized (401)';
            if (statusPollInterval) {
                console.warn('Status check returned 401 Unauthorized. Pausing status polling guard.');
                clearInterval(statusPollInterval);
                statusPollInterval = null;
            }
        } else {
            statusText.textContent = 'Backend offline';
            if (consecutiveStatusErrors >= 5 && statusPollInterval) {
                console.warn('Multiple consecutive status check failures. Pausing status polling interval.');
                clearInterval(statusPollInterval);
                statusPollInterval = null;
            }
        }
    }
}



async function loadModels() {
    try {
        await NanaAPI.scanModels();
        const data = await NanaAPI.getModels();
        if (typeof window.onModelsListUpdated === 'function') {
            window.onModelsListUpdated(data.models || [], data.settings || {});
        }
    } catch (e) {
        console.error('Failed to load models:', e);
        updateNoModelBanner(true);
    }
}

function updateCouncilModelText() {
    if (selectedModelText) {
        if (selectedCouncilModels.length === 0) {
            selectedModelText.innerHTML = `<span style="color:var(--text-muted);">No models selected</span>`;
        } else if (selectedCouncilModels.length === 1) {
            const m = availableModelsList.find(x => x.id === selectedCouncilModels[0]);
            const name = m ? m.name : selectedCouncilModels[0];
            selectedModelText.innerHTML = `${escapeHtml(name)} <span title="Council Mode Active">👥</span>`;
        } else {
            selectedModelText.innerHTML = `${selectedCouncilModels.length} models selected <span title="Council Mode Active">👥</span>`;
        }
    }
}

function renderModelList(filter = '') {
    if (!modelPickerList) return;
    modelPickerList.innerHTML = '';
    
    const term = filter.toLowerCase();
    const filtered = availableModelsList.filter(
        (m) => m.name.toLowerCase().includes(term) || m.id.toLowerCase().includes(term)
    );

    const isCouncil = chkCouncilMode && chkCouncilMode.checked;

    if (filtered.length === 0) {
        modelPickerList.innerHTML =
            '<div style="padding:12px;text-align:center;color:var(--text-muted);font-size:12px;">No models found</div>';
        return;
    }

    function highlightMatch(str, q) {
        if (!q || !str) return escapeHtml(str || '');
        const escaped = escapeHtml(str);
        const termEscaped = escapeHtml(q);
        const reg = new RegExp(`(${termEscaped.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')})`, 'gi');
        return escaped.replace(reg, '<span style="color:var(--accent,#7c6aef);font-weight:600;">$1</span>');
    }

    filtered.forEach((modelObj) => {
        let displayName = modelObj.name;

        const runtimeTag = modelObj.modelType === 'vision'
            ? '<span style="background:var(--accent);color:#fff;padding:2px 4px;border-radius:4px;font-size:9px;margin-left:4px;">VISION</span>'
            : '<span style="background:var(--accent);color:#fff;padding:2px 4px;border-radius:4px;font-size:9px;margin-left:4px;">GGUF</span>';

        const isActive = isCouncil 
            ? selectedCouncilModels.includes(modelObj.id)
            : modelObj.id === currentSelectedModel;

        const el = document.createElement('div');
        el.className = `model-picker-item ${isActive ? 'active' : ''}`;
        el.innerHTML = `
            <div class="model-item-info">
                <span class="model-item-name">${highlightMatch(displayName, term)} ${runtimeTag}</span>
                <span class="model-item-tag">${highlightMatch(modelObj.pathLabel || modelObj.id, term)}${modelObj.available ? ' - ready' : ''}</span>
            </div>
            <svg class="model-item-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        `;

        el.addEventListener('click', (e) => {
            if (isCouncil) {
                e.stopPropagation(); // Keep popover open
                const idx = selectedCouncilModels.indexOf(modelObj.id);
                if (idx > -1) {
                    selectedCouncilModels.splice(idx, 1);
                } else {
                    selectedCouncilModels.push(modelObj.id);
                }
                updateCouncilModelText();
                renderModelList(modelSearchInput ? modelSearchInput.value : '');
            } else {
                selectModel(modelObj.id);
                modelPickerPopover.classList.add('hidden');
            }
        });

        modelPickerList.appendChild(el);
    });
}

function selectModel(modelId) {
    if (!modelId) return;
    currentSelectedModel = modelId;
    localStorage.setItem('selectedModel', modelId);

    if (selectedModelText) {
        const modelObj = availableModelsList.find((m) => m.id === modelId);
        let displayName = modelObj ? modelObj.name : modelId;

        const title = modelObj && modelObj.modelType === 'vision' ? 'Local vision GGUF package' : 'Local GGUF';
        selectedModelText.innerHTML = `${escapeHtml(displayName)} <span title="${title}">⚡</span>`;
    }

    renderModelList(modelSearchInput ? modelSearchInput.value : '');
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function setPrompt(text) {
    messageInput.value = text;
    messageInput.focus();
    if (window.updateSendButtonState) window.updateSendButtonState();
}
window.setPrompt = setPrompt;
window.captureAndSend = captureAndSend;
window.getCurrentConversationId = () => currentConversationId;
window.setCurrentConversationId = (id) => {
    currentConversationId = id || null;
};
window.refreshConversations = loadConversations;

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ─── Terminal Execution (removed — terminal feature was removed) ──────────────

// ─── Routing / View State ───────────────────────────────────────────────────
window.activeView = "chat";

window.setView = function(view) {
    try {
        window.activeView = view;

        const chatArea = document.querySelector('.chat-area');
        const settingsPage = document.getElementById('settingsPage');
        const modelsPage = document.getElementById('modelsPage');

        // Default: hide everything
        if (chatArea) chatArea.classList.add('hidden');
        if (settingsPage) settingsPage.classList.add('hidden');
        if (modelsPage) {
            modelsPage.classList.add('hidden');
            try {
                if (window.ModelsManager && typeof window.ModelsManager.stopStatusPolling === 'function') {
                    window.ModelsManager.stopStatusPolling();
                }
            } catch (e) {
                console.error("Error stopping status polling:", e);
            }
        }

        // Remove active styles from sidebar buttons
        document.getElementById('btnToggleSettings')?.classList.remove('active');
        document.getElementById('btnToggleModels')?.classList.remove('active');

        if (view === "chat") {
            if (chatArea) chatArea.classList.remove('hidden');
        } else if (view === "settings") {
            if (settingsPage) settingsPage.classList.remove('hidden');
            document.getElementById('btnToggleSettings')?.classList.add('active');
            try {
                if (window.SettingsManager && typeof window.SettingsManager.loadAll === 'function') {
                    window.SettingsManager.loadAll();
                }
            } catch (e) {
                console.error("Error loading settings:", e);
            }
        } else if (view === "models") {
            if (modelsPage) modelsPage.classList.remove('hidden');
            document.getElementById('btnToggleModels')?.classList.add('active');
            try {
                if (window.ModelsManager) {
                    if (typeof window.ModelsManager.refresh === 'function') {
                        window.ModelsManager.refresh().catch(err => console.error("ModelsManager refresh error:", err));
                    }
                    if (typeof window.ModelsManager.startStatusPolling === 'function') {
                        window.ModelsManager.startStatusPolling();
                    }
                }
            } catch (e) {
                console.error("Error activating models view:", e);
            }
        }
    } catch (err) {
        console.error("Critical error in setView:", err);
        // Fallback view swap so UI never freezes
        try {
            if (view === "models") {
                document.getElementById('modelsPage')?.classList.remove('hidden');
            } else {
                document.querySelector('.chat-area')?.classList.remove('hidden');
            }
        } catch (_) {}
    }
};

// ─── Slash Commands Popover Module ──────────────────────────────────────────
const SlashCommands = {
    popoverEl: null,
    inputEl: null,
    activeIndex: 0,
    filteredCommands: [],
    commands: [
        {
            cmd: '/imagine',
            desc: 'Generate an image with active diffusion model (Pony / Juggernaut / SDXL)',
            icon: '🎨',
            action: (arg) => {
                if (ChatUI && ChatUI.isStreaming) return;
                if (window.setPrompt) {
                    window.setPrompt(arg ? `Generate an image of: ${arg}` : 'Generate a detailed 3D concept art sheet of a companion');
                }
            }
        },
        {
            cmd: '/talk',
            desc: 'Toggle real-time voice conversation mode on/off',
            icon: '🎙️',
            action: () => {
                const btnMic = document.getElementById('btnMicToggle');
                if (btnMic) btnMic.click();
            }
        },
        {
            cmd: '/clear',
            desc: 'Clear current chat view and start fresh session',
            icon: '🧹',
            action: () => {
                if (window.startNewChat) window.startNewChat();
            }
        },
        {
            cmd: '/memory',
            desc: 'Open memory inspector to view remembered facts',
            icon: '🧠',
            action: () => {
                if (window.setView) window.setView('settings');
                if (window.SettingsManager) window.SettingsManager.toggleMemoryPreview();
            }
        },
        {
            cmd: '/vision',
            desc: 'Open image upload picker for visual analysis',
            icon: '👁️',
            action: () => {
                const imgInp = document.getElementById('imageInput');
                if (imgInp) imgInp.click();
            }
        }
    ],

    init() {
        this.popoverEl = document.getElementById('slashMenuPopover');
        this.inputEl = document.getElementById('messageInput');
        if (!this.popoverEl || !this.inputEl) return;

        this.inputEl.addEventListener('input', () => this.handleInput());
        this.inputEl.addEventListener('keydown', (e) => this.handleKeyDown(e));

        document.addEventListener('click', (e) => {
            if (this.popoverEl && !this.popoverEl.contains(e.target) && e.target !== this.inputEl) {
                this.hide();
            }
        });
    },

    handleInput() {
        const val = this.inputEl.value;
        const cursorPos = this.inputEl.selectionStart;
        const textBeforeCursor = val.slice(0, cursorPos);
        const match = textBeforeCursor.match(/(?:^|\s)\/([a-zA-Z]*)$/);

        if (match) {
            const query = match[1].toLowerCase();
            this.filteredCommands = this.commands.filter(c => c.cmd.slice(1).toLowerCase().startsWith(query));
            if (this.filteredCommands.length > 0) {
                this.activeIndex = 0;
                this.render();
                this.show();
                return;
            }
        }
        this.hide();
    },

    handleKeyDown(e) {
        if (!this.isOpen()) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            this.activeIndex = (this.activeIndex + 1) % this.filteredCommands.length;
            this.render();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this.activeIndex = (this.activeIndex - 1 + this.filteredCommands.length) % this.filteredCommands.length;
            this.render();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            this.executeSelected();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this.hide();
        }
    },

    executeSelected() {
        const selected = this.filteredCommands[this.activeIndex];
        if (!selected) return;

        this.hide();
        this.inputEl.value = '';

        if (typeof selected.action === 'function') {
            selected.action();
        }
    },

    render() {
        if (!this.popoverEl) return;
        this.popoverEl.replaceChildren();

        this.filteredCommands.forEach((c, idx) => {
            const item = document.createElement('div');
            item.className = `slash-menu-item ${idx === this.activeIndex ? 'active' : ''}`;
            item.innerHTML = `
                <div class="slash-menu-item-icon">${c.icon}</div>
                <div class="slash-menu-item-info">
                    <span class="slash-menu-item-cmd">${c.cmd}</span>
                    <span class="slash-menu-item-desc">${c.desc}</span>
                </div>
            `;
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                this.activeIndex = idx;
                this.executeSelected();
            });
            this.popoverEl.appendChild(item);
        });
    },

    show() {
        if (this.popoverEl) this.popoverEl.classList.remove('hidden');
    },

    hide() {
        if (this.popoverEl) this.popoverEl.classList.add('hidden');
    },

    isOpen() {
        return this.popoverEl && !this.popoverEl.classList.contains('hidden');
    }
};

document.addEventListener('DOMContentLoaded', () => {
    SlashCommands.init();
});
