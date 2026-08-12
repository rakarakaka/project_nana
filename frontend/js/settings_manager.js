/**
 * settings_manager.js — Settings page UI and user profile/memory persistence.
 */

const SettingsManager = {
    defaults: {
        contextSize: 4096,
        maxNewTokens: 512,
        memoryRetrievalDepth: 10
    },

    init() {
        const btnToggle = document.getElementById('btnToggleSettings');
        const btnBack = document.getElementById('btnSettingsBack');
        const btnSave = document.getElementById('btnSaveSettings');
        const btnViewMemory = document.getElementById('btnViewMemory');
        const btnClearMemory = document.getElementById('btnClearMemory');

        this.initCustomSelects();
        this.initProfileAndVoice();
        this.loadAll();

        if (btnToggle) {
            btnToggle.addEventListener('click', (e) => {
                e.preventDefault();
                if (window.activeView === "settings") {
                    window.setView("chat");
                } else {
                    window.setView("settings");
                }
            });
        }

        if (btnBack) {
            btnBack.addEventListener('click', (e) => {
                e.preventDefault();
                window.setView("chat");
            });
        }

        if (btnSave) {
            btnSave.addEventListener('click', () => this.saveAll());
        }

        if (btnViewMemory) {
            btnViewMemory.addEventListener('click', () => this.toggleMemoryPreview());
        }

        if (btnClearMemory) {
            btnClearMemory.addEventListener('click', () => this.clearMemory());
        }
    },

    getUserName() {
        return localStorage.getItem('nana_userName') || 'You';
    },

    getUserAvatar() {
        return localStorage.getItem('nana_userAvatar') || null;
    },

    getVoiceSettings() {
        return {
            voice: localStorage.getItem('nana_voiceProfile') || 'nana_warm',
            pitch: parseFloat(localStorage.getItem('nana_voicePitch') || '0'),
            speed: parseFloat(localStorage.getItem('nana_voiceSpeed') || '1.0'),
            warmth: localStorage.getItem('nana_voiceWarmth') || 'warm',
        };
    },

    initProfileAndVoice() {
        const nameInput = document.getElementById('settingsUserName');
        const avatarInput = document.getElementById('userAvatarInput');
        const btnClearAvatar = document.getElementById('btnClearUserAvatar');
        const avatarPreview = document.getElementById('userAvatarPreview');

        const voicePitch = document.getElementById('settingsVoicePitch');
        const pitchVal = document.getElementById('voicePitchVal');
        const voiceSpeed = document.getElementById('settingsVoiceSpeed');
        const speedVal = document.getElementById('voiceSpeedVal');
        const btnTestVoice = document.getElementById('btnTestVoice');

        // Load initial profile values
        const savedName = this.getUserName();
        if (nameInput) nameInput.value = savedName;
        this._updateAvatarPreview();

        if (avatarInput) {
            avatarInput.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (evt) => {
                    const b64 = evt.target?.result;
                    if (b64) {
                        localStorage.setItem('nana_userAvatar', b64);
                        this._updateAvatarPreview();
                    }
                };
                reader.readAsDataURL(file);
            });
        }

        if (btnClearAvatar) {
            btnClearAvatar.addEventListener('click', () => {
                localStorage.removeItem('nana_userAvatar');
                if (avatarInput) avatarInput.value = '';
                this._updateAvatarPreview();
            });
        }

        // Voice sliders
        const savedPitch = localStorage.getItem('nana_voicePitch') || '0';
        const savedSpeed = localStorage.getItem('nana_voiceSpeed') || '1.00';
        const formatPitchText = (v) => {
            const n = parseInt(v, 10) || 0;
            if (n === 0) return '0%';
            return n > 0 ? `+${n}%` : `${n}%`;
        };

        if (voicePitch) {
            voicePitch.value = savedPitch;
            if (pitchVal) pitchVal.textContent = formatPitchText(savedPitch);
            voicePitch.addEventListener('input', () => {
                if (pitchVal) pitchVal.textContent = formatPitchText(voicePitch.value);
            });
        }

        if (voiceSpeed) {
            voiceSpeed.value = savedSpeed;
            if (speedVal) speedVal.textContent = `${parseFloat(savedSpeed).toFixed(2)}x`;
            voiceSpeed.addEventListener('input', () => {
                const val = parseFloat(voiceSpeed.value).toFixed(2);
                if (speedVal) speedVal.textContent = `${val}x`;
            });
        }

        if (btnTestVoice) {
            btnTestVoice.addEventListener('click', () => this.playTestVoiceSample());
        }
    },

    _updateAvatarPreview() {
        const preview = document.getElementById('userAvatarPreview');
        if (!preview) return;
        const avatar = this.getUserAvatar();
        const name = this.getUserName();
        if (avatar) {
            preview.innerHTML = `<img src="${avatar}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
        } else {
            preview.textContent = (name.charAt(0) || 'Y').toUpperCase();
            preview.style.background = 'var(--bg-hover)';
        }
    },

    async playTestVoiceSample() {
        const btn = document.getElementById('btnTestVoice');
        if (!btn) return;
        const origText = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = `<span>Synthesizing sample...</span>`;

        try {
            const voice = document.getElementById('settingsVoiceProfile')?.value || 'nana_warm';
            // Slider is -50 to +50 (semitone-like). Convert to multiplier: 0 → 1.0x, +50 → 1.5x, -50 → 0.5x
            const pitchSlider = parseFloat(document.getElementById('settingsVoicePitch')?.value || '0');
            const pitchMultiplier = parseFloat((1.0 + pitchSlider / 100.0).toFixed(3));
            const speed = parseFloat(document.getElementById('settingsVoiceSpeed')?.value || '1.0');

            const blob = await NanaAPI.synthesizeSpeech("Hello! I'm Nana. How does my voice sound to you?", voice, speed, pitchMultiplier);
            const audioUrl = URL.createObjectURL(blob);
            const audio = new Audio(audioUrl);
            audio.play();
        } catch (e) {
            console.error('Voice test failed:', e);
            alert('Voice sample synthesis unavailable: ' + e.message);
        } finally {
            btn.disabled = false;
            btn.innerHTML = origText;
        }
    },

    initCustomSelects() {
        const selects = document.querySelectorAll('[data-settings-select]');
        selects.forEach((root) => {
            const trigger = root.querySelector('.settings-select-trigger');
            const options = root.querySelectorAll('.settings-select-option');

            if (trigger) {
                trigger.addEventListener('click', (event) => {
                    event.stopPropagation();
                    this.toggleSelect(root);
                });
            }

            options.forEach((option) => {
                option.addEventListener('click', (event) => {
                    event.stopPropagation();
                    this.setSelectValue(root.dataset.settingsSelect, option.dataset.value);
                    this.closeSelect(root);
                });
            });
        });

        document.addEventListener('click', () => this.closeAllSelects());
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                this.closeAllSelects();
            }
        });
    },

    toggleSelect(root) {
        const isOpen = root.classList.contains('open');
        this.closeAllSelects(root);
        if (isOpen) {
            this.closeSelect(root);
            return;
        }

        root.classList.add('open');
        root.querySelector('.settings-select-menu')?.classList.remove('hidden');
        root.querySelector('.settings-select-trigger')?.setAttribute('aria-expanded', 'true');
    },

    closeSelect(root) {
        root.classList.remove('open');
        root.querySelector('.settings-select-menu')?.classList.add('hidden');
        root.querySelector('.settings-select-trigger')?.setAttribute('aria-expanded', 'false');
    },

    closeAllSelects(exceptRoot = null) {
        document.querySelectorAll('[data-settings-select]').forEach((root) => {
            if (root !== exceptRoot) this.closeSelect(root);
        });
    },

    setSelectValue(inputId, rawValue) {
        const input = document.getElementById(inputId);
        const root = document.querySelector(`[data-settings-select="${inputId}"]`);
        if (!input || !root) return;

        const value = String(rawValue);
        const options = Array.from(root.querySelectorAll('.settings-select-option'));
        const fallbackValue = inputId === 'settingsContextSize'
            ? this.defaults.contextSize
            : inputId === 'settingsMaxTokens'
                ? this.defaults.maxNewTokens
                : null;
        const selectedOption = options.find((option) => option.dataset.value === value)
            || options.find((option) => option.dataset.value === String(fallbackValue))
            || options[0];
        if (!selectedOption) return;

        input.value = selectedOption.dataset.value;
        const valueEl = root.querySelector('.settings-select-value');
        if (valueEl) {
            valueEl.textContent = selectedOption.dataset.label || selectedOption.textContent.trim();
        }

        options.forEach((option) => {
            const active = option === selectedOption;
            option.classList.toggle('active', active);
            option.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    },

    showSettingsPage() {
        if (window.setView) window.setView("settings");
    },

    hideSettingsPage() {
        if (window.setView) window.setView("chat");
    },

    async loadAll() {
        try {
            const settings = await NanaAPI.getSettings();
            
            this.setSelectValue(
                'settingsContextSize',
                settings.contextSize ?? this.defaults.contextSize
            );
            this.setSelectValue(
                'settingsMaxTokens',
                settings.maxNewTokens ?? this.defaults.maxNewTokens
            );
 
            const depthInput = document.getElementById('settingsRetrievalDepth');
            if (depthInput) {
                depthInput.value = settings.memoryRetrievalDepth ?? this.defaults.memoryRetrievalDepth;
            }

            // Sync voice & profile parameters from backend if present
            if (settings.userName) {
                localStorage.setItem('nana_userName', settings.userName);
                const nameInput = document.getElementById('settingsUserName');
                if (nameInput) nameInput.value = settings.userName;
                this._updateAvatarPreview();
            }
            if (settings.voiceProfile) {
                localStorage.setItem('nana_voiceProfile', settings.voiceProfile);
                const voiceSel = document.getElementById('settingsVoiceProfile');
                if (voiceSel) voiceSel.value = settings.voiceProfile;
            }
            if (settings.voicePitch !== undefined && settings.voicePitch !== null) {
                const pStr = String(settings.voicePitch);
                localStorage.setItem('nana_voicePitch', pStr);
                const pitchInput = document.getElementById('settingsVoicePitch');
                const pitchVal = document.getElementById('voicePitchVal');
                if (pitchInput) pitchInput.value = pStr;
                if (pitchVal) pitchVal.textContent = (settings.voicePitch >= 0 ? `+${pStr}%` : `${pStr}%`);
            }
            if (settings.voiceSpeed !== undefined && settings.voiceSpeed !== null) {
                const sStr = String(settings.voiceSpeed);
                localStorage.setItem('nana_voiceSpeed', sStr);
                const speedInput = document.getElementById('settingsVoiceSpeed');
                const speedVal = document.getElementById('voiceSpeedVal');
                if (speedInput) speedInput.value = sStr;
                if (speedVal) speedVal.textContent = `${parseFloat(sStr).toFixed(2)}x`;
            }
            if (settings.voiceWarmth) {
                localStorage.setItem('nana_voiceWarmth', settings.voiceWarmth);
                const warmthSel = document.getElementById('settingsVoiceWarmth');
                if (warmthSel) warmthSel.value = settings.voiceWarmth;
            }
 
        } catch (e) {
            console.error('Failed to load settings:', e);
        }
    },
 
    async saveAll() {
        const btnSave = document.getElementById('btnSaveSettings');
        if (!btnSave) return;
        const originalText = btnSave.textContent;
        btnSave.textContent = 'Saving...';
        btnSave.disabled = true;
 
        try {
            // Build settings payload
            const contextSizeSelect = document.getElementById('settingsContextSize');
            const maxTokensInput = document.getElementById('settingsMaxTokens');
            const depthInput = document.getElementById('settingsRetrievalDepth');
 
            const settingsPayload = {
                personaEnabled: true,
                memoryEnabled: true
            };
            if (contextSizeSelect) settingsPayload.contextSize = parseInt(contextSizeSelect.value, 10);
            if (maxTokensInput) settingsPayload.maxNewTokens = parseInt(maxTokensInput.value, 10);
            if (depthInput) {
                const parsed = parseInt(depthInput.value, 10);
                settingsPayload.memoryRetrievalDepth = Number.isFinite(parsed)
                    ? Math.min(Math.max(parsed, 1), 50)
                    : this.defaults.memoryRetrievalDepth;
                depthInput.value = settingsPayload.memoryRetrievalDepth;
            }
 
            // Save profile & voice settings locally and in backend payload
            const nameInput = document.getElementById('settingsUserName');
            if (nameInput) {
                const uName = nameInput.value.trim() || 'You';
                localStorage.setItem('nana_userName', uName);
                settingsPayload.userName = uName;
            }

            const voiceSel = document.getElementById('settingsVoiceProfile');
            const pitchInput = document.getElementById('settingsVoicePitch');
            const speedInput = document.getElementById('settingsVoiceSpeed');
            const warmthSel = document.getElementById('settingsVoiceWarmth');

            if (voiceSel) {
                localStorage.setItem('nana_voiceProfile', voiceSel.value);
                settingsPayload.voiceProfile = voiceSel.value;
            }
            if (pitchInput) {
                localStorage.setItem('nana_voicePitch', pitchInput.value);
                settingsPayload.voicePitch = parseFloat(pitchInput.value);
            }
            if (speedInput) {
                localStorage.setItem('nana_voiceSpeed', speedInput.value);
                settingsPayload.voiceSpeed = parseFloat(speedInput.value);
            }
            if (warmthSel) {
                localStorage.setItem('nana_voiceWarmth', warmthSel.value);
                settingsPayload.voiceWarmth = warmthSel.value;
            }

            // Save settings
            await NanaAPI.updateSettings(settingsPayload);
 
            btnSave.textContent = 'Saved';
            btnSave.style.background = 'var(--success)';
            btnSave.style.color = '#000';
 
            setTimeout(() => {
                btnSave.textContent = originalText;
                btnSave.style.background = '';
                btnSave.style.color = '';
                btnSave.disabled = false;
            }, 1500);
 
            // Trigger status check/scan if context size or default model changed
            if (window.loadModels) {
                window.loadModels();
            }
 
        } catch (e) {
            console.error('Failed to save settings:', e);
            alert('Failed to save settings: ' + e.message);
            btnSave.textContent = originalText;
            btnSave.style.background = '';
            btnSave.style.color = '';
            btnSave.disabled = false;
        }
    },

    async toggleMemoryPreview() {
        const preview = document.getElementById('memoryPreview');
        if (!preview) return;

        if (!preview.classList.contains('hidden')) {
            preview.classList.add('hidden');
            return;
        }

        try {
            const memory = await NanaAPI.getUserMemory();
            this.renderMemoryPreview(memory);
        } catch (e) {
            console.error('Failed to load user memory:', e);
            preview.textContent = 'Could not load memory.';
            preview.classList.remove('hidden');
        }
    },

    renderMemoryPreview(memoryData) {
        const preview = document.getElementById('memoryPreview');
        if (!preview) return;

        preview.innerHTML = '';

        const facts = memoryData.facts || {};
        const semantic = memoryData.semantic || [];

        const rows = [
            ['Preferred name', facts.preferredName],
            ['Hobbies', facts.hobbies],
            ['Projects', facts.currentProjects],
            ['Work / study', facts.workStudy],
            ['Model preferences', facts.modelPreferences],
            ['App preferences', facts.appPreferences],
            ['Repeated goals', facts.repeatedGoals]
        ].filter(([, value]) => value && String(value).trim());

        // Header for profile facts
        const titleFacts = document.createElement('h4');
        titleFacts.style.cssText = 'font-size: 13px; font-weight: 600; color: var(--accent); margin: 0 0 10px 0; border-bottom: 1px solid var(--surface-border); padding-bottom: 4px;';
        titleFacts.textContent = 'Structured Profile Facts';
        preview.appendChild(titleFacts);

        if (!rows.length) {
            const empty = document.createElement('p');
            empty.className = 'memory-empty';
            empty.style.cssText = 'color: var(--text-muted); font-size: 12px; margin-bottom: 16px;';
            empty.textContent = 'No profile facts extracted yet.';
            preview.appendChild(empty);
        } else {
            rows.forEach(([label, value]) => {
                const item = document.createElement('div');
                item.className = 'memory-row';

                const keyEl = document.createElement('span');
                keyEl.className = 'memory-row-label';
                keyEl.textContent = label;

                const valueEl = document.createElement('span');
                valueEl.className = 'memory-row-value';
                valueEl.textContent = String(value);

                item.appendChild(keyEl);
                item.appendChild(valueEl);
                preview.appendChild(item);
            });
        }

        // Header for semantic vector memory summaries
        const titleSemantic = document.createElement('h4');
        titleSemantic.style.cssText = 'font-size: 13px; font-weight: 600; color: var(--accent); margin: 20px 0 10px 0; border-bottom: 1px solid var(--surface-border); padding-bottom: 4px;';
        titleSemantic.textContent = 'Semantic Vector Store (Summaries & Contexts)';
        preview.appendChild(titleSemantic);

        if (!semantic.length) {
            const empty = document.createElement('p');
            empty.className = 'memory-empty';
            empty.style.cssText = 'color: var(--text-muted); font-size: 12px;';
            empty.textContent = 'No semantic summaries indexed yet.';
            preview.appendChild(empty);
        } else {
            const sortedSemantic = [...semantic].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
            sortedSemantic.forEach((item) => {
                const row = document.createElement('div');
                row.className = 'memory-row-semantic';
                row.style.cssText = 'margin-bottom: 12px; padding: 10px; background: rgba(255,255,255,0.02); border: 1px solid var(--surface-border); border-radius: var(--radius-sm); font-size: 12px; display: flex; flex-direction: column; gap: 4px;';

                const textEl = document.createElement('div');
                textEl.style.cssText = 'color: var(--text-primary); line-height: 1.4;';
                textEl.textContent = item.text;

                const meta = document.createElement('div');
                meta.style.cssText = 'display: flex; gap: 12px; color: var(--text-muted); font-size: 10px; margin-top: 4px;';
                
                const timeStr = item.timestamp ? new Date(item.timestamp).toLocaleString() : 'N/A';
                const typeLabel = item.type === 'summary' ? '🔄 Session Summary' : '💡 Fact Context';
                const sessionLabel = item.source_session ? `Session: ${item.source_session.slice(0, 8)}` : '';

                meta.innerHTML = `<span>${typeLabel}</span><span>${timeStr}</span>${sessionLabel ? `<span>${sessionLabel}</span>` : ''}`;
                
                row.appendChild(textEl);
                row.appendChild(meta);
                preview.appendChild(row);
            });
        }

        preview.classList.remove('hidden');
    },

    async clearMemory() {
        if (!confirm('Clear Nana memory? This will remove all saved facts and semantic summaries.')) return;

        try {
            await NanaAPI.clearUserMemory();
            this.renderMemoryPreview({ facts: {}, semantic: [] });
        } catch (e) {
            console.error('Failed to clear user memory:', e);
            alert('Failed to clear memory: ' + e.message);
        }
    }
};

window.SettingsManager = SettingsManager;

document.addEventListener('DOMContentLoaded', () => {
    SettingsManager.init();
});
