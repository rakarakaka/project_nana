/**
 * models_manager.js — Full-page Model Management UI controller for Project Nana.
 * Manages model scanning, downloads, category tab filters, real-time search, and VRAM loading.
 */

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
        const btnToggle = document.getElementById('btnToggleModels');
        const btnBack = document.getElementById('btnModelsBack');
        const btnRescan = document.getElementById('btnModelsRescan');
        const btnOpenFolder = document.getElementById('btnModelsOpenFolder');
        const searchInput = document.getElementById('modelsSearchInput');
        const categoryTabs = document.querySelectorAll('#modelsCategoryTabs .models-tab');

        if (btnToggle) {
            btnToggle.addEventListener('click', () => {
                if (window.activeView === "models") {
                    window.setView("chat");
                } else {
                    window.setView("models");
                }
            });
        }

        if (btnBack) {
            btnBack.addEventListener('click', () => {
                if (window.setView) window.setView("chat");
            });
        }

        if (btnRescan) btnRescan.addEventListener('click', () => this.refresh());
        if (btnOpenFolder) btnOpenFolder.addEventListener('click', () => this.openFolder());

        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.searchQuery = (e.target.value || '').trim().toLowerCase();
                this.renderCards();
            });
        }

        if (categoryTabs) {
            categoryTabs.forEach(tab => {
                tab.addEventListener('click', () => {
                    categoryTabs.forEach(t => t.classList.remove('active'));
                    tab.classList.add('active');
                    this.selectedCategory = tab.dataset.category || 'all';
                    this.renderCards();
                });
            });
        }

        this.fetchSources();
    },

    async fetchSources() {
        try {
            this.downloadSources = await NanaAPI.getModelSources();
        } catch (e) {
            console.error('Failed to fetch model download sources:', e);
        }
    },

    async openFolder() {
        try {
            const dir = this.modelsDir || (await NanaAPI.getModels()).modelsDirectory;
            if (window.nanaDesktop && typeof window.nanaDesktop.openModelsFolder === 'function') {
                const err = await window.nanaDesktop.openModelsFolder(dir);
                if (err) console.warn('openModelsFolder:', err);
            } else {
                await NanaAPI.openModelsFolderBackend();
            }
        } catch (e) {
            alert('Could not open folder: ' + e.message);
        }
    },

    async refresh() {
        const container = document.getElementById('modelsCardsContainer');
        if (!container) return;

        container.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text-muted);">Scanning models folder...</div>';

        try {
            await NanaAPI.scanModels();
            const data = await NanaAPI.getModels();
            this.currentModel = await NanaAPI.getCurrentModel();
            this.modelsDir = data.modelsDirectory || '';

            const elDir = document.getElementById('modelsDirDisplay');
            if (elDir) elDir.textContent = this.modelsDir;

            this.localModels = data.models || [];
            this.pullStatus = (await NanaAPI.getPullStatus()) || {};

            if (typeof window.onModelsListUpdated === 'function') {
                window.onModelsListUpdated(this.localModels, data.settings);
            }

            this.renderCards();
        } catch (e) {
            console.error('Model scan failed:', e);
            container.innerHTML = `<div style="padding:24px;text-align:center;color:var(--error);">Failed to load models: ${e.message}</div>`;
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

                this.renderCards();

                if (!isStillDownloading) {
                    this.stopStatusPolling();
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
            empty.style.cssText = 'padding: 40px; text-align: center; color: var(--text-muted); font-size: 14px;';
            empty.textContent = this.searchQuery || this.selectedCategory !== 'all'
                ? 'No models match the selected filter.'
                : 'No models found in catalog.';
            container.appendChild(empty);
            return;
        }

        filtered.forEach(item => {
            container.appendChild(this._buildCardElement(item));
        });
    },

    _buildCatalog() {
        const catalogMap = new Map();

        // 1. Add all registry download sources
        const sources = this.downloadSources || {};
        for (const modelId in sources) {
            const src = sources[modelId];
            catalogMap.set(modelId, {
                id: modelId,
                name: src.name,
                type: src.type || 'text',
                filename: src.filename || (src.files ? src.files.map(f => f.name).join(', ') : ''),
                folder: src.folder || modelId,
                description: src.description || 'Local model component for Project Nana.',
                source: src,
                isRegistry: true,
                localEntry: null,
            });
        }

        // 2. Add or attach local installed models
        const localModels = this.localModels || [];
        for (const local of localModels) {
            let matchedKey = null;
            for (const [key, item] of catalogMap.entries()) {
                if (local.modelType === 'vision' && item.type === 'vision') {
                    matchedKey = key;
                    break;
                }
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
                // Custom imported or unlisted local model
                const customKey = local.relativePath || local.id;
                catalogMap.set(customKey, {
                    id: customKey,
                    name: local.displayName || local.fileName,
                    type: local.modelType || 'text',
                    filename: local.fileName,
                    folder: local.packagePath || '',
                    description: `Local installed ${local.modelType || 'text'} model.`,
                    source: null,
                    isRegistry: false,
                    localEntry: local,
                });
            }
        }

        return Array.from(catalogMap.values());
    },

    _matchesFilter(item) {
        // Category filter check
        if (this.selectedCategory !== 'all') {
            const cat = this.selectedCategory;
            if (cat === 'reasoning' && item.type !== 'reasoning') return false;
            if (cat === 'image' && item.type !== 'image') return false;
            if (cat === 'speech' && item.type !== 'stt' && item.type !== 'tts') return false;
            if (cat === 'vision' && item.type !== 'vision') return false;
        }

        // Search query check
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

        const isInstalled = Boolean(item.localEntry && item.localEntry.available);
        const isActive = Boolean(
            this.currentModel &&
            this.currentModel.loaded &&
            item.localEntry &&
            this.currentModel.relativePath === item.localEntry.relativePath
        );
        const dlStatus = this.pullStatus[item.id];

        // ─── Left Section ─────────────────────────────────────────────────────
        const left = document.createElement('div');
        left.className = 'model-card-left';

        const titleRow = document.createElement('div');
        titleRow.className = 'model-card-title-row';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'model-card-name';
        nameSpan.textContent = item.name;
        titleRow.appendChild(nameSpan);

        // Category Tag Pill
        const pill = document.createElement('span');
        pill.className = `model-tag-pill model-tag-${item.type || 'text'}`;
        if (item.type === 'reasoning') pill.textContent = 'REASONING';
        else if (item.type === 'image') pill.textContent = 'IMAGE GEN';
        else if (item.type === 'stt' || item.type === 'tts') pill.textContent = 'SPEECH';
        else if (item.type === 'vision') pill.textContent = 'VISION';
        else pill.textContent = 'TEXT';
        titleRow.appendChild(pill);
        left.appendChild(titleRow);

        const filenameSpan = document.createElement('span');
        filenameSpan.className = 'model-card-filename';
        let sizeLabel = '';
        if (item.localEntry && item.localEntry.size) {
            sizeLabel = ` • ${(item.localEntry.size / (1024 * 1024)).toFixed(1)} MB`;
        }
        filenameSpan.textContent = `${item.filename || item.id}${sizeLabel}`;
        left.appendChild(filenameSpan);

        // ─── Center Section ───────────────────────────────────────────────────
        const center = document.createElement('div');
        center.className = 'model-card-center';
        let note = item.description;
        if (item.type === 'image') note += ' • RTX 4050 Optimized (8GB VRAM)';
        else if (item.type === 'reasoning') note += ' • Deep thinking & hard logic';
        else if (item.type === 'vision') note += ' • Multimodal screenshot analysis';
        center.textContent = note;

        // ─── Right Section (Actions & Status) ──────────────────────────────────
        const right = document.createElement('div');
        right.className = 'model-card-right';

        if (dlStatus && dlStatus.status === 'downloading') {
            const progress = dlStatus.progress ?? 0;
            const progressWrap = document.createElement('div');
            progressWrap.style.cssText = 'display: flex; flex-direction: column; gap: 4px; min-width: 160px;';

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

            right.appendChild(progressWrap);

            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'mm-action-btn mm-action-btn-back';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', async () => {
                cancelBtn.disabled = true;
                await NanaAPI.cancelPullModel(item.id);
                this.refresh();
            });
            right.appendChild(cancelBtn);

        } else if (isInstalled) {
            if (isActive) {
                const activePill = document.createElement('span');
                activePill.style.cssText = 'font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: var(--radius-sm); background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3);';
                activePill.textContent = '● Active / Loaded';
                right.appendChild(activePill);
            } else if (item.localEntry && item.type !== 'vision' && item.type !== 'image' && item.type !== 'stt' && item.type !== 'tts') {
                const loadBtn = document.createElement('button');
                loadBtn.className = 'mm-action-btn';
                loadBtn.textContent = 'Load into VRAM';
                loadBtn.addEventListener('click', async () => {
                    loadBtn.disabled = true;
                    loadBtn.textContent = 'Loading...';
                    try {
                        await NanaAPI.loadModel(item.localEntry.relativePath);
                        this.refresh();
                    } catch (e) {
                        alert('Load failed: ' + e.message);
                        loadBtn.disabled = false;
                        loadBtn.textContent = 'Load into VRAM';
                    }
                });
                right.appendChild(loadBtn);

                const defBtn = document.createElement('button');
                defBtn.className = 'mm-action-btn mm-action-btn-secondary';
                defBtn.textContent = 'Set Default';
                defBtn.addEventListener('click', async () => {
                    await NanaAPI.setDefaultModel(item.localEntry.relativePath);
                    this.refresh();
                });
                right.appendChild(defBtn);
            } else {
                const readyPill = document.createElement('span');
                readyPill.style.cssText = 'font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: var(--radius-sm); background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3);';
                readyPill.textContent = '✓ Downloaded / Ready';
                right.appendChild(readyPill);
            }

        } else if (item.isRegistry) {
            const dlBtn = document.createElement('button');
            dlBtn.className = 'mm-action-btn';
            dlBtn.textContent = 'Download';
            dlBtn.addEventListener('click', async () => {
                dlBtn.disabled = true;
                dlBtn.textContent = 'Starting...';
                try {
                    await NanaAPI.pullModel(item.id);
                    this.startStatusPolling();
                } catch (e) {
                    alert('Download failed: ' + e.message);
                    dlBtn.disabled = false;
                    dlBtn.textContent = 'Download';
                }
            });
            right.appendChild(dlBtn);
        }

        card.appendChild(left);
        card.appendChild(center);
        card.appendChild(right);

        return card;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.ModelsManager = ModelsManager;
    ModelsManager.init();
});
