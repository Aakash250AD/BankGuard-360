/* ═══════════════════════════════════════════════════════════
   NexaBank — Unified State Controller v3 (Real-Time SSE)
   Client Portal Mobile UI · Admin Engine · Tab Switcher
═══════════════════════════════════════════════════════════ */

// ─── Global State ─────────────────────────────────────────
let activeTab        = 'client';
let currentAlertId   = null;
let activeFilter     = 'all';
let allAlerts        = [];
let balanceHidden    = false;
let eventSource      = null;

// ─── Boot ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    setHeroDate();
    loadAccountSummary();
    initClientForms();
    initTabPill();
    
    // Start SSE connection globally so backend triggers are always received
    startSSE();
});

/* ═══════════════════════════════════════════════════════════
   TAB SWITCHER & NAVIGATION
═══════════════════════════════════════════════════════════ */
function switchTab(tab) {
    if (tab === activeTab) return;
    activeTab = tab;

    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(`view-${tab}`).classList.add('active');

    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`tab-${tab}`).classList.add('active');

    movePill(tab);
    
    // Bind remediation button lazily
    const btn = document.getElementById('btn-remediate');
    if (btn && !btn._bound) { btn.addEventListener('click', executeRemediation); btn._bound = true; }
}

function initTabPill() {
    movePill('client');
}

function movePill(tab) {
    const pill    = document.getElementById('tab-pill');
    const btnEl   = document.getElementById(`tab-${tab}`);
    if (!btnEl || !pill) return;
    const switcher = btnEl.closest('.tab-switcher');
    const sw       = switcher.getBoundingClientRect();
    const bt       = btnEl.getBoundingClientRect();
    pill.style.left  = (bt.left - sw.left) + 'px';
    pill.style.width = bt.width + 'px';
}

// ── Mobile Navigation ─────────────────────────────────────
function showSection(name, btnEl) {
    // Mobile Section swapping (Active in desktop frame too)
    
    // Update active nav button
    if (btnEl) {
        document.querySelectorAll('.mobile-nav-btn').forEach(b => b.classList.remove('active'));
        btnEl.classList.add('active');
    }

    // Hide all sections first
    const sections = [
        document.querySelector('.account-cards-row').parentElement, // Home accounts
        document.getElementById('correlation-bridge').parentElement, // Home bridge
        document.getElementById('section-transfer-profile'), // Contains Transfer and Profile
        document.getElementById('section-history') // History
    ];
    
    sections.forEach(s => {
        if (s) s.classList.add('mobile-hidden');
    });
    
    // Hide specific columns in the transfer/profile row
    const tCol = document.getElementById('section-transfer');
    const pCol = document.getElementById('section-profile');
    if (tCol) tCol.classList.add('mobile-hidden');
    if (pCol) pCol.classList.add('mobile-hidden');

    // Show requested section
    if (name === 'home') {
        sections[0].classList.remove('mobile-hidden');
        sections[1].classList.remove('mobile-hidden');
    } else if (name === 'transfer') {
        document.getElementById('section-transfer-profile').classList.remove('mobile-hidden');
        tCol.classList.remove('mobile-hidden');
    } else if (name === 'profile') {
        document.getElementById('section-transfer-profile').classList.remove('mobile-hidden');
        pCol.classList.remove('mobile-hidden');
    } else if (name === 'history') {
        document.getElementById('section-history').classList.remove('mobile-hidden');
    }
    
    const clientView = document.getElementById('view-client');
    if (clientView) {
        clientView.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

/* ═══════════════════════════════════════════════════════════
   SERVER SENT EVENTS (SSE)
═══════════════════════════════════════════════════════════ */
function startSSE() {
    if (eventSource) return;
    
    eventSource = new EventSource('/api/stream');
    
    eventSource.addEventListener('init', (e) => {
        const data = JSON.parse(e.data);
        updateDashboardStats(data.stats);
        allAlerts = data.alerts;
        if (activeTab === 'admin') renderAlertStream(allAlerts);
    });
    
    eventSource.addEventListener('stats', (e) => {
        const stats = JSON.parse(e.data);
        updateDashboardStats(stats);
    });
    
    eventSource.addEventListener('alert', (e) => {
        const alert = JSON.parse(e.data);
        
        // Check if alert already exists (just in case)
        if (!allAlerts.find(a => a.id === alert.id)) {
            allAlerts.unshift(alert);
            if (allAlerts.length > 60) allAlerts.pop();
            if (activeTab === 'admin') renderAlertStream(allAlerts);
        }
    });
    
    eventSource.addEventListener('remediate', (e) => {
        const data = JSON.parse(e.data);
        const idx = allAlerts.findIndex(a => a.id === data.id);
        if (idx > -1) {
            allAlerts[idx].status = 'Remediated';
            if (activeTab === 'admin') renderAlertStream(allAlerts);
        }
    });
    
    eventSource.onerror = (e) => {
        console.error('[SSE] Connection lost. Reconnecting...', e);
        eventSource.close();
        eventSource = null;
        setTimeout(startSSE, 3000); // Retry after 3s
    };
}


/* ═══════════════════════════════════════════════════════════
   CLIENT PORTAL
═══════════════════════════════════════════════════════════ */

// Set hero date
function setHeroDate() {
    const el = document.getElementById('hero-date');
    if (el) el.textContent = new Date().toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
}

// Load account summary & transactions from API
async function loadAccountSummary() {
    try {
        const res  = await fetch('/api/account-summary');
        const data = await res.json();
        renderTransactions(data.transactions || []);
    } catch (e) {
        console.error('[Client] Account summary error:', e);
        renderTransactions([]);
    }
}

// Render transactions table
function renderTransactions(txns) {
    const tbody = document.getElementById('txn-body');
    const count = document.getElementById('txn-count');
    if (!tbody) return;

    tbody.innerHTML = '';
    txns.forEach(txn => {
        const tr = document.createElement('tr');
        const isCredit = txn.amount > 0;
        tr.innerHTML = `
            <td>${txn.date}</td>
            <td>${txn.desc}</td>
            <td><span class="txn-ref">${txn.ref || '—'}</span></td>
            <td class="text-end">
                <span class="txn-amount ${isCredit ? 'credit' : 'debit'}">
                    ${isCredit ? '+' : ''}₹ ${Math.abs(txn.amount).toLocaleString('en-IN')}
                </span>
            </td>
        `;
        tbody.appendChild(tr);
    });

    if (count) count.textContent = `${txns.length} records`;
}

// Prepend a new transaction row
function prependTransaction(recipient, amount, type) {
    const tbody = document.getElementById('txn-body');
    const count = document.getElementById('txn-count');
    if (!tbody) return;

    const tr = document.createElement('tr');
    tr.className = 'txn-new';
    const dateStr = new Date().toLocaleDateString('en-IN', {day:'2-digit', month:'short'});
    const ref     = `TXN${Math.floor(Math.random() * 900 + 9000)}`;
    tr.innerHTML = `
        <td>${dateStr}</td>
        <td>${type} · ${String(recipient).slice(-6).toUpperCase().padStart(6,'X')}</td>
        <td><span class="txn-ref">${ref}</span></td>
        <td class="text-end">
            <span class="txn-amount debit">-₹ ${parseFloat(amount).toLocaleString('en-IN')}</span>
        </td>
    `;
    tbody.prepend(tr);

    // Keep max 10 rows
    while (tbody.children.length > 10) tbody.removeChild(tbody.lastChild);
    if (count) count.textContent = `${tbody.children.length} records`;
}

// Balance toggle
function toggleBalance() {
    balanceHidden = !balanceHidden;
    ['savings-balance', 'fd-balance'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('blurred', balanceHidden);
    });
    const icon = document.getElementById('eye-icon');
    if (icon) {
        icon.innerHTML = balanceHidden
            ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>'
            : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
    }
}

// ── Client Forms ──────────────────────────────────────────
function initClientForms() {
    const transferForm = document.getElementById('transfer-form');
    const profileForm  = document.getElementById('profile-form');

    // Transfer
    if (transferForm) {
        // Live validation hint
        const recipientInput = document.getElementById('recipient-acc');
        recipientInput?.addEventListener('input', () => {
            const hint = document.getElementById('recipient-hint');
            const val  = recipientInput.value.trim();
            if (hint) hint.textContent = val.length > 0 && val.length < 8 ? 'Account number too short.' : '';
        });

        transferForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const recipient = document.getElementById('recipient-acc').value.trim();
            const amount    = document.getElementById('transfer-amount').value.trim();
            const type      = document.getElementById('transfer-type').value;
            const remarks   = document.getElementById('transfer-remarks').value.trim();

            if (!recipient || !amount || parseFloat(amount) <= 0) {
                showToast('transfer-toast', '⚠ Please enter a valid account number and amount.', 'error');
                return;
            }
            if (recipient.length < 8) {
                showToast('transfer-toast', '⚠ Account number must be at least 8 digits.', 'error');
                return;
            }

            setBtnState('btn-transfer', 'btn-transfer-text', 'btn-transfer-loader', true, 'Processing…');

            try {
                const res  = await fetch('/api/submit-transaction', {
                    method:  'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ recipient, amount, type, remarks })
                });
                const data = await res.json();

                if (data.success) {
                    showToast('transfer-toast', `✔ ${type} transfer of ₹${parseFloat(amount).toLocaleString('en-IN')} submitted. Ref: ${data.ref}`, 'success');
                    prependTransaction(recipient, amount, type);
                    transferForm.reset();
                } else {
                    showToast('transfer-toast', '✗ Transfer failed. Please try again.', 'error');
                }
            } catch (err) {
                console.error('[Client] Transfer error:', err);
                showToast('transfer-toast', '✗ Network error. Please retry.', 'error');
            } finally {
                setBtnState('btn-transfer', 'btn-transfer-text', 'btn-transfer-loader', false, 'Initiate Transfer');
            }
        });
    }

    // Profile
    if (profileForm) {
        profileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const phone   = document.getElementById('phone-number').value.trim();
            const email   = document.getElementById('email-addr').value.trim();
            const address = document.getElementById('address-field').value.trim();
            const field   = phone ? 'Phone' : email ? 'Email' : address ? 'Address' : null;
            const value   = phone || email || address;

            if (!field) {
                showToast('profile-toast', '⚠ Update at least one field.', 'error');
                return;
            }
            if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                showToast('profile-toast', '⚠ Please enter a valid email address.', 'error');
                return;
            }

            setBtnState('btn-profile', 'btn-profile-text', 'btn-profile-loader', true, 'Saving…');

            try {
                const res  = await fetch('/api/update-profile', {
                    method:  'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ field, value })
                });
                const data = await res.json();

                if (data.success) {
                    showToast('profile-toast', `✔ ${field} updated successfully. Threat engine notified.`, 'success');
                    profileForm.reset();
                } else {
                    showToast('profile-toast', '✗ Update failed.', 'error');
                }
            } catch (err) {
                console.error('[Client] Profile error:', err);
                showToast('profile-toast', '✗ Network error.', 'error');
            } finally {
                setBtnState('btn-profile', 'btn-profile-text', 'btn-profile-loader', false, 'Save Changes');
            }
        });
    }
}

// Helper – button loading state
function setBtnState(btnId, textId, loaderId, loading, text) {
    const btn    = document.getElementById(btnId);
    const textEl = document.getElementById(textId);
    const loader = document.getElementById(loaderId);
    if (!btn) return;
    btn.disabled = loading;
    if (textEl) { textEl.textContent = text; textEl.classList.toggle('d-none', loading); }
    if (loader) loader.classList.toggle('d-none', !loading);
}

// Helper – toast
function showToast(elId, msg, type) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg;
    el.className   = `field-toast ${type}`;
    el.classList.remove('d-none');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.classList.add('d-none'); }, 5000);
}

/* ═══════════════════════════════════════════════════════════
   ADMIN ENGINE
═══════════════════════════════════════════════════════════ */
// ── Filter ────────────────────────────────────────────────
function setFilter(el, filter) {
    activeFilter = filter;
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    el.classList.add('active');
    renderAlertStream(allAlerts);
}

// ── Stats ─────────────────────────────────────────────────
function updateDashboardStats(d) {
    setText('health-index',   d.health_index + '%');
    setText('alerts-triaged', d.alerts_triaged.toLocaleString());
    setText('false-positive', d.false_positive_rate + '%');

    const qEl  = document.getElementById('quantum-status');
    const safe = d.quantum_exfil_status === 'SECURE';
    if (qEl) {
        qEl.textContent = d.quantum_exfil_status;
        qEl.style.color = safe ? 'var(--purple)' : 'var(--danger)';
    }

    // Health bar
    const hBar = document.getElementById('health-bar');
    if (hBar) hBar.style.width = d.health_index + '%';
    
    // CPU usage warning color shift
    if (d.cpu_usage > 70) {
        if (hBar) hBar.style.background = 'linear-gradient(90deg, var(--danger), #ff6b8a)';
        document.getElementById('health-index').className = 'metric-val green risk-high';
    } else {
        if (hBar) hBar.style.background = 'linear-gradient(90deg, var(--success), #34d399)';
        document.getElementById('health-index').className = 'metric-val green';
    }

    // Nav live badge
    const dot    = document.querySelector('.live-dot');
    const label  = document.getElementById('nav-status-text');
    const badge  = document.querySelector('.nav-live-badge');
    if (!safe || d.cpu_usage > 70) {
        if (dot)   { dot.style.background = 'var(--danger)'; dot.style.boxShadow = '0 0 6px var(--danger)'; }
        if (label) label.textContent = 'THREAT ACTIVE';
        if (badge) { badge.style.background = 'rgba(244,63,94,0.08)'; badge.style.borderColor = 'rgba(244,63,94,0.25)'; badge.style.color = 'var(--danger)'; }
    } else {
        if (dot)   { dot.style.background = 'var(--success)'; dot.style.boxShadow = '0 0 6px var(--success)'; }
        if (label) label.textContent = 'LIVE';
        if (badge) { badge.style.background = 'rgba(16,185,129,0.08)'; badge.style.borderColor = 'rgba(16,185,129,0.2)'; badge.style.color = 'var(--success)'; }
    }
}

// ── Alerts ────────────────────────────────────────────────
function renderAlertStream(alerts) {
    const stream  = document.getElementById('alert-stream');
    const countEl = document.getElementById('alert-count-badge');
    if (!stream) return;

    const filtered = activeFilter === 'all' ? alerts : alerts.filter(a => a.color === activeFilter);
    if (countEl) countEl.textContent = `${filtered.length} alert${filtered.length !== 1 ? 's' : ''}`;

    const scroll = stream.scrollTop;
    stream.innerHTML = '';

    if (!filtered.length) {
        stream.innerHTML = '<div class="stream-empty">No alerts match the selected filter.</div>';
        return;
    }

    filtered.forEach(alert => {
        const card = document.createElement('div');
        const isSelected = currentAlertId === alert.id;
        card.className  = [
            'alert-card',
            `color-${alert.color}`,
            isSelected ? 'selected' : '',
            alert.status === 'Remediated' ? 'remediated' : ''
        ].filter(Boolean).join(' ');

        const riskClass = alert.risk_score >= 80 ? 'risk-high' : alert.risk_score >= 50 ? 'risk-med' : 'risk-low';

        card.innerHTML = `
            <div class="ac-top-row">
                <span class="ac-timestamp">${alert.timestamp}</span>
                <span class="ac-sev-badge sev-${alert.color}">${alert.severity}</span>
            </div>
            <div class="ac-type">${alert.type}</div>
            <div class="ac-meta-row">
                <span class="ac-id">ID: ${alert.id}${alert.status === 'Remediated' ? ' · ✔ Remediated' : ''}</span>
                <span class="ac-risk ${riskClass}">Risk: ${alert.risk_score}%</span>
            </div>
        `;
        card.addEventListener('click', () => loadAlertDetails(alert.id));
        stream.appendChild(card);
    });

    stream.scrollTop = scroll;
}

// ── XAI Details ───────────────────────────────────────────
async function loadAlertDetails(id) {
    currentAlertId = id;
    try {
        const res   = await fetch(`/api/alert-details/${id}`);
        const alert = await res.json();

        document.getElementById('xai-empty').classList.add('d-none');
        const filled = document.getElementById('xai-filled');
        filled.classList.remove('d-none');
        filled.classList.add('d-flex', 'flex-column');

        // Severity tag
        const sevTag = document.getElementById('xai-sev-tag');
        if (sevTag) {
            sevTag.textContent = alert.severity;
            sevTag.className   = `xai-severity-tag sev-${alert.color}`;
        }
        const srcTag = document.getElementById('xai-source-tag');
        if (srcTag) srcTag.textContent = alert.source || 'Unknown';

        setText('xai-title',   alert.type);
        setText('xai-id',      alert.id);
        setText('xai-ts',      alert.timestamp);
        setText('xai-desc',    alert.description);
        setText('xai-path',    alert.xai_path);
        setText('xai-remediation', alert.remediation);

        // Risk score
        const riskVal = document.getElementById('xai-risk-val');
        const riskBar = document.getElementById('xai-risk-bar');
        if (riskVal) riskVal.textContent = `${alert.risk_score}%`;
        if (riskBar) {
            riskBar.style.width = `${alert.risk_score}%`;
            riskBar.style.background = alert.risk_score >= 80
                ? 'linear-gradient(90deg, var(--danger), #ff6b8a)'
                : alert.risk_score >= 50
                    ? 'linear-gradient(90deg, var(--warning), #fcd34d)'
                    : 'linear-gradient(90deg, var(--success), #34d399)';
        }
        if (riskVal) {
            riskVal.style.color = alert.risk_score >= 80 ? 'var(--danger)' : alert.risk_score >= 50 ? 'var(--warning)' : 'var(--success)';
        }

        // Remediation button
        const btn = document.getElementById('btn-remediate');
        if (btn) {
            btn.className = 'remediate-btn';
            if (alert.status === 'Remediated') {
                btn.disabled         = true;
                btn.textContent      = '✔ Kill-Chain Disrupted';
                btn.classList.add('done');
            } else if (alert.color === 'success') {
                btn.disabled    = true;
                btn.textContent = 'Telemetry Nominal — No Action';
            } else {
                btn.disabled    = false;
                btn.textContent = '⚡ Execute Remediation';
            }
        }

        renderAlertStream(allAlerts); // Refresh selection highlight
    } catch (err) { console.error('[Admin] Detail error:', err); }
}

// ── Remediation ───────────────────────────────────────────
async function executeRemediation() {
    if (!currentAlertId) return;
    const btn = document.getElementById('btn-remediate');
    if (!btn) return;

    btn.disabled    = true;
    btn.textContent = 'Executing Protocol…';

    try {
        const res  = await fetch(`/api/remediate/${currentAlertId}`, { method: 'POST' });
        const data = await res.json();
        // Server will broadcast remediate event via SSE, 
        // but we can fast-track UI state here
        if (data.success) {
            btn.textContent = '✔ Kill-Chain Disrupted';
            btn.classList.add('done');
        } else {
            btn.disabled    = false;
            btn.textContent = '⚡ Execute Remediation';
        }
    } catch (err) {
        console.error('[Admin] Remediation error:', err);
        btn.disabled    = false;
        btn.textContent = '⚡ Execute Remediation';
    }
}

/* ═══════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════ */
function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}
