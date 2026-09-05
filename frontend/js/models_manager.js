/**
 * models_manager.js — Full-page Model Management UI controller for Project Nana.
 * Features Fallback Model Catalog, Section Card Grouping, Rescan/Open Folder button handlers,
 * and robust offline error safety.
 */

const FALLBACK_CATALOG = [
    {
        id: "deepseek-r1-distill-14b",
        name: "DeepSeek-R1-Distill-14B",
        type: "reasoning",
        filename: "DeepSeek-R1-Distill-Qwen-14B-Q4_K_M.gguf",
        folder: "deepseek-r1-distill-14b",
        description: "High-level reasoning & deep logic. GGUF Q4_K_M. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "qwen-2.5-coder-14b",
        name: "Qwen 2.5 Coder 14B",
        type: "coding",
        filename: "qwen2.5-coder-14b-instruct-q4_k_m.gguf",
        folder: "qwen-2.5-coder-14b",
        description: "Code generation & technical logic. GGUF Q4_K_M. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "gemma-4-12b",
        name: "Gemma 4 12B",
        type: "multimodal",
        filename: "gemma-4-12b-multimodal-q4_k_m.gguf",
        folder: "gemma-4-12b",
        description: "Front-end, UI analysis & multimodal understanding. GGUF Q4_K_M. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "llama-3.2-8b",
        name: "Llama 3.2 8B / Mistral 3.1 7B",
        type: "lightweight",
        filename: "Llama-3.2-8B-Instruct-Q4_K_M.gguf",
        folder: "llama-3.2-8b",
        description: "Fast response & local autocomplete. GGUF Q4_K_M. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "pony-diffusion-v6",
        name: "Pony Diffusion V6 / V7",
        type: "image",
        filename: "pony_diffusion_v6_xl.safetensors",
        folder: "pony-diffusion-v6",
        description: "Stylized art, character turnaround & references. Safetensors / GGUF. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "juggernaut-xl-uncensored",
        name: "Juggernaut XL Uncensored",
        type: "image",
        filename: "juggernaut_xl_uncensored.safetensors",
        folder: "juggernaut-xl-uncensored",
        description: "Photorealism, textures & 3D concepts. Safetensors / GGUF. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "whisper-speech-agent",
        name: "STT: Parakeet TDT / Whisper.cpp",
        type: "speech",
        filename: "whisper-speech-agent.bin",
        folder: "whisper-speech-agent",
        description: "Speech-to-Text microphone transcription. ONNX / C++. RTX 4050 8GB VRAM Compatible."
    },
    {
        id: "kokoro-companion-voice",
        name: "TTS: Qwen3-TTS (0.6B) / Kokoro v1.0 (82M)",
        type: "speech",
        filename: "kokoro-companion-voice.onnx",
        folder: "kokoro-companion-voice",
        description: "Ultra-lightweight real-time voice synthesis. ONNX / PyTorch. RTX 4050 8GB VRAM Compatible."
    }
];

const ModelsManager = {
    modelsDir: '',
    downloadSources: {},
    localModels: [],
    currentModel: {},
    pullStatus: {},
    pollInterval: null,
    selectedCategory: 'all',
    searchQuery: '',

    init() {
        try {
            const btnBack = document.getElementById('btnModelsBack');
            const btnRescan = document.getElementById('btnModelsRescan') || document.getElementById('btnRescanModels');
            const btnOpenFolder = document.getElementById('btnModelsOpenFolder') || document.getElementById('btnOpenFolder');
            const searchInput = document.getElementById('modelsSearchInput');
            const categoryTabs = document.querySelectorAll('#modelsCategoryTabs .models-tab, #modelsCategoryTabs .model-filter-tab');

            // Re-bind clean route for toggle buttons
            document.querySelectorAll('.btn-toggle-models, #btnToggleModels').forEach(btn => {
                btn.onclick = (e) => {
                    if (e) e.preventDefault();
                    if (window.setView) {
                        window.setView(window.activeView === "models" ? "chat" : "models");
                    }
                };
            });

            if (btnBack) {
                btnBack.onclick = () => {
                    if (window.setView) window.setView("chat");
                };
            }

            if (btnRescan) {
                btnRescan.onclick = async () => {
                    const originalText = btnRescan.innerHTML;
                    btnRescan.textContent = 'Scanning...';
                    btnRescan.disabled = true;
                    try {
                        await NanaAPI.scanModels();
                        await this.refresh();
                    } catch (e) {
                        console.error('Scan failed:', e);
                        alert('Model scan failed: ' + (e.message || e));
                    } finally {
                        btnRescan.innerHTML = originalText;
                        btnRescan.disabled = false;
                    }
                };
            }

            if (btnOpenFolder) {
                btnOpenFolder.onclick = async () => {
                    try {
                        if (window.nanaDesktop && typeof window.nanaDesktop.openModelsFolder === 'function') {
                            const err = await window.nanaDesktop.openModelsFolder(this.modelsDir || 'data/models');
                            if (err) console.warn('openModelsFolder:', err);
                        } else {
                            await NanaAPI.openModelsFolderBackend();
                        }
                    } catch (e) {
                        alert('Could not open folder: ' + (e.message || e));
                    }
                };
            }

            if (searchInput) {
                searchInput.oninput = (e) => {
                    this.searchQuery = (e.target.value || '').trim().toLowerCase();
                    this.renderCards();
                };
            }

            if (categoryTabs) {
                categoryTabs.forEach(tab => {
                    tab.onclick = () => {
                        categoryTabs.forEach(t => t.classList.remove('active'));
                        tab.classList.add('active');
                        this.selectedCategory = tab.dataset.category || 'all';
                        this.renderCards();
                    };
                });
            }

            this.fetchSources();
        } catch (err) {
            console.error('Error initializing ModelsManager:', err);
        }
    },

    async fetchSources() {
        try {
            this.downloadSources = await NanaAPI.getModelSources();
        } catch (e) {
            console.warn('Failed to fetch model sources API, using Fallback Catalog:', e);
            this.downloadSources = {};
        }
    },

    async refresh() {
        const container = document.getElementById('modelsCardsContainer');
        if (!container) return;

        try {
            try {
                await NanaAPI.scanModels();
            } catch (e) {
                console.warn('scanModels warning:', e);
            }

            let data = { models: [], modelsDirectory: '' };
            try {
                data = await NanaAPI.getModels();
            } catch (e) {
                console.warn('getModels warning:', e);
            }

            try {
                this.currentModel = await NanaAPI.getCurrentModel();
            } catch (e) {
                console.warn('getCurrentModel warning:', e);
                this.currentModel = { loaded: false };
            }

            this.modelsDir = data.modelsDirectory || 'data/models';
            const elDir = document.getElementById('modelsDirDisplay');
            if (elDir) elDir.textContent = this.modelsDir;

            this.localModels = data.models || [];
            try {
                this.pullStatus = (await NanaAPI.getPullStatus()) || {};
            } catch (e) {
                this.pullStatus = {};
            }

            if (typeof window.onModelsListUpdated === 'function') {
                try {
                    window.onModelsListUpdated(this.localModels, data.settings);
                } catch (e) {
                    console.error('onModelsListUpdated error:', e);
                }
            }

            this.renderCards();
        } catch (e) {
            console.error('Model refresh failed:', e);
            this.renderCards(); // Will render catalog + fallback safely
        }
    },

    startStatusPolling() {
        this.stopStatusPolling();
        this.pollInterval = setInterval(async () => {
            try {
                this.pullStatus = (await NanaAPI.getPullStatus()) || {};
                let isStillDownloading = false;

                for (const modelId in this.pullStatus) {
                    if (this.pullStatus[modelId]?.status === 'downloading') {
                        isStillDownloading = true;
                        break;
                    }
                }

                if (!isStillDownloading) {
                    await this.refresh();
                    this.stopStatusPolling();
                } else {
                    this.renderCards();
                }
            } catch (e) {
                console.error('Failed polling download status:', e);
            }
        }, 2000);
    },

    stopStatusPolling() {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
    },

    renderCards() {
        const container = document.getElementById('modelsCardsContainer');
        if (!container) return;

        container.replaceChildren();

        const catalog = this._buildCatalog();
        const filtered = catalog.filter(item => this._matchesFilter(item));

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'models-empty-state';
            empty.innerHTML = `
                <div class="models-empty-icon">📦</div>
                <h3 class="models-empty-title">No models match filter</h3>
                <p class="models-empty-desc">Try clearing the search query or selecting a different category.</p>
            `;
            container.appendChild(empty);
            return;
        }

        // Section Cards Configuration
        const sections = [
            {
                id: 'reasoning',
                title: 'Reasoning & Intelligence',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"/><path d="M12 6v6l4 2"/></svg>`,
                types: ['reasoning', 'text', 'chat']
            },
            {
                id: 'coding',
                title: 'Coding & Architecture Logic',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
                types: ['coding', 'code']
            },
            {
                id: 'multimodal',
                title: 'Vision & Multimodal Analysis',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
                types: ['multimodal', 'vision']
            },
            {
                id: 'lightweight',
                title: 'Lightweight & Fast Autocomplete',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
                types: ['lightweight', 'fast']
            },
            {
                id: 'image',
                title: 'Image & Texture Generation',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`,
                types: ['image']
            },
            {
                id: 'speech',
                title: 'Real-Time Speech & Companion Voice',
                icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`,
                types: ['speech', 'stt', 'tts']
            }
        ];

        sections.forEach(sec => {
            const sectionItems = filtered.filter(item => sec.types.includes(item.type));
            if (sectionItems.length === 0) return;

            const card = document.createElement('div');
            card.className = 'settings-card';

            const header = document.createElement('div');
            header.className = 'settings-card-header';
            header.innerHTML = `${sec.icon}<h3>${sec.title}</h3>`;
            card.appendChild(header);

            const body = document.createElement('div');
            body.className = 'settings-card-body';
            body.style.cssText = 'display: flex; flex-direction: column; gap: 16px;';

            sectionItems.forEach(item => {
                body.appendChild(this._buildCardElement(item));
            });

            card.appendChild(body);
            container.appendChild(card);
        });
    },

    _buildCatalog() {
        const catalogMap = new Map();

        // 1. Add Registry sources or Fallback Catalog
        const sources = (this.downloadSources && Object.keys(this.downloadSources).length > 0)
            ? this.downloadSources
            : null;

        if (sources) {
            for (const modelId in sources) {
                const src = sources[modelId];
                catalogMap.set(modelId, {
                    id: modelId,
                    name: src.name,
                    type: src.type || 'reasoning',
                    filename: src.filename || (src.files ? src.files.map(f => f.name).join(', ') : ''),
                    folder: src.folder || modelId,
                    description: src.description || 'Local model component for Project Nana.',
                    source: src,
                    isRegistry: true,
                    localEntry: null,
                });
            }
        } else {
            FALLBACK_CATALOG.forEach(item => {
                catalogMap.set(item.id, {
                    ...item,
                    isRegistry: true,
                    localEntry: null,
                });
            });
        }

        // 2. Attach detected local models
        const localModels = this.localModels || [];
        for (const local of localModels) {
            let matchedKey = null;
            for (const [key, item] of catalogMap.entries()) {
                const folder = item.folder || key;
                if (local.relativePath === `${folder}/${item.filename}` || local.fileName === item.filename) {
                    matchedKey = key;
                    break;
                }
            }

            if (matchedKey) {
                const item = catalogMap.get(matchedKey);
                item.localEntry = local;
            } else {
                const customKey = local.relativePath || local.id;
                catalogMap.set(customKey, {
                    id: customKey,
                    name: local.displayName || local.fileName,
                    type: local.modelType || 'reasoning',
                    filename: local.fileName,
                    folder: local.packagePath || '',
                    description: `Local installed ${local.modelType || 'model'} file.`,
                    source: null,
                    isRegistry: false,
                    localEntry: local,
                });
            }
        }

        return Array.from(catalogMap.values());
    },

    _matchesFilter(item) {
        if (this.selectedCategory !== 'all') {
            const cat = this.selectedCategory;
            if (cat === 'reasoning' && item.type !== 'reasoning' && item.type !== 'text' && item.type !== 'chat') return false;
            if (cat === 'coding' && item.type !== 'coding' && item.type !== 'code') return false;
            if (cat === 'multimodal' && item.type !== 'multimodal' && item.type !== 'vision') return false;
            if (cat === 'lightweight' && item.type !== 'lightweight' && item.type !== 'fast') return false;
            if (cat === 'image' && item.type !== 'image') return false;
            if (cat === 'speech' && item.type !== 'stt' && item.type !== 'tts' && item.type !== 'speech') return false;
        }

        if (this.searchQuery) {
            const q = this.searchQuery;
            const nameMatch = (item.name || '').toLowerCase().includes(q);
            const fileMatch = (item.filename || '').toLowerCase().includes(q);
            const descMatch = (item.description || '').toLowerCase().includes(q);
            if (!nameMatch && !fileMatch && !descMatch) return false;
        }

        return true;
    },

    _buildCardElement(item) {
        const card = document.createElement('div');
        card.className = 'model-card-item';
        card.style.cssText = 'background: rgba(10, 10, 15, 0.55); border: 1px solid var(--surface-border); border-radius: var(--radius-md); padding: 18px; display: flex; flex-direction: column; gap: 12px;';

        const isInstalled = Boolean(item.localEntry && item.localEntry.available);
        const isActive = Boolean(
            this.currentModel &&
            (this.currentModel.loaded || this.currentModel.model) &&
            item.localEntry &&
            (
                (this.currentModel.relativePath && this.currentModel.relativePath === item.localEntry.relativePath) ||
                (this.currentModel.modelPath && this.currentModel.modelPath === item.localEntry.filePath) ||
                (this.currentModel.model && this.currentModel.model === item.localEntry.relativePath)
            )
        );
        const dlStatus = this.pullStatus[item.id];

        // Top Row: Title + Badge Pill
        const topRow = document.createElement('div');
        topRow.style.cssText = 'display: flex; align-items: center; justify-content: space-between; gap: 12px;';

        const nameSpan = document.createElement('span');
        nameSpan.style.cssText = 'font-size: 15px; font-weight: 600; color: var(--text-primary);';
        nameSpan.textContent = item.name;
        topRow.appendChild(nameSpan);

        const pill = document.createElement('span');
        const pillType = item.type || 'reasoning';
        pill.className = `model-tag-pill model-tag-${pillType}`;
        if (item.type === 'reasoning') pill.textContent = 'REASONING';
        else if (item.type === 'coding' || item.type === 'code') pill.textContent = 'CODING';
        else if (item.type === 'multimodal' || item.type === 'vision') pill.textContent = 'MULTIMODAL';
        else if (item.type === 'lightweight' || item.type === 'fast') pill.textContent = 'LIGHTWEIGHT';
        else if (item.type === 'image') pill.textContent = 'IMAGE GEN';
        else if (item.type === 'speech' || item.type === 'stt' || item.type === 'tts') pill.textContent = 'SPEECH AGENT';
        else pill.textContent = 'MODEL';
        topRow.appendChild(pill);
        card.appendChild(topRow);

        // Description
        const desc = document.createElement('div');
        desc.style.cssText = 'font-size: 13px; color: var(--text-secondary); line-height: 1.5;';
        desc.textContent = item.description;
        card.appendChild(desc);

        // Metadata grid (Uppercase Settings-style Labels)
        const metaGrid = document.createElement('div');
        metaGrid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; background: rgba(255,255,255,0.015); border: 1px solid rgba(255,255,255,0.03); border-radius: var(--radius-sm); padding: 12px;';

        // Filename field
        const fileField = document.createElement('div');
        fileField.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
        let sizeLabel = '';
        if (item.localEntry && item.localEntry.size) {
            sizeLabel = ` (${(item.localEntry.size / (1024 * 1024)).toFixed(1)} MB)`;
        }
        fileField.innerHTML = `
            <span class="settings-label" style="font-size: 10px;">MODEL FILENAME</span>
            <span style="font-family: var(--font-mono); font-size: 12px; color: var(--text-muted); word-break: break-all;">${item.filename || item.id}${sizeLabel}</span>
        `;
        metaGrid.appendChild(fileField);

        // VRAM Requirement field
        const vramField = document.createElement('div');
        vramField.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
        vramField.innerHTML = `
            <span class="settings-label" style="font-size: 10px;">HARDWARE REQUIREMENTS</span>
            <span style="font-size: 12px; color: var(--text-secondary);">RTX 4050 8GB VRAM Compatible</span>
        `;
        metaGrid.appendChild(vramField);
        card.appendChild(metaGrid);

        // Bottom Action Bar
        const actionBar = document.createElement('div');
        actionBar.style.cssText = 'display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 4px;';

        if (dlStatus && dlStatus.status === 'downloading') {
            const progress = dlStatus.progress ?? 0;
            const progressWrap = document.createElement('div');
            progressWrap.style.cssText = 'display: flex; flex-direction: column; gap: 4px; min-width: 180px; flex: 1;';

            const pLabel = document.createElement('span');
            pLabel.style.cssText = 'font-size: 11px; color: var(--accent); font-weight: 600;';
            pLabel.textContent = `Downloading: ${progress}%`;
            progressWrap.appendChild(pLabel);

            const pBarBg = document.createElement('div');
            pBarBg.style.cssText = 'width: 100%; height: 6px; background: rgba(255,255,255,0.08); border-radius: 3px; overflow: hidden;';
            const pBar = document.createElement('div');
            pBar.style.cssText = `width: ${progress >= 0 ? progress : 100}%; height: 100%; background: var(--accent); transition: width 0.3s;`;
            pBarBg.appendChild(pBar);
            progressWrap.appendChild(pBarBg);

            actionBar.appendChild(progressWrap);

            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'settings-secondary-btn settings-danger-btn';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.onclick = async () => {
                cancelBtn.disabled = true;
                await NanaAPI.cancelPullModel(item.id);
                this.refresh();
            };
            actionBar.appendChild(cancelBtn);

        } else if (isInstalled) {
            if (isActive) {
                const activePill = document.createElement('span');
                activePill.className = 'settings-secondary-btn';
                activePill.style.cssText = 'background: rgba(124, 106, 239, 0.15); color: var(--accent); border-color: var(--accent); box-shadow: 0 0 10px var(--accent-glow); pointer-events: none;';
                activePill.textContent = '● Active / Loaded into RAM';
                actionBar.appendChild(activePill);
            } else if (item.localEntry && item.type !== 'vision' && item.type !== 'image' && item.type !== 'stt' && item.type !== 'tts' && item.type !== 'speech') {
                const loadBtn = document.createElement('button');
                loadBtn.className = 'settings-secondary-btn';
                loadBtn.style.cssText = 'background: var(--accent); color: #fff; border-color: var(--accent);';
                loadBtn.textContent = '⚡ Load Model';
                loadBtn.onclick = async () => {
                    loadBtn.disabled = true;
                    loadBtn.textContent = 'Loading...';
                    try {
                        await NanaAPI.loadModel(item.localEntry.relativePath);
                        this.refresh();
                    } catch (e) {
                        alert('Load failed: ' + e.message);
                        loadBtn.disabled = false;
                        loadBtn.textContent = '⚡ Load Model';
                    }
                };
                actionBar.appendChild(loadBtn);

                const defBtn = document.createElement('button');
                defBtn.className = 'settings-secondary-btn';
                defBtn.textContent = 'Set Default';
                defBtn.onclick = async () => {
                    await NanaAPI.setDefaultModel(item.localEntry.relativePath);
                    this.refresh();
                };
                actionBar.appendChild(defBtn);
            } else {
                const readyPill = document.createElement('span');
                readyPill.className = 'settings-secondary-btn';
                readyPill.style.cssText = 'background: rgba(52, 211, 153, 0.1); color: #34d399; border-color: rgba(52, 211, 153, 0.3); pointer-events: none;';
                readyPill.textContent = '✓ Installed / Ready';
                actionBar.appendChild(readyPill);
            }

            // Delete Model Button UI
            if (item.localEntry) {
                const delBtn = document.createElement('button');
                delBtn.className = 'settings-secondary-btn settings-danger-btn';
                delBtn.title = 'Delete model file from disk';
                delBtn.innerHTML = `🗑️ Delete`;
                delBtn.onclick = async () => {
                    const targetPath = item.localEntry.relativePath || item.localEntry.filePath;
                    const confirmMsg = `Are you sure you want to delete this model file?\n\nFile: ${item.localEntry.fileName || item.localEntry.relativePath}`;
                    if (confirm(confirmMsg)) {
                        delBtn.disabled = true;
                        delBtn.textContent = 'Deleting...';
                        try {
                            const res = await NanaAPI.deleteModel(targetPath);
                            if ((res && res.status === 'success') || (res && res.ok)) {
                                await this.refresh();
                            } else {
                                alert('Delete failed: ' + (res.message || res.error || 'Unknown error'));
                                delBtn.disabled = false;
                                delBtn.innerHTML = `🗑️ Delete`;
                            }
                        } catch (e) {
                            alert('Could not delete model: ' + e.message);
                            delBtn.disabled = false;
                            delBtn.innerHTML = `🗑️ Delete`;
                        }
                    }
                };
                actionBar.appendChild(delBtn);
            }
        } else if (item.isRegistry) {
            const dlBtn = document.createElement('button');
            dlBtn.className = 'settings-secondary-btn';
            dlBtn.style.cssText = 'background: var(--accent); color: #fff; border-color: var(--accent);';
            dlBtn.textContent = '⬇ Download';
            dlBtn.onclick = async () => {
                dlBtn.disabled = true;
                dlBtn.textContent = 'Starting...';
                try {
                    await NanaAPI.pullModel(item.id);
                    this.startStatusPolling();
                } catch (e) {
                    alert('Download failed: ' + e.message);
                    dlBtn.disabled = false;
                    dlBtn.textContent = '⬇ Download';
                }
            };
            actionBar.appendChild(dlBtn);
        }

        card.appendChild(actionBar);
        return card;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.ModelsManager = ModelsManager;
    ModelsManager.init();
});
