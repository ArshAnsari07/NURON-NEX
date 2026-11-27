/* ==========================================================================
   NURON NEX — SHARED CORE ENGINE & DATABASE BRIDGE (app-core.js)
   Connects index.html, auth.html, workspace.html, files.html, team.html,
   suggestions.html, and vault.html together via shared storage & IndexedDB.
   ========================================================================== */

const NuronCore = (() => {
    const DB_NAME = 'NuronNexVaultDB';
    const STORE_NAME = 'uploads';
    let memoryFallbackVault = [];

    /* --- 1. SESSION & USER MANAGEMENT --- */
    function getCurrentUser() {
        try {
            const raw = sessionStorage.getItem('nuronNexUser') || localStorage.getItem('nuronNexUser');
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && parsed.name ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    function setCurrentUser(name, email, remember = true) {
        const payload = {
            name: name.trim(),
            email: (email || '').trim(),
            loggedInAt: new Date().toISOString()
        };
        sessionStorage.setItem('nuronNexUser', JSON.stringify(payload));
        if (remember) {
            localStorage.setItem('nuronNexUser', JSON.stringify(payload));
        } else {
            localStorage.removeItem('nuronNexUser');
        }

        // Automatically register logged-in user in team roster if email is present
        if (payload.email) {
            const team = getTeam();
            if (!team.some(m => m.email.toLowerCase() === payload.email.toLowerCase())) {
                team.unshift({
                    name: payload.name,
                    email: payload.email,
                    role: 'Project Member',
                    status: 'Online'
                });
                saveTeam(team);
            }
        }
        return payload;
    }

    function logoutUser() {
        sessionStorage.removeItem('nuronNexUser');
        localStorage.removeItem('nuronNexUser');
        window.location.href = 'auth.html';
    }

    function requireAuth() {
        const user = getCurrentUser();
        if (!user) {
            window.location.href = 'auth.html';
            return null;
        }
        return user;
    }

    /* --- 2. INDEXEDDB VAULT (SHARED ACROSS ALL PAGES) --- */
    function openVaultDB() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function saveFileToVault(record) {
        try {
            const db = await openVaultDB();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(record);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (err) {
            console.warn('Session memory fallback active:', err);
            memoryFallbackVault.push(record);
        }
    }

    async function getAllFilesFromVault() {
        try {
            const db = await openVaultDB();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAll();
                req.onsuccess = () => resolve((req.result || []).reverse());
                req.onerror = () => reject(req.error);
            });
        } catch (err) {
            return [...memoryFallbackVault].reverse();
        }
    }

    async function deleteFileFromVault(id) {
        try {
            const db = await openVaultDB();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(id);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (err) {
            memoryFallbackVault = memoryFallbackVault.filter(item => String(item.id) !== String(id));
        }
    }

    function downloadRecord(doc) {
        if (!doc) return;
        const blob = doc.arrayBuffer
            ? new Blob([doc.arrayBuffer], { type: doc.mimeType || 'application/octet-stream' })
            : new Blob([doc.textContent || doc.title], { type: 'text/plain' });

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast(`Downloading ${doc.fileName}...`);
    }

    /* --- 3. TEAM ROSTER & GMAIL INVITES (REAL DATA ONLY) --- */
    function getTeam() {
        try {
            const list = JSON.parse(localStorage.getItem('nuronNexTeam') || '[]');
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function saveTeam(list) {
        localStorage.setItem('nuronNexTeam', JSON.stringify(list));
    }

    function launchGmailInvite(memberName, memberEmail, memberRole) {
        const user = getCurrentUser() || { name: 'Team Lead' };
        const hubUrl = new URL('index.html', window.location.href).href;
        const subject = encodeURIComponent(`Invitation: Join our Group Project on Nuron Nex`);
        const body = encodeURIComponent(
            `Hi ${memberName},\n\n` +
            `${user.name} has invited you to join our group project workspace on Nuron Nex as "${memberRole}".\n\n` +
            `On Nuron Nex, our team can upload shared PPT/Word/PDF files, add members, and post project ideas together.\n\n` +
            `Open Nuron Nex Master Portal:\n${hubUrl}\n\n` +
            `Sign in using your Gmail (${memberEmail}) to get started!`
        );
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(memberEmail)}&su=${subject}&body=${body}`;
        const win = window.open(gmailUrl, '_blank', 'noopener,noreferrer');
        if (!win) {
            window.location.href = `mailto:${encodeURIComponent(memberEmail)}?subject=${subject}&body=${body}`;
        }
    }

    /* --- 4. SUGGESTIONS & COMMENTS (REAL DATA ONLY) --- */
    function getSuggestions() {
        try {
            const list = JSON.parse(localStorage.getItem('nuronNexSuggestions') || '[]');
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function saveSuggestions(list) {
        localStorage.setItem('nuronNexSuggestions', JSON.stringify(list));
    }

    /* --- 5. CLOUD / GMAIL WEBHOOK CONFIG --- */
    function getCloudConfig() {
        try {
            return JSON.parse(localStorage.getItem('nuronNexCloudConfig') || '{"gmail":"","drive":"","webhook":""}');
        } catch (e) {
            return { gmail: '', drive: '', webhook: '' };
        }
    }

    function saveCloudConfig(cfg) {
        localStorage.setItem('nuronNexCloudConfig', JSON.stringify(cfg));
    }

    /* --- 6. SHARED TOP NAVIGATION BAR INJECTOR --- */
    function renderSharedNavbar(activePage) {
        const navContainer = document.getElementById('nuron-navbar');
        if (!navContainer) return;

        const user = getCurrentUser();
        const navLinks = [
            { id: 'index', label: 'Master Hub', href: 'index.html' },
            { id: 'workspace', label: 'Dashboard', href: 'workspace.html' },
            { id: 'files', label: 'Project Files', href: 'files.html' },
            { id: 'team', label: 'Team & Invites', href: 'team.html' },
            { id: 'suggestions', label: 'Suggestions', href: 'suggestions.html' },
            { id: 'vault', label: 'Vault DB', href: 'vault.html' }
        ];

        const linksHTML = navLinks.map(link => {
            const isActive = link.id === activePage;
            return `<a href="${link.href}" class="px-3 py-1.5 rounded-xl text-xs font-medium transition whitespace-nowrap ${
                isActive
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80 border border-transparent'
            }">${link.label}</a>`;
        }).join('');

        const userSectionHTML = user
            ? `
                <div class="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 text-xs">
                    <div class="w-5 h-5 rounded-full bg-gradient-to-tr from-cyan-500 to-indigo-500 flex items-center justify-center font-bold text-white text-[10px]">
                        ${escapeHTML(user.name.charAt(0).toUpperCase())}
                    </div>
                    <span class="font-medium text-slate-200 max-w-[110px] truncate">${escapeHTML(user.name)}</span>
                </div>
                <button type="button" id="global-logout-btn"
                    class="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-medium text-rose-300 transition">
                    Logout
                </button>
              `
            : `
                <a href="auth.html"
                    class="btn-neural px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white">
                    Sign In / Google
                </a>
              `;

        navContainer.innerHTML = `
            <header class="sticky top-0 z-30 bg-[#070b14]/90 backdrop-blur-md border-b border-cyan-500/20">
                <div class="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <a href="index.html" class="flex items-center gap-2.5 group">
                        <div class="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_15px_rgba(0,240,255,0.2)]">
                            <svg class="w-5 h-5 text-cyan-400" viewBox="0 0 32 32" fill="none">
                                <path d="M8 24V8L24 24V8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
                                <circle cx="8" cy="8" r="2.5" fill="#22d3ee"/>
                                <circle cx="24" cy="24" r="2.5" fill="#818cf8"/>
                            </svg>
                        </div>
                        <div>
                            <span class="font-display text-lg font-bold tracking-tight text-white">
                                Nuron <span class="text-cyan-400">Nex</span>
                            </span>
                        </div>
                    </a>

                    <nav class="flex items-center gap-1.5 overflow-x-auto max-w-full py-1">
                        ${linksHTML}
                    </nav>

                    <div class="flex items-center gap-2">
                        ${userSectionHTML}
                    </div>
                </div>
            </header>
        `;

        const logoutBtn = document.getElementById('global-logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', logoutUser);
        }
    }

    /* --- 7. HELPERS --- */
    function formatBytes(bytes) {
        if (!bytes) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    function escapeHTML(str) {
        return String(str).replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[m]));
    }

    let toastTimer;
    function showToast(msg) {
        let toast = document.getElementById('nuron-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'nuron-toast';
            toast.className = 'fixed bottom-5 right-5 z-50 hidden px-4 py-3 rounded-xl bg-slate-900 border border-cyan-400/50 text-xs text-white shadow-2xl';
            document.body.appendChild(toast);
        }
        toast.textContent = msg;
        toast.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
    }

    return {
        getCurrentUser,
        setCurrentUser,
        logoutUser,
        requireAuth,
        saveFileToVault,
        getAllFilesFromVault,
        deleteFileFromVault,
        downloadRecord,
        getTeam,
        saveTeam,
        launchGmailInvite,
        getSuggestions,
        saveSuggestions,
        getCloudConfig,
        saveCloudConfig,
        renderSharedNavbar,
        formatBytes,
        escapeHTML,
        showToast
    };
})();
