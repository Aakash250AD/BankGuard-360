document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('login-form');
    
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const user = document.getElementById('login-user').value.trim();
            const pass = document.getElementById('login-pass').value.trim();
            
            if (!user || !pass) return;
            
            setBtnState(true);
            
            try {
                // We're mocking the auth in this demo, so we just hit the endpoint
                const res = await fetch('/api/auth', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ user, pass })
                });
                
                const data = await res.json();
                
                if (data.success) {
                    showToast('✔ Authentication successful. Initializing secure tunnel...', 'success');
                    
                    // Simulate a brief secure connection delay for effect
                    setTimeout(() => {
                        window.location.href = data.redirect;
                    }, 1500);
                } else {
                    showToast('✗ Invalid credentials. Threat engine notified.', 'error');
                    setBtnState(false);
                }
            } catch (err) {
                console.error('Login error:', err);
                showToast('✗ Network error. Please try again.', 'error');
                setBtnState(false);
            }
        });
    }
});

function setBtnState(loading) {
    const btn    = document.getElementById('login-btn');
    const textEl = document.getElementById('login-btn-text');
    const loader = document.getElementById('login-btn-loader');
    
    if (!btn) return;
    btn.disabled = loading;
    if (textEl) textEl.classList.toggle('d-none', loading);
    if (loader) loader.classList.toggle('d-none', !loading);
}

function showToast(msg, type) {
    const el = document.getElementById('login-toast');
    if (!el) return;
    el.textContent = msg;
    el.className   = `field-toast ${type}`;
    el.classList.remove('d-none');
}
